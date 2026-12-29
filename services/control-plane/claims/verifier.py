"""
The Policy Verifier: the heart of "grounded" AI decisions.

Given a claim situation (e.g. "flight delayed 3.5 hours"), it:
  1. RETRIEVES the most relevant policy clauses for that merchant (vector search),
  2. asks the LLM (Groq) to decide eligibility USING ONLY those clauses,
  3. returns a structured verdict that CITES the exact clause it relied on.

Because the model is handed the real policy text and told to cite it, it can't
just make up a rule — that's what "grounded" / RAG means.
"""

import json

from pgvector.django import CosineDistance

from .embeddings import embed_text
from .llm import generate_json
from .models import Claim, PolicyChunk, PolicyVerdict

_PROMPT = """You are a careful refund/cancellation eligibility checker for the merchant "{merchant}".

Decide the claim using ONLY the policy clauses provided. Do not invent rules.
If the clauses do not clearly support the claim, mark it ineligible.

CLAIM SITUATION:
{situation}

RELEVANT POLICY CLAUSES:
{clauses}

Respond with JSON of exactly this shape:
{{
  "eligible": true or false,
  "reasoning": "one or two sentences explaining the decision",
  "cited_clause": "copy the exact clause text you relied on, or empty string if none"
}}
"""


def retrieve_clauses(merchant: str, situation: str, top: int = 4):
    """Find the policy clauses most relevant to the situation (for this merchant)."""
    query_vector = embed_text(situation)
    qs = PolicyChunk.objects.all()
    if merchant:
        qs = qs.filter(merchant_name__iexact=merchant)
    return list(
        qs.annotate(distance=CosineDistance("embedding", query_vector))
        .order_by("distance")[:top]
    )


def verify_claim(merchant: str, situation: str) -> dict:
    """Return a grounded verdict dict: {eligible, reasoning, cited_clause}."""
    clauses = retrieve_clauses(merchant, situation)
    clause_block = "\n".join(f"- {c.content}" for c in clauses) or "(no clauses found)"

    prompt = _PROMPT.format(merchant=merchant, situation=situation, clauses=clause_block)
    raw = generate_json(prompt)

    try:
        verdict = json.loads(raw)
    except (json.JSONDecodeError, TypeError):
        verdict = {"eligible": False, "reasoning": "Could not parse model output.",
                   "cited_clause": ""}

    # Attach which clauses we retrieved, for transparency/debugging.
    verdict["retrieved"] = [c.content for c in clauses]
    return verdict


def _situation_for(claim: Claim) -> str:
    """Turn a stored claim into a natural-language situation for the verifier,
    when the caller didn't pass one explicitly."""
    templates = {
        Claim.ClaimType.PRICE_HIKE:
            f"My subscription with {claim.merchant_name} was silently increased "
            f"in price. Am I entitled to dispute it or get a refund?",
        Claim.ClaimType.REFUND:
            f"I am requesting a refund from {claim.merchant_name}.",
        Claim.ClaimType.DUPLICATE:
            f"I was charged twice by {claim.merchant_name} for the same thing "
            f"and want the duplicate charge refunded.",
        Claim.ClaimType.CANCELLATION:
            f"I want to cancel my {claim.merchant_name} subscription and know "
            f"what refund, if any, I am owed.",
    }
    return templates.get(claim.claim_type, f"A claim against {claim.merchant_name}.")


def cached_verdict(merchant: str, claim_type: str) -> dict | None:
    """Return the stored verdict for this (merchant, claim type), or None."""
    row = (PolicyVerdict.objects
           .filter(merchant_name__iexact=merchant, claim_type=claim_type)
           .first())
    if not row:
        return None
    return {"eligible": row.eligible, "cited_clause": row.cited_clause,
            "reasoning": row.reasoning, "cached": True}


def verify_and_advance(claim: Claim, situation: str = "", *, use_cache: bool = True) -> dict:
    """Run the Policy Verifier on a DETECTED claim, record the cited clause,
    and move the claim along the state machine based on the verdict:

        eligible      -> POLICY_CHECKED -> PENDING_APPROVAL  (waits for a human)
        not eligible  -> REJECTED

    The state machine itself refuses any illegal jump, so this function can
    never push a claim straight to SUBMITTED — the human gate always stands.

    The verdict is cached per (merchant, claim type): the first claim of a kind
    calls Groq; the rest reuse the stored verdict and resolve instantly. Pass
    use_cache=False to force a fresh check. Returns the verdict dict."""
    situation = situation or _situation_for(claim)

    verdict = cached_verdict(claim.merchant_name, claim.claim_type) if use_cache else None
    if verdict is None:
        verdict = verify_claim(claim.merchant_name, situation)
        # Remember it so the next claim of this kind is instant.
        PolicyVerdict.objects.update_or_create(
            merchant_name=claim.merchant_name,
            claim_type=claim.claim_type,
            defaults={
                "eligible": bool(verdict.get("eligible")),
                "cited_clause": verdict.get("cited_clause") or "",
                "reasoning": verdict.get("reasoning") or "",
            },
        )

    # Save the exact clause the AI relied on, so the UI can show "why".
    claim.policy_citation = verdict.get("cited_clause") or ""
    claim.save(update_fields=["policy_citation"])

    from .notifications import notify

    if verdict.get("eligible"):
        claim.transition_to(Claim.Status.POLICY_CHECKED)
        claim.transition_to(Claim.Status.PENDING_APPROVAL)
        notify(claim.user,
               f"Action needed: {claim.merchant_name}",
               f"Avenor prepared a claim for ${claim.estimated_refund}. "
               f"Approve it to file, or cancel the subscription.",
               kind="pending", claim=claim)
    else:
        claim.transition_to(Claim.Status.REJECTED)
        notify(claim.user,
               f"No claim at {claim.merchant_name}",
               "The merchant's policy doesn't support this one, so Avenor didn't file it.",
               kind="rejected", claim=claim)

    return verdict
