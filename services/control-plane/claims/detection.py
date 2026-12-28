"""
Detection service — the thing that makes claims appear on their own.

This was originally only inside the `detect_price_hikes` management command.
It's pulled out here so the SAME logic can run from three places:
  1. the CLI command (python manage.py detect_price_hikes)
  2. the charge webhook (auto-detect right after a new charge lands)
  3. a manual "Scan now" API action / a scheduled Celery task

Feature 2 ("SQL Anomaly & Price-Hike Detection"): a raw SQL WINDOW FUNCTION
(LAG) compares each charge to the previous charge for the same subscription
and flags any jump over 5%.
"""

from decimal import Decimal

from django.db import connection

from .models import Claim
from .notifications import notify

# {user_filter} is swapped for a WHERE clause when we scan a single user.
_PRICE_HIKE_SQL = """
WITH ordered AS (
    SELECT
        t.user_id,
        t.subscription_id,
        s.merchant_name,
        t.amount,
        t.charged_at,
        LAG(t.amount) OVER (
            PARTITION BY t.subscription_id
            ORDER BY t.charged_at
        ) AS prev_amount
    FROM claims_transaction t
    JOIN claims_subscription s ON s.id = t.subscription_id
    {user_filter}
)
SELECT
    user_id,
    merchant_name,
    prev_amount,
    amount AS new_amount,
    ROUND((amount - prev_amount) / prev_amount * 100, 2) AS pct_change
FROM ordered
WHERE prev_amount IS NOT NULL
  AND amount > prev_amount * 1.05
ORDER BY pct_change DESC;
"""


def find_price_hikes(user_id=None):
    """Return the raw hike rows (optionally scoped to one user)."""
    params = []
    user_filter = ""
    if user_id is not None:
        user_filter = "WHERE t.user_id = %s"
        params.append(user_id)
    sql = _PRICE_HIKE_SQL.format(user_filter=user_filter)
    with connection.cursor() as cursor:
        cursor.execute(sql, params)
        columns = [col[0] for col in cursor.description]
        return [dict(zip(columns, r)) for r in cursor.fetchall()]


def _open_claim(row, overcharge):
    """Create a DETECTED price-hike claim unless we've already opened one for
    this exact hike (same merchant + same overcharge), in ANY status — so
    re-syncing the same statement is idempotent, while a genuinely new/bigger
    hike still opens a fresh claim."""
    existing = Claim.objects.filter(
        user_id=row["user_id"],
        merchant_name=row["merchant_name"],
        claim_type=Claim.ClaimType.PRICE_HIKE,
        estimated_refund=Decimal(str(overcharge)),
    ).first()
    if existing:
        return existing, False

    claim = Claim.objects.create(
        user_id=row["user_id"],
        merchant_name=row["merchant_name"],
        claim_type=Claim.ClaimType.PRICE_HIKE,
        estimated_refund=Decimal(str(overcharge)),
        # status defaults to DETECTED
    )
    return claim, True


def detect_price_hikes(user_id=None):
    """Scan for hikes and open claims. Returns a list of result dicts:
    {id, created, merchant_name, prev_amount, new_amount, pct_change, overcharge}."""
    results = []
    for row in find_price_hikes(user_id):
        overcharge = row["new_amount"] - row["prev_amount"]
        claim, created = _open_claim(row, overcharge)
        if created:
            notify(claim.user,
                   f"Possible overcharge at {claim.merchant_name}",
                   f"Your price rose to ${row['new_amount']} (+{row['pct_change']}%). "
                   f"Avenor is checking the policy.",
                   kind="hike", claim=claim)
        results.append({
            "id": claim.id,
            "created": created,
            "merchant_name": row["merchant_name"],
            "prev_amount": row["prev_amount"],
            "new_amount": row["new_amount"],
            "pct_change": row["pct_change"],
            "overcharge": overcharge,
        })
    return results


# =============================================================
# Duplicate-charge detection: the same subscription billed the SAME amount
# twice within a short window — a double-bill the user can get refunded.
# =============================================================
_DUPLICATE_SQL = """
WITH ordered AS (
    SELECT
        t.user_id,
        t.subscription_id,
        s.merchant_name,
        t.amount,
        t.charged_at,
        LAG(t.amount) OVER (
            PARTITION BY t.subscription_id ORDER BY t.charged_at
        ) AS prev_amount,
        LAG(t.charged_at) OVER (
            PARTITION BY t.subscription_id ORDER BY t.charged_at
        ) AS prev_at
    FROM claims_transaction t
    JOIN claims_subscription s ON s.id = t.subscription_id
    {user_filter}
)
SELECT user_id, merchant_name, amount
FROM ordered
WHERE prev_amount IS NOT NULL
  AND amount = prev_amount
  AND charged_at - prev_at < INTERVAL '30 minutes'
ORDER BY merchant_name;
"""


def find_duplicates(user_id=None):
    """Return raw duplicate-charge rows (optionally scoped to one user)."""
    params = []
    user_filter = ""
    if user_id is not None:
        user_filter = "WHERE t.user_id = %s"
        params.append(user_id)
    sql = _DUPLICATE_SQL.format(user_filter=user_filter)
    with connection.cursor() as cursor:
        cursor.execute(sql, params)
        columns = [col[0] for col in cursor.description]
        return [dict(zip(columns, r)) for r in cursor.fetchall()]


def _open_duplicate_claim(row):
    """Open a DETECTED duplicate-charge claim unless we've already opened one for
    this exact double-bill (same merchant + amount), in ANY status."""
    existing = Claim.objects.filter(
        user_id=row["user_id"],
        merchant_name=row["merchant_name"],
        claim_type=Claim.ClaimType.DUPLICATE,
        estimated_refund=Decimal(str(row["amount"])),
    ).first()
    if existing:
        return existing, False
    claim = Claim.objects.create(
        user_id=row["user_id"],
        merchant_name=row["merchant_name"],
        claim_type=Claim.ClaimType.DUPLICATE,
        estimated_refund=Decimal(str(row["amount"])),
    )
    return claim, True


def detect_duplicates(user_id=None):
    """Scan for duplicate charges and open claims. Returns result dicts:
    {id, created, merchant_name, amount}."""
    results = []
    for row in find_duplicates(user_id):
        claim, created = _open_duplicate_claim(row)
        if created:
            notify(claim.user,
                   f"Duplicate charge at {claim.merchant_name}",
                   f"You were billed ${row['amount']} twice. Avenor is checking the policy.",
                   kind="duplicate", claim=claim)
        results.append({
            "id": claim.id,
            "created": created,
            "merchant_name": row["merchant_name"],
            "amount": row["amount"],
        })
    return results


def detect_all(user_id=None):
    """Run every detector. Returns {"price_hikes": [...], "duplicates": [...]}."""
    return {
        "price_hikes": detect_price_hikes(user_id),
        "duplicates": detect_duplicates(user_id),
    }
