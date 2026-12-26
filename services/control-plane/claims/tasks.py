"""
Celery tasks: the slow work that runs in the background worker, not in the
web request.

A @shared_task function is just a normal function with a superpower: calling
`verify_claim_task.delay(claim_id)` does NOT run it here and now — it writes a
ticket to Redis and returns instantly. A separate worker process picks up the
ticket and runs the function. That's how the web request stays fast even
though the Gemini call is slow.

Note we pass the claim's id (a number), not the Claim object. Tickets travel
through Redis as JSON, so they must be simple data; the worker re-loads the
fresh row from the database by id.
"""

import requests
from celery import shared_task
from django.conf import settings

from .models import Claim
from .verifier import verify_and_advance


@shared_task
def verify_claim_task(claim_id: int, situation: str = "") -> dict:
    """Run the Policy Verifier on one claim, in the background."""
    try:
        claim = Claim.objects.get(pk=claim_id)
    except Claim.DoesNotExist:
        return {"error": f"claim {claim_id} not found"}

    # Only verify claims that are still fresh. Guards against a double-run
    # (e.g. the ticket somehow gets delivered twice).
    if claim.status != Claim.Status.DETECTED:
        return {"skipped": f"claim {claim_id} is already {claim.status}"}

    verdict = verify_and_advance(claim, situation)
    return {"claim_id": claim_id, "final_status": claim.status,
            "eligible": verdict.get("eligible")}


@shared_task
def submit_claim_task(claim_id: int) -> dict:
    """The EXECUTOR. Runs AFTER a human approves (claim is SUBMITTED).
    Files the claim with the (mock) merchant over HTTP, then resolves it:

        merchant APPROVED -> RESOLVED (+ save the reference number)
        merchant DENIED   -> REJECTED

    This is the only place an outward action happens, and it is reachable
    only from SUBMITTED, which is reachable only through human approval."""
    try:
        claim = Claim.objects.get(pk=claim_id)
    except Claim.DoesNotExist:
        return {"error": f"claim {claim_id} not found"}

    if claim.status != Claim.Status.SUBMITTED:
        return {"skipped": f"claim {claim_id} is {claim.status}, not SUBMITTED"}

    # --- The actual outward call to the merchant's claim desk ---
    try:
        resp = requests.post(
            settings.MOCK_MERCHANT_URL,
            json={
                "merchant_name": claim.merchant_name,
                "claim_type": claim.claim_type,
                "amount": str(claim.estimated_refund),
                "citation": claim.policy_citation,
            },
            timeout=10,
        )
        resp.raise_for_status()
        result = resp.json()
    except requests.RequestException as exc:
        # Network/merchant failure: leave the claim SUBMITTED so it can be
        # retried. (A production version would schedule an automatic retry.)
        return {"error": f"merchant call failed: {exc}", "claim_id": claim_id}

    if result.get("decision") == "APPROVED":
        claim.merchant_reference = result.get("reference", "")
        claim.save(update_fields=["merchant_reference"])
        claim.transition_to(Claim.Status.RESOLVED)
    else:
        claim.transition_to(Claim.Status.REJECTED)

    return {"claim_id": claim_id, "final_status": claim.status,
            "decision": result.get("decision"),
            "reference": claim.merchant_reference}
