"""
Seed sample merchant/airline policies for the RAG knowledge base:
  python manage.py seed_policies

For each merchant we:
  1) store the FULL policy text in MongoDB (merchant_policies),
  2) split it into clauses (chunks),
  3) embed each clause and save it to Postgres (policy_chunks) with its vector.

Re-running is safe: it clears and re-seeds each merchant's chunks.
"""

from django.core.management.base import BaseCommand
from django.utils import timezone

from claims.embeddings import embed_many
from claims.models import PolicyChunk
from claims.mongo import get_db

# Each policy is written as a list of clauses (already "chunked" for clarity).
POLICIES = {
    "IndiGo": [
        "Flights delayed by more than 3 hours are eligible for a refund of up to 5000 rupees.",
        "If a flight is cancelled by the airline, passengers are entitled to a full refund or a free reschedule.",
        "Cancellations made by the passenger at least 24 hours before departure receive a full refund minus a 500 rupee fee.",
        "No-shows and cancellations within 2 hours of departure are non-refundable.",
        "Refunds for eligible claims are processed to the original payment method within 7 working days.",
    ],
    "Netflix": [
        "You can cancel your Netflix membership at any time, and it stays active until the end of the current billing period.",
        "Netflix does not provide refunds or credits for partially used membership periods.",
        "When subscription prices change, existing members are notified by email at least 30 days before the new price applies.",
        "If you were charged after cancelling, contact support within 30 days to request a review of the charge.",
    ],
    "Amazon": [
        "Most items can be returned within 30 days of delivery for a full refund.",
        "Items must be returned in their original condition and packaging to qualify for a refund.",
        "Refunds are issued to the original payment method within 5 to 7 business days after the return is received.",
        "Digital purchases and gift cards are generally non-refundable once redeemed.",
        "If you were charged twice for the same order, the duplicate charge is fully refundable.",
    ],
    # ---- The five demo bot companies (kept in step with services/merchant-sim) ----
    "Spotify": [
        "Spotify Premium can be cancelled anytime and remains active until the end of the paid period.",
        "When a Premium price increase takes effect, subscribers are notified by email at least 30 days in advance.",
        "If a price increase was applied without the required 30-day notice, the difference will be refunded on request.",
        "Unused Premium time may be refunded within 14 days of a charge if the service was not used.",
        "Refunds are returned to the original payment method within 5 business days.",
    ],
    "Adobe": [
        "Annual plans paid monthly include an early termination fee of 50% of the remaining contract.",
        "Adobe does not offer refunds for subscription periods that have already begun.",
        "Cancellations within 14 days of the initial purchase are eligible for a full refund.",
        "Price changes apply at the next renewal and are considered accepted if the plan is not cancelled before renewal.",
        "Duplicate or erroneous charges are reviewed case by case and may take up to 30 days.",
    ],
    "Amazon Prime": [
        "Amazon Prime can be cancelled at any time; a full refund is available if no Prime benefits were used in the period.",
        "If you were charged twice for the same membership, the duplicate charge is fully refundable.",
        "Prime membership price changes are communicated by email before the renewal date.",
        "Partial refunds may be issued for annual memberships based on benefits used.",
        "Approved refunds are returned to the original payment method within 3 to 5 business days.",
    ],
    "NordVPN": [
        "All NordVPN subscription plans are covered by a 30-day money-back guarantee.",
        "If you request a refund within 30 days of a charge, the most recent payment is fully refunded, no questions asked.",
        "Subscriptions renew automatically at the standard rate unless cancelled before the renewal date.",
        "If a renewal price is higher than advertised at signup, the difference can be refunded on request.",
        "Refunds are processed to the original payment method within 10 business days.",
    ],
}


class Command(BaseCommand):
    help = "Seed merchant policies into MongoDB and embed their chunks into Postgres."

    def handle(self, *args, **options):
        db = get_db()

        for merchant, clauses in POLICIES.items():
            # 1) Store the full policy document in MongoDB.
            full_text = "\n".join(clauses)
            result = db.merchant_policies.insert_one({
                "merchant_name": merchant,
                "version": 1,
                "full_text": full_text,
                "updated_at": timezone.now().isoformat(),
            })
            mongo_id = str(result.inserted_id)

            # 2) Clear any previous chunks for this merchant (idempotent re-seed).
            PolicyChunk.objects.filter(merchant_name=merchant).delete()

            # 3) Embed all clauses at once, then save each as a PolicyChunk.
            vectors = embed_many(clauses)
            chunks = [
                PolicyChunk(
                    merchant_name=merchant,
                    content=clause,
                    embedding=vector,
                    source_doc_id=mongo_id,
                )
                for clause, vector in zip(clauses, vectors)
            ]
            PolicyChunk.objects.bulk_create(chunks)

            self.stdout.write(
                f"{merchant}: stored full policy in Mongo ({mongo_id}), "
                f"embedded {len(chunks)} chunks into Postgres."
            )

        total = PolicyChunk.objects.count()
        self.stdout.write(self.style.SUCCESS(f"Done. {total} policy chunks total."))
