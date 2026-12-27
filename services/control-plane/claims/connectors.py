"""
Ingestion connectors — where Avenor gets the user's financial activity.

The product reads the user's real life (their bank + their email) and turns it
into the Subscription/Transaction records the detectors already understand. Each
connector is just "some source -> our records", so a real bank API or Gmail can
drop in later behind the same shape.

Today:
  - BankConnector: pulls a statement from the Fake Bank API and EXTRACTS clean
    transactions from messy bank descriptors (e.g. "NETFLIX.COM 866-..." -> Netflix).
  - (EmailConnector lives alongside this once the mailbox parser lands.)
"""

from decimal import Decimal

import requests
from django.conf import settings
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from .models import Subscription, Transaction

# How a messy bank descriptor maps to a clean merchant name. First match wins.
# A real connector would use fuzzy matching / an LLM for the long tail; the
# deterministic rules here keep the demo fast and offline (no Gemini needed).
_DESCRIPTOR_RULES = [
    ("NETFLIX", "Netflix"),
    ("SPOTIFY", "Spotify"),
    ("ADOBE", "Adobe"),
    ("NORDVPN", "NordVPN"),
    ("AMZN", "Amazon Prime"),
    ("PRIME", "Amazon Prime"),
]


def normalize_merchant(description: str) -> str:
    """Turn a raw bank descriptor into a clean merchant name."""
    up = (description or "").upper()
    for key, name in _DESCRIPTOR_RULES:
        if key in up:
            return name
    # Fallback: first alphabetic token, title-cased.
    tokens = [t for t in (description or "").split() if t.isalpha()]
    return tokens[0].title() if tokens else "Unknown"


def fetch_bank_transactions(account_ref: str) -> list[dict]:
    """Pull the raw statement from the Fake Bank API (token-protected)."""
    url = f"{settings.BANK_API_URL}/accounts/{account_ref}/transactions"
    resp = requests.get(
        url, headers={"Authorization": f"Bearer {settings.BANK_API_TOKEN}"}, timeout=10,
    )
    resp.raise_for_status()
    return resp.json().get("transactions", [])


def sync_bank(user) -> dict:
    """Pull this user's bank statement, extract clean transactions (deduped),
    and upsert the matching subscriptions. Returns {created, seen}."""
    rows = fetch_bank_transactions(user.username)
    created = 0
    for t in rows:
        ext_id = f"bank:{t.get('id')}"
        if Transaction.objects.filter(user=user, external_id=ext_id).exists():
            continue  # already ingested this statement line
        merchant = normalize_merchant(t.get("description", ""))
        amount = Decimal(str(t.get("amount") or 0))
        charged_at = parse_datetime(t.get("posted_at") or "") or timezone.now()

        sub, _ = Subscription.objects.get_or_create(
            user=user, merchant_name=merchant, defaults={"current_amount": amount},
        )
        sub.current_amount = amount
        sub.save(update_fields=["current_amount"])

        Transaction.objects.create(
            user=user, subscription=sub, amount=amount,
            charged_at=charged_at, external_id=ext_id,
        )
        created += 1
    return {"created": created, "seen": len(rows)}
