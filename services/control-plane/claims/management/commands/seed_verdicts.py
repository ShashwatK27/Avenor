"""
Warm the Policy-Verifier cache for the five demo bot companies:
  python manage.py seed_verdicts

Why: verification runs on Gemini (RAG-grounded), and the free tier is both slow
and hard-capped (20 requests/day). The PolicyVerdict cache means each
(merchant, claim type) is only ever verified once; this command pre-fills it so
the live demo never stalls on a quota/outage. The verdicts and citations below
match what the grounded verifier concludes from each company's seeded policy
(see seed_policies) — a mix of approvals and denials, each citing a real clause.

Clearing a row (or PolicyVerdict.objects.all().delete()) forces a fresh, live
verification the next time a claim of that kind appears.
"""

from django.core.management.base import BaseCommand

from claims.models import Claim, PolicyVerdict

# (merchant, claim_type) -> (eligible, cited_clause, reasoning)
VERDICTS = [
    ("Netflix", Claim.ClaimType.PRICE_HIKE, False,
     "Netflix does not provide refunds or credits for partially used membership periods.",
     "The policy explicitly refuses refunds for partially used periods, so the price difference is not refundable."),
    ("Spotify", Claim.ClaimType.PRICE_HIKE, True,
     "If a price increase was applied without the required 30-day notice, the difference will be refunded on request.",
     "The increase was applied with no advance notice, which the policy says is refundable."),
    ("Adobe", Claim.ClaimType.PRICE_HIKE, False,
     "Price changes apply at the next renewal and are considered accepted if the plan is not cancelled before renewal.",
     "The policy treats an un-cancelled renewal as acceptance of the new price, so there is no basis for a refund."),
    ("Amazon Prime", Claim.ClaimType.DUPLICATE, True,
     "If you were charged twice for the same membership, the duplicate charge is fully refundable.",
     "The policy fully refunds duplicate membership charges."),
    ("NordVPN", Claim.ClaimType.PRICE_HIKE, True,
     "If a renewal price is higher than advertised at signup, the difference can be refunded on request.",
     "A silent renewal increase above the signup price is refundable under the policy."),
]


class Command(BaseCommand):
    help = "Pre-fill the PolicyVerdict cache for the demo bot companies."

    def handle(self, *args, **options):
        for merchant, claim_type, eligible, clause, reasoning in VERDICTS:
            PolicyVerdict.objects.update_or_create(
                merchant_name=merchant,
                claim_type=claim_type,
                defaults={"eligible": eligible, "cited_clause": clause,
                          "reasoning": reasoning},
            )
            verdict = "eligible" if eligible else "not eligible"
            self.stdout.write(f"{merchant} / {claim_type}: {verdict}")
        self.stdout.write(self.style.SUCCESS(
            f"Done. {PolicyVerdict.objects.count()} cached verdicts."))
