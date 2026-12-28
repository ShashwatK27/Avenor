"""
Helpers for Avenor's own notifications to the user (the bell).

Kept tiny and import-light so detection / verifier / executor can call it
without creating import cycles. Never raises into the caller — a failed
notification must not break a claim's progress.
"""

from .models import Notification


def notify(user, title: str, body: str = "", kind: str = "info", claim=None) -> None:
    """Drop a notification in the user's bell. Best-effort."""
    try:
        Notification.objects.create(
            user=user, title=title, body=body, kind=kind, claim=claim,
        )
    except Exception:  # noqa: BLE001 — notifications are never critical path
        pass
