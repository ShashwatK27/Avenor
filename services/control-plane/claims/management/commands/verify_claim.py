"""
Demo the Policy Verifier (RAG + Gemini):
  python manage.py verify_claim --merchant IndiGo "my flight was delayed 3.5 hours"
"""

from django.core.management.base import BaseCommand

from claims.verifier import verify_claim


class Command(BaseCommand):
    help = "Check a claim's eligibility against policy using RAG + Gemini."

    def add_arguments(self, parser):
        parser.add_argument("situation", type=str, help="the claim in plain English")
        parser.add_argument("--merchant", type=str, default="", help="merchant name")

    def handle(self, *args, **options):
        merchant = options["merchant"]
        situation = options["situation"]

        self.stdout.write(f'Merchant : {merchant or "(any)"}')
        self.stdout.write(f'Situation: {situation}\n')

        verdict = verify_claim(merchant, situation)

        decision = "ELIGIBLE ✅" if verdict.get("eligible") else "NOT ELIGIBLE ❌"
        self.stdout.write(f"Decision : {decision}")
        self.stdout.write(f"Reasoning: {verdict.get('reasoning', '')}")
        self.stdout.write(f"Cited    : {verdict.get('cited_clause', '') or '(none)'}")
