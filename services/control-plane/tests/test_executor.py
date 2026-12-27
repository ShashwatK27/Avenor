"""The Executor (submit_claim_task): files with the merchant, then resolves.
The outward HTTP call is mocked — no network."""

import pytest

from claims import tasks
from claims.models import Claim

pytestmark = pytest.mark.django_db


class _Resp:
    def __init__(self, data):
        self._data = data

    def raise_for_status(self):
        pass

    def json(self):
        return self._data


def _submitted_claim(user, citation="a supporting clause"):
    return Claim.objects.create(
        user=user, merchant_name="IndiGo", claim_type=Claim.ClaimType.REFUND,
        estimated_refund="60.00", status=Claim.Status.SUBMITTED, policy_citation=citation,
    )


def test_merchant_approved_resolves_with_reference(user, monkeypatch):
    monkeypatch.setattr(tasks.requests, "post",
                        lambda *a, **k: _Resp({"decision": "APPROVED", "reference": "MCK-ABC12345"}))
    c = _submitted_claim(user)
    tasks.submit_claim_task(c.id)
    c.refresh_from_db()
    assert c.status == Claim.Status.RESOLVED
    assert c.merchant_reference == "MCK-ABC12345"


def test_merchant_denied_rejects(user, monkeypatch):
    monkeypatch.setattr(tasks.requests, "post",
                        lambda *a, **k: _Resp({"decision": "DENIED"}))
    c = _submitted_claim(user, citation="")
    tasks.submit_claim_task(c.id)
    c.refresh_from_db()
    assert c.status == Claim.Status.REJECTED


def test_executor_ignores_claim_not_submitted(user, monkeypatch):
    monkeypatch.setattr(tasks.requests, "post",
                        lambda *a, **k: (_ for _ in ()).throw(AssertionError("should not call merchant")))
    c = Claim.objects.create(user=user, merchant_name="IndiGo",
                             claim_type=Claim.ClaimType.REFUND, estimated_refund="60.00",
                             status=Claim.Status.DETECTED)
    out = tasks.submit_claim_task(c.id)
    assert "skipped" in out
    c.refresh_from_db()
    assert c.status == Claim.Status.DETECTED
