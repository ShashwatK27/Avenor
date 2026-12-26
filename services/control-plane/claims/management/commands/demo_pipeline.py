"""
Watch the full claim pipeline run, end to end:

    python manage.py demo_pipeline

Creates two fresh claims (one the policy supports, one it doesn't), runs the
Policy Verifier on each, and prints the status journey so you can SEE the
state machine move: DETECTED -> ... -> PENDING_APPROVAL or REJECTED.
"""

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand

from claims.models import Claim
from claims.verifier import verify_and_advance

CASES = [
    ("IndiGo", Claim.ClaimType.REFUND,
     "My IndiGo flight was delayed by 3.5 hours and I want compensation."),
    ("Netflix", Claim.ClaimType.CANCELLATION,
     "I cancelled Netflix halfway through the month and want a refund for "
     "the unused days."),
]


class Command(BaseCommand):
    help = "Demo the full claim pipeline (detect -> verify -> advance)."

    def handle(self, *args, **options):
        User = get_user_model()
        user, _ = User.objects.get_or_create(username="demo")

        for merchant, claim_type, situation in CASES:
            claim = Claim.objects.create(
                user=user, merchant_name=merchant, claim_type=claim_type,
            )
            self.stdout.write("")
            self.stdout.write(f"=== {merchant} | claim #{claim.id} ===")
            self.stdout.write(f"  situation : {situation}")
            self.stdout.write(f"  status    : {claim.status}  (just created)")

            verdict = verify_and_advance(claim, situation)

            mark = "ELIGIBLE ✅" if verdict.get("eligible") else "NOT ELIGIBLE ❌"
            self.stdout.write(f"  verdict   : {mark}")
            self.stdout.write(f"  cited     : {verdict.get('cited_clause', '') or '(none)'}")
            self.stdout.write(f"  status    : {claim.status}  (after verify)")
