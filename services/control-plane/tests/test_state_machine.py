"""The claim state machine is the HITL safety guarantee — test it hard."""

import pytest
from django.core.exceptions import ValidationError

from claims.models import Claim

pytestmark = pytest.mark.django_db


def _claim(user, status=Claim.Status.DETECTED):
    return Claim.objects.create(
        user=user, merchant_name="Netflix",
        claim_type=Claim.ClaimType.PRICE_HIKE, estimated_refund="3.00", status=status,
    )


def test_full_legal_path(user):
    c = _claim(user)
    c.transition_to(Claim.Status.POLICY_CHECKED)
    c.transition_to(Claim.Status.PENDING_APPROVAL)
    c.transition_to(Claim.Status.SUBMITTED)
    c.transition_to(Claim.Status.RESOLVED)
    assert c.status == Claim.Status.RESOLVED
    assert c.resolved_at is not None


def test_cannot_skip_the_human_gate(user):
    """DETECTED -> SUBMITTED must be impossible (it would skip approval)."""
    c = _claim(user)
    with pytest.raises(ValidationError):
        c.transition_to(Claim.Status.SUBMITTED)
    c.refresh_from_db()
    assert c.status == Claim.Status.DETECTED


def test_terminal_states_have_no_exit(user):
    resolved = _claim(user, status=Claim.Status.RESOLVED)
    rejected = _claim(user, status=Claim.Status.REJECTED)
    assert resolved.can_transition_to(Claim.Status.SUBMITTED) is False
    assert rejected.can_transition_to(Claim.Status.PENDING_APPROVAL) is False
    with pytest.raises(ValidationError):
        resolved.transition_to(Claim.Status.SUBMITTED)


def test_rejected_from_any_live_state(user):
    c = _claim(user, status=Claim.Status.PENDING_APPROVAL)
    c.transition_to(Claim.Status.REJECTED)
    assert c.status == Claim.Status.REJECTED
    assert c.resolved_at is not None
