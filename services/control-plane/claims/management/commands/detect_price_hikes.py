"""
Custom management command:  python manage.py detect_price_hikes

Scans the transactions table with a raw SQL WINDOW FUNCTION to find
subscriptions whose latest charge jumped >5% vs the previous charge,
then opens a PRICE_HIKE claim (status DETECTED) for each one.

This is Feature 2 ("SQL Anomaly & Price-Hike Detection") and the thing
that makes claims appear automatically instead of us typing them.
"""

from decimal import Decimal

from django.core.management.base import BaseCommand
from django.db import connection

from claims.models import Claim

# ---- The raw SQL. The star is LAG() OVER (PARTITION BY ... ORDER BY ...) ----
# CTE "ordered": for each charge, also fetch the PREVIOUS charge's amount
#                for the SAME subscription, in date order.
# Final SELECT:  keep only rows where the amount rose more than 5%.
PRICE_HIKE_SQL = """
WITH ordered AS (
    SELECT
        t.user_id,
        t.subscription_id,
        s.merchant_name,
        t.amount,
        t.charged_at,
        LAG(t.amount) OVER (
            PARTITION BY t.subscription_id
            ORDER BY t.charged_at
        ) AS prev_amount
    FROM claims_transaction t
    JOIN claims_subscription s ON s.id = t.subscription_id
)
SELECT
    user_id,
    merchant_name,
    prev_amount,
    amount AS new_amount,
    ROUND((amount - prev_amount) / prev_amount * 100, 2) AS pct_change
FROM ordered
WHERE prev_amount IS NOT NULL
  AND amount > prev_amount * 1.05
ORDER BY pct_change DESC;
"""


class Command(BaseCommand):
    help = "Detect silent subscription price hikes and open claims."

    def handle(self, *args, **options):
        # Run raw SQL through Django's DB connection.
        with connection.cursor() as cursor:
            cursor.execute(PRICE_HIKE_SQL)
            columns = [col[0] for col in cursor.description]
            rows = [dict(zip(columns, r)) for r in cursor.fetchall()]

        if not rows:
            self.stdout.write("No price hikes detected.")
            return

        self.stdout.write(f"Found {len(rows)} price hike(s):")
        for row in rows:
            overcharge = row["new_amount"] - row["prev_amount"]
            self.stdout.write(
                f"  - {row['merchant_name']}: "
                f"{row['prev_amount']} -> {row['new_amount']} "
                f"(+{row['pct_change']}%), overcharge {overcharge}"
            )
            claim = self._open_claim(row, overcharge)
            verb = "opened" if claim["created"] else "already existed"
            self.stdout.write(f"    -> claim #{claim['id']} {verb}")

    def _open_claim(self, row, overcharge):
        """Create a DETECTED price-hike claim if none is already active."""
        existing = Claim.objects.filter(
            user_id=row["user_id"],
            merchant_name=row["merchant_name"],
            claim_type=Claim.ClaimType.PRICE_HIKE,
        ).exclude(
            status__in=[Claim.Status.RESOLVED, Claim.Status.REJECTED],
        ).first()
        if existing:
            return {"id": existing.id, "created": False}

        claim = Claim.objects.create(
            user_id=row["user_id"],
            merchant_name=row["merchant_name"],
            claim_type=Claim.ClaimType.PRICE_HIKE,
            estimated_refund=Decimal(str(overcharge)),
            # status defaults to DETECTED
        )
        return {"id": claim.id, "created": True}
