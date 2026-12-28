"""
A thin MongoDB helper.

Unlike Postgres (which Django's ORM manages), we talk to MongoDB directly
with pymongo — perfect for shapeless "just store whatever arrived" data.
Connection details come from the environment (the same .env the mongo
container uses). We reach it by the compose SERVICE NAME 'mongo'.
"""

import os
from functools import lru_cache

from pymongo import MongoClient


@lru_cache(maxsize=1)
def get_mongo_client():
    """One shared client, created once (lru_cache) and reused."""
    user = os.environ.get("MONGO_INITDB_ROOT_USERNAME", "claimpilot")
    password = os.environ.get("MONGO_INITDB_ROOT_PASSWORD", "claimpilot_dev_pw")
    host = os.environ.get("MONGO_HOST", "mongo")
    port = os.environ.get("MONGO_PORT", "27017")
    # authSource=admin: the root user lives in the 'admin' database.
    uri = f"mongodb://{user}:{password}@{host}:{port}/?authSource=admin"
    return MongoClient(uri)


@lru_cache(maxsize=1)
def _ensure_indexes(db):
    """Create the raw_events TTL index once per process. Raw webhook payloads
    are kept for data-minimisation reasons only as long as useful, then Mongo
    expires them automatically (default 30 days)."""
    ttl_days = int(os.environ.get("MONGO_RAW_TTL_DAYS", "30"))
    db.raw_events.create_index("received_at", expireAfterSeconds=ttl_days * 86400)
    return True


def get_db():
    """Return the ClaimPilot database handle."""
    db_name = os.environ.get("MONGO_DB", "claimpilot")
    db = get_mongo_client()[db_name]
    try:
        _ensure_indexes(db)
    except Exception:  # noqa: BLE001 — index creation must never break a request
        pass
    return db
