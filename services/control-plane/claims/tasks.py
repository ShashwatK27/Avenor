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

from celery import shared_task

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
