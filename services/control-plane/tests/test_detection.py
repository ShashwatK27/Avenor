"""Price-hike detection (the SQL window-function service)."""

from datetime import timedelta

import pytest
from django.utils import timezone

from claims.detection import detect_duplicates, detect_price_hikes
from claims.models import Claim, Subscription, Transaction

pytestmark = pytest.mark.django_db


def _two_charges(user, merchant, first, second):
    sub = Subscription.objects.create(user=user, merchant_name=merchant, current_amount=str(second))
    now = timezone.now()
    Transaction.objects.create(user=user, subscription=sub, amount=str(first), charged_at=now - timedelta(days=30))
    Transaction.objects.create(user=user, subscription=sub, amount=str(second), charged_at=now)
    return sub


def test_detects_hike_and_opens_one_claim(user):
    _two_charges(user, "Netflix", 15.49, 18.49)
    results = detect_price_hikes(user.id)
    assert len(results) == 1
    r = results[0]
    assert r["created"] is True
    assert float(r["overcharge"]) == pytest.approx(3.00, abs=0.01)
    claim = Claim.objects.get(id=r["id"])
    assert claim.claim_type == Claim.ClaimType.PRICE_HIKE
    assert claim.status == Claim.Status.DETECTED


def test_rescan_does_not_duplicate(user):
    _two_charges(user, "Netflix", 15.49, 18.49)
    detect_price_hikes(user.id)
    again = detect_price_hikes(user.id)
    assert again[0]["created"] is False
    assert Claim.objects.filter(user=user, merchant_name="Netflix").count() == 1


def test_small_increase_is_not_a_hike(user):
    _two_charges(user, "Spotify", 10.00, 10.20)  # +2%, under the 5% threshold
    assert detect_price_hikes(user.id) == []
    assert Claim.objects.count() == 0


def test_detects_duplicate_charge(user):
    sub = Subscription.objects.create(user=user, merchant_name="Amazon Prime", current_amount="14.99")
    now = timezone.now()
    Transaction.objects.create(user=user, subscription=sub, amount="14.99", charged_at=now - timedelta(minutes=2))
    Transaction.objects.create(user=user, subscription=sub, amount="14.99", charged_at=now)
    results = detect_duplicates(user.id)
    assert len(results) == 1
    claim = Claim.objects.get(id=results[0]["id"])
    assert claim.claim_type == Claim.ClaimType.DUPLICATE
    assert float(claim.estimated_refund) == pytest.approx(14.99, abs=0.01)


def test_same_amount_far_apart_is_not_duplicate(user):
    """Two equal charges a month apart are normal recurring billing, not a double-bill."""
    sub = Subscription.objects.create(user=user, merchant_name="Spotify", current_amount="10.99")
    now = timezone.now()
    Transaction.objects.create(user=user, subscription=sub, amount="10.99", charged_at=now - timedelta(days=30))
    Transaction.objects.create(user=user, subscription=sub, amount="10.99", charged_at=now)
    assert detect_duplicates(user.id) == []
