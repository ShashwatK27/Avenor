"""
Custom management command:  python manage.py detect_price_hikes

Scans the transactions table for subscriptions whose latest charge jumped
>5% vs the previous charge and opens a PRICE_HIKE claim for each. The real
work lives in claims/detection.py so the webhook and the Celery task share it.

This is Feature 2 ("SQL Anomaly & Price-Hike Detection").
"""

from django.core.management.base import BaseCommand

from claims.detection import detect_price_hikes


class Command(BaseCommand):
    help = "Detect silent subscription price hikes and open claims."

    def handle(self, *args, **options):
        results = detect_price_hikes()
        if not results:
            self.stdout.write("No price hikes detected.")
            return

        self.stdout.write(f"Found {len(results)} price hike(s):")
        for row in results:
            self.stdout.write(
                f"  - {row['merchant_name']}: "
                f"{row['prev_amount']} -> {row['new_amount']} "
                f"(+{row['pct_change']}%), overcharge {row['overcharge']}"
            )
            verb = "opened" if row["created"] else "already existed"
            self.stdout.write(f"    -> claim #{row['id']} {verb}")
