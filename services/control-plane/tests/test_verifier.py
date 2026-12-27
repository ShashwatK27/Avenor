"""verify_and_advance: the grounded verdict -> state-machine bridge.
The LLM (verify_claim) is mocked so no Gemini/embedding calls happen."""

import pytest

from claims import verifier
from claims.models import Claim

pytestmark = pytest.mark.django_db


def _claim(user):
    return Claim.objects.create(
        user=user, merchant_name="Netflix",
        claim_type=Claim.ClaimType.PRICE_HIKE, estimated_refund="3.00",
    )


def test_eligible_moves_to_pending_and_saves_citation(user, monkeypatch):
    monkeypatch.setattr(verifier, "verify_claim", lambda m, s: {
        "eligible": True, "reasoning": "clearly supported",
        "cited_clause": "members are notified 30 days before a price change",
    })
    c = _claim(user)
    verifier.verify_and_advance(c)
    c.refresh_from_db()
    assert c.status == Claim.Status.PENDING_APPROVAL
    assert "30 days" in c.policy_citation


def test_not_eligible_is_rejected(user, monkeypatch):
    monkeypatch.setattr(verifier, "verify_claim", lambda m, s: {
        "eligible": False, "reasoning": "no supporting clause", "cited_clause": "",
    })
    c = _claim(user)
    verifier.verify_and_advance(c)
    c.refresh_from_db()
    assert c.status == Claim.Status.REJECTED


def test_verdict_is_cached_so_second_claim_skips_the_llm(user, monkeypatch):
    """The slow Gemini call must run once per (merchant, claim type); the next
    claim of the same kind reuses the cached verdict (the latency fix)."""
    calls = {"n": 0}

    def fake_verify(merchant, situation):
        calls["n"] += 1
        return {"eligible": True, "reasoning": "ok",
                "cited_clause": "notified 30 days before a price change"}

    monkeypatch.setattr(verifier, "verify_claim", fake_verify)

    first = _claim(user)
    verifier.verify_and_advance(first)
    second = _claim(user)
    verifier.verify_and_advance(second)

    assert calls["n"] == 1  # LLM called only for the first claim
    second.refresh_from_db()
    assert second.status == Claim.Status.PENDING_APPROVAL
    assert "30 days" in second.policy_citation
