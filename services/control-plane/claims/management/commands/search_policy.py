"""
Semantic policy search (the "retrieval" in RAG):
  python manage.py search_policy "my flight was delayed 3.5 hours, can I get money back?"

Steps:
  1) embed the question into a 384-number vector,
  2) ask Postgres for the policy chunks whose vectors are CLOSEST,
  3) print them, best match first.

"Closest" uses cosine distance: smaller distance = more similar in meaning.
"""

from django.core.management.base import BaseCommand
from pgvector.django import CosineDistance

from claims.embeddings import embed_text
from claims.models import PolicyChunk


class Command(BaseCommand):
    help = "Find the policy clauses most similar in meaning to a question."

    def add_arguments(self, parser):
        parser.add_argument("query", type=str, help="the question, in plain English")
        parser.add_argument("--top", type=int, default=3, help="how many results")

    def handle(self, *args, **options):
        query = options["query"]
        top = options["top"]

        # 1) Turn the question into a vector.
        query_vector = embed_text(query)

        # 2) Let Postgres rank every chunk by how close its vector is.
        #    annotate() adds a computed "distance" column; order_by sorts by it.
        results = (
            PolicyChunk.objects
            .annotate(distance=CosineDistance("embedding", query_vector))
            .order_by("distance")[:top]
        )

        self.stdout.write(f'Question: "{query}"\n')
        self.stdout.write("Most relevant policy clauses:")
        for rank, chunk in enumerate(results, start=1):
            # distance 0 = identical meaning; ~1 = unrelated.
            score = round(1 - chunk.distance, 3)  # similarity (higher = better)
            self.stdout.write(
                f"  {rank}. [{chunk.merchant_name}] (similarity {score})\n"
                f"     {chunk.content}"
            )
