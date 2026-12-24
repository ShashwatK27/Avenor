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


def get_db():
    """Return the ClaimPilot database handle."""
    db_name = os.environ.get("MONGO_DB", "claimpilot")
    return get_mongo_client()[db_name]
