"""
Turn text into embeddings (384-number meaning-vectors) using a small
model that runs locally — no API key, no internet after the first download.

We load the model ONCE (lru_cache) because loading is slow; after that,
embedding text is fast.
"""

from functools import lru_cache

from fastembed import TextEmbedding

# all-MiniLM-L6-v2 outputs 384-dim vectors -> matches our VectorField(384).
MODEL_NAME = "sentence-transformers/all-MiniLM-L6-v2"
CACHE_DIR = "/app/.model_cache"  # persisted via a Docker volume


@lru_cache(maxsize=1)
def _model():
    """Load (and on first run, download) the embedding model, once."""
    return TextEmbedding(model_name=MODEL_NAME, cache_dir=CACHE_DIR)


def embed_text(text: str) -> list[float]:
    """One string -> one 384-number vector (a plain Python list)."""
    vector = next(iter(_model().embed([text])))
    return vector.tolist()


def embed_many(texts) -> list[list[float]]:
    """Many strings -> many vectors (more efficient than calling one by one)."""
    return [vector.tolist() for vector in _model().embed(list(texts))]
