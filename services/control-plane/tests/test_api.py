"""API surface: auth, ownership scoping, the approve/reject gate, register,
and the HMAC-signed webhook. Celery .delay and Mongo are mocked."""

import hashlib
import hmac
import json

import pytest

from claims.models import Claim

pytestmark = pytest.mark.django_db

SECRET = "test-webhook-secret"


def _claim(owner, status):
    return Claim.objects.create(
        user=owner, merchant_name="IndiGo", claim_type=Claim.ClaimType.REFUND,
        estimated_refund="60.00", status=status,
    )


# ---- auth + scoping ----

def test_claims_requires_auth(api):
    assert api.get("/api/claims/").status_code == 401


def test_user_sees_only_their_own_claims(auth, user, django_user_model):
    other = django_user_model.objects.create_user(username="other", password="pw-12345678")
    _claim(user, Claim.Status.DETECTED)
    _claim(other, Claim.Status.DETECTED)
    res = auth.get("/api/claims/")
    assert res.status_code == 200
    assert res.json()["count"] == 1


# ---- the human-in-the-loop gate ----

def test_approve_moves_pending_to_submitted_and_queues_executor(auth, user, monkeypatch):
    seen = {}
    monkeypatch.setattr("claims.views.submit_claim_task.delay", lambda cid: seen.setdefault("id", cid))
    c = _claim(user, Claim.Status.PENDING_APPROVAL)
    res = auth.post(f"/api/claims/{c.id}/approve/")
    assert res.status_code == 200
    c.refresh_from_db()
    assert c.status == Claim.Status.SUBMITTED
    assert seen["id"] == c.id


def test_approve_from_detected_is_rejected_by_state_machine(auth, user, monkeypatch):
    monkeypatch.setattr("claims.views.submit_claim_task.delay", lambda cid: None)
    c = _claim(user, Claim.Status.DETECTED)
    res = auth.post(f"/api/claims/{c.id}/approve/")
    assert res.status_code == 400
    c.refresh_from_db()
    assert c.status == Claim.Status.DETECTED


def test_reject(auth, user):
    c = _claim(user, Claim.Status.PENDING_APPROVAL)
    res = auth.post(f"/api/claims/{c.id}/reject/")
    assert res.status_code == 200
    c.refresh_from_db()
    assert c.status == Claim.Status.REJECTED


# ---- registration ----

def test_register_then_duplicate_then_short_password(api):
    ok = api.post("/api/auth/register/", {"username": "newbie", "password": "longenough1"}, format="json")
    assert ok.status_code == 201
    assert "access" in ok.json() and "refresh" in ok.json()

    dup = api.post("/api/auth/register/", {"username": "newbie", "password": "longenough1"}, format="json")
    assert dup.status_code == 400

    short = api.post("/api/auth/register/", {"username": "shorty", "password": "abc"}, format="json")
    assert short.status_code == 400


# ---- signed webhook ----

class _FakeColl:
    def insert_one(self, doc):
        class _R:
            inserted_id = "fakemongoid"
        return _R()


class _FakeDB:
    raw_events = _FakeColl()


def _sign(body: str) -> str:
    return "sha256=" + hmac.new(SECRET.encode(), body.encode(), hashlib.sha256).hexdigest()


def test_webhook_rejects_unsigned(api, settings, monkeypatch):
    settings.WEBHOOK_SECRET = SECRET
    monkeypatch.setattr("claims.views.get_db", lambda: _FakeDB())
    monkeypatch.setattr("claims.views.run_detection_task.delay", lambda uid: None)
    body = json.dumps({"account_ref": "tester", "merchant": {"name": "Netflix"}, "amount": 18.49})
    res = api.post("/api/webhooks/charge/", data=body, content_type="application/json")
    assert res.status_code == 401


def test_webhook_accepts_valid_signature_and_triggers_detection(api, user, settings, monkeypatch):
    settings.WEBHOOK_SECRET = SECRET
    monkeypatch.setattr("claims.views.get_db", lambda: _FakeDB())
    fired = {}
    monkeypatch.setattr("claims.views.run_detection_task.delay", lambda uid: fired.setdefault("uid", uid))
    body = json.dumps({"account_ref": "tester", "merchant": {"name": "Netflix"},
                       "amount": 18.49, "occurred_at": "2026-11-10T10:00:00Z"})
    res = api.post("/api/webhooks/charge/", data=body, content_type="application/json",
                   HTTP_X_AVENOR_SIGNATURE=_sign(body))
    assert res.status_code == 201
    assert fired["uid"] == user.id


def test_webhook_rejects_wrong_signature(api, settings, monkeypatch):
    settings.WEBHOOK_SECRET = SECRET
    monkeypatch.setattr("claims.views.get_db", lambda: _FakeDB())
    monkeypatch.setattr("claims.views.run_detection_task.delay", lambda uid: None)
    body = json.dumps({"account_ref": "tester", "merchant": {"name": "Netflix"}, "amount": 18.49})
    res = api.post("/api/webhooks/charge/", data=body, content_type="application/json",
                   HTTP_X_AVENOR_SIGNATURE="sha256=deadbeef")
    assert res.status_code == 401
