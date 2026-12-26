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
