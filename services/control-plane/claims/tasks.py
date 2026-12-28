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
def run_detection_task(user_id: int | None = None, auto_verify: bool = True) -> dict:
    """Scan for price hikes (optionally for one user) and open claims. For each
    NEW claim, immediately queue the Policy Verifier so the pipeline runs itself
    all the way to PENDING_APPROVAL — the human only has to approve/reject.

    This is what makes Avenor autonomous: the charge webhook fires this, so a
    single incoming charge can surface a fully-verified, cited claim on its own."""
    from .detection import detect_all

    found = detect_all(user_id)
    results = found["price_hikes"] + found["duplicates"]
    new_ids = [r["id"] for r in results if r["created"]]
    if auto_verify:
        for claim_id in new_ids:
            verify_claim_task.delay(claim_id, "")
    return {"detected": len(results), "created": new_ids}


@shared_task
def bank_sync_task(user_id: int) -> dict:
    """The 'Sync' pipeline end to end: read the user's connectors (bank + email),
    then run detection + auto-verify on anything new."""
    from django.contrib.auth import get_user_model
    from django.utils import timezone
    from .connectors import ingest_email, sync_bank
    from .detection import detect_all
    from .models import Connection

    user = get_user_model().objects.filter(pk=user_id).first()
    if user is None:
        return {"error": f"user {user_id} not found"}

    # Ensure the two connections exist (connected by default), then sync only the
    # ones the user has left connected — the Settings page can disconnect either.
    bank_conn, _ = Connection.objects.get_or_create(
        user=user, provider=Connection.Provider.BANK,
        defaults={"label": "Northwind Bank"})
    email_conn, _ = Connection.objects.get_or_create(
        user=user, provider=Connection.Provider.EMAIL,
        defaults={"label": f"{user.username}@demo.inbox"})

    synced = {"created": 0, "seen": 0}
    emailed = {"discovered": 0, "trials": 0}
    now = timezone.now()
    if bank_conn.connected:
        synced = sync_bank(user)
        bank_conn.last_synced_at = now
        bank_conn.save(update_fields=["last_synced_at"])
    if email_conn.connected:
        emailed = ingest_email(user)
        email_conn.last_synced_at = now
        email_conn.save(update_fields=["last_synced_at"])

    found = detect_all(user_id)
    results = found["price_hikes"] + found["duplicates"]
    new_ids = [r["id"] for r in results if r["created"]]
    for claim_id in new_ids:
        verify_claim_task.delay(claim_id, "")
    return {"synced": synced, "email": emailed, "detected": len(results), "created": new_ids}


@shared_task
def cancel_subscription_task(merchant_name: str, user_id: int) -> dict:
    """Tell the merchant to cancel (best effort). The merchant emails the user a
    cancellation confirmation from its side. Avenor has already flipped the
    subscription to CANCELLED, so this is just the outbound notice."""
    from django.contrib.auth import get_user_model

    base = settings.DEMO_MERCHANTS.get(merchant_name)
    if not base:
        return {"merchant": merchant_name, "sent": False, "reason": "no merchant url"}
    user = get_user_model().objects.filter(pk=user_id).first()
    account_ref = user.username if user else "demo"
    try:
        resp = requests.post(f"{base}/cancel", json={"account_ref": account_ref}, timeout=10)
        return {"merchant": merchant_name, "sent": resp.ok, "status": resp.status_code}
    except requests.RequestException as exc:
        return {"merchant": merchant_name, "sent": False, "error": str(exc)}


@shared_task(bind=True, max_retries=5, default_retry_delay=20)
def verify_claim_task(self, claim_id: int, situation: str = "") -> dict:
    """Run the Policy Verifier on one claim, in the background.

    The Gemini free tier is flaky (503 "high demand"). llm.py already does a
    few fast in-call retries; on top of that we retry the whole task at the
    Celery level with spaced backoff (20s, 40s, 60s, ... up to 5 times) so a
    transient outage self-heals instead of stranding the claim at DETECTED.
    The claim is left DETECTED on failure, so a manual "Run policy check"
    (or the next retry) can pick it up again."""
    try:
        claim = Claim.objects.get(pk=claim_id)
    except Claim.DoesNotExist:
        return {"error": f"claim {claim_id} not found"}

    # Only verify claims that are still fresh. Guards against a double-run
    # (e.g. the ticket somehow gets delivered twice).
    if claim.status != Claim.Status.DETECTED:
        return {"skipped": f"claim {claim_id} is already {claim.status}"}

    try:
        verdict = verify_and_advance(claim, situation)
    except Exception as exc:  # noqa: BLE001 — transient LLM/network failures
        # Re-raise a simple, picklable error for Celery's retry machinery.
        countdown = min(60, 20 * (self.request.retries + 1))
        raise self.retry(exc=RuntimeError(f"verify failed: {exc}"), countdown=countdown)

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
    # Route to the specific bot company's desk if we have one; otherwise fall
    # back to the single generic mock-merchant endpoint.
    base = settings.DEMO_MERCHANTS.get(claim.merchant_name)
    merchant_url = f"{base}/claims" if base else settings.MOCK_MERCHANT_URL
    try:
        resp = requests.post(
            merchant_url,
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

    from .notifications import notify

    if result.get("decision") == "APPROVED":
        claim.merchant_reference = result.get("reference", "")
        claim.save(update_fields=["merchant_reference"])
        claim.transition_to(Claim.Status.RESOLVED)
        notify(claim.user,
               f"Refund approved: ${claim.estimated_refund} from {claim.merchant_name}",
               f"The merchant accepted your claim. Reference {claim.merchant_reference}.",
               kind="approved", claim=claim)
    else:
        claim.transition_to(Claim.Status.REJECTED)
        notify(claim.user,
               f"{claim.merchant_name} declined your claim",
               "The merchant didn't accept this claim.",
               kind="rejected", claim=claim)

    return {"claim_id": claim_id, "final_status": claim.status,
            "decision": result.get("decision"),
            "reference": claim.merchant_reference}
