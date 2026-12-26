"""
The Policy Verifier: the heart of "grounded" AI decisions.

Given a claim situation (e.g. "flight delayed 3.5 hours"), it:
  1. RETRIEVES the most relevant policy clauses for that merchant (vector search),
  2. asks Gemini to decide eligibility USING ONLY those clauses,
  3. returns a structured verdict that CITES the exact clause it relied on.

Because the model is handed the real policy text and told to cite it, it can't
just make up a rule — that's what "grounded" / RAG means.
"""

import json

from pgvector.django import CosineDistance

from .embeddings import embed_text
from .llm import generate_json
from .models import PolicyChunk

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
