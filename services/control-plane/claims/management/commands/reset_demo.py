"""
Reset the demo to a clean slate in one command:

    python manage.py reset_demo          # resets the 'demo' user
    python manage.py reset_demo --user me # resets another user

What it does:
  * deletes the user's Notifications, Claims, Transactions, Emails and
    Subscriptions (so the dashboard, bell and lists are empty);
  * POSTs /reset to the Fake Bank and each of the five bot companies (so their
    statements, inboxes/outboxes and current prices go back to baseline).

What it keeps: the user account, seeded policies, and the warmed PolicyVerdict
cache — so the next 'Sync bank' demo runs instantly without a Gemini call.
"""

import requests
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand

from claims.models import Claim, Email, Notification, Subscription, Transaction


class Command(BaseCommand):
    help = "Wipe a demo user's data and reset the bank + bot companies."

    def add_arguments(self, parser):
        parser.add_argument("--user", default="demo", help="username to reset (default: demo)")
        parser.add_argument("--keep-services", action="store_true",
                            help="don't call the bank/company /reset endpoints")

    def handle(self, *args, **opts):
        User = get_user_model()
        user = User.objects.filter(username=opts["user"]).first()
        if user is None:
            self.stderr.write(self.style.ERROR(f"No user '{opts['user']}'."))
            return

        counts = {
            "notifications": Notification.objects.filter(user=user).delete()[0],
            "claims": Claim.objects.filter(user=user).delete()[0],
            "transactions": Transaction.objects.filter(user=user).delete()[0],
            "emails": Email.objects.filter(user=user).delete()[0],
            "subscriptions": Subscription.objects.filter(user=user).delete()[0],
        }
        wiped = ", ".join(f"{v} {k}" for k, v in counts.items())
        self.stdout.write(self.style.SUCCESS(f"Cleared for {user.username}: {wiped}."))

        if opts["keep_services"]:
            return

        targets = {"fake-bank": settings.BANK_API_URL, **settings.DEMO_MERCHANTS}
        for name, base in targets.items():
            try:
                resp = requests.post(f"{base}/reset", timeout=8)
                ok = resp.status_code in (200, 201)
            except requests.RequestException as exc:
                self.stderr.write(self.style.WARNING(f"  {name}: could not reset ({exc})"))
                continue
            mark = self.style.SUCCESS("reset") if ok else self.style.WARNING(f"HTTP {resp.status_code}")
            self.stdout.write(f"  {name}: {mark}")
