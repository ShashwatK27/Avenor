"""
A bot company. One Flask app, run once per company (MERCHANT_SLUG picks which),
so each gets its own localhost port and its own console.

The console is a MANUAL control panel — you play the company and decide what to
bill. Nothing happens on its own:

  POST /charge     {amount}            -> bill the user once at `amount` (now).
  POST /hike       {new_price}         -> a silent price hike: a baseline charge
                                          at the old price last cycle, then a
                                          higher charge now (so Avenor sees it).
  POST /duplicate  {amount}            -> double-bill: two identical charges now.
  POST /claims                         -> Avenor's executor files an approved
                                          claim here; we decide by policy + email.
  GET  / , GET /api/state , POST /reset , GET /health

Charges go to Avenor as HMAC-signed webhooks. State is in memory; /reset clears.
"""

import hashlib
import hmac
import json
import os
import threading
from datetime import datetime, timedelta, timezone

import requests
from flask import Flask, jsonify, render_template, request

from merchants import MERCHANTS

SLUG = os.environ.get("MERCHANT_SLUG", "netflix")
if SLUG not in MERCHANTS:
    raise SystemExit(f"Unknown MERCHANT_SLUG={SLUG!r}. One of: {', '.join(MERCHANTS)}")
CFG = MERCHANTS[SLUG]

AVENOR_MAIL_URL = os.environ.get(
    "AVENOR_MAIL_URL", "http://control-plane:8000/api/webhooks/mail/"
)
# Charges now go to the bank (the money truth); Avenor pulls from the bank.
BANK_CHARGE_URL = os.environ.get("BANK_CHARGE_URL", "http://fake-bank:5000/charge")
WEBHOOK_SECRET = os.environ.get("WEBHOOK_SECRET", "dev-webhook-secret-change-me")
ACCOUNT_REF = os.environ.get("ACCOUNT_REF", "demo")
USER_EMAIL = os.environ.get("DEMO_USER_EMAIL", "you@avenor.app")

app = Flask(__name__)

# ---- in-memory state (per company instance) ----
_LOCK = threading.Lock()
STATE = {
    "current_price": float(CFG["base_amount"]),  # the price the console shows / bills
    "inbox": [],   # claims Avenor filed with us
    "outbox": [],  # emails we sent (receipts, notices, claim responses)
    "events": [],  # a plain activity log
}


def _now():
    return datetime.now(timezone.utc)


def _iso(dt):
    return dt.isoformat()


def _get_price():
    with _LOCK:
        return float(STATE["current_price"])


def _set_price(amount):
    with _LOCK:
        STATE["current_price"] = round(float(amount), 2)


def _log(msg):
    with _LOCK:
        STATE["events"].insert(0, {"at": _iso(_now()), "msg": msg})
        del STATE["events"][200:]


def _send_email(subject, body, kind, to=None):
    """Send an email: record it in THIS company's outbox, and deliver a copy to
    the user's Avenor mailbox (the two-sided mail in the demo)."""
    sender = f"billing@{SLUG}.example"
    with _LOCK:
        STATE["outbox"].insert(0, {
            "at": _iso(_now()),
            "to": to or USER_EMAIL,
            "from": sender,
            "subject": subject,
            "body": body,
            "kind": kind,
        })
        del STATE["outbox"][200:]

    # Deliver to the user's mailbox in Avenor (signed, like charges).
    payload = {
        "account_ref": ACCOUNT_REF,
        "sender": sender,
        "sender_name": CFG["name"],
        "subject": subject,
        "body": body,
        "kind": kind,
        "merchant_name": CFG["name"],
    }
    raw = json.dumps(payload).encode()
    try:
        requests.post(
            AVENOR_MAIL_URL, data=raw,
            headers={"Content-Type": "application/json", "X-Avenor-Signature": _sign(raw)},
            timeout=10,
        )
    except requests.RequestException as exc:
        _log(f"mail '{subject}' FAILED to deliver: {exc}")


def _sign(body: bytes) -> str:
    return "sha256=" + hmac.new(WEBHOOK_SECRET.encode(), body, hashlib.sha256).hexdigest()


def _send_charge(amount: float, occurred_at: datetime) -> bool:
    """Post one charge to the bank (as a card network would). Avenor later pulls
    the statement from the bank and extracts the transaction."""
    payload = {
        "account_ref": ACCOUNT_REF,
        "merchant": CFG["name"],
        "amount": round(float(amount), 2),
        "occurred_at": _iso(occurred_at),
    }
    try:
        resp = requests.post(BANK_CHARGE_URL, json=payload, timeout=10)
        ok = resp.status_code in (200, 201)
    except requests.RequestException as exc:
        _log(f"charge ${amount:.2f} FAILED to reach bank: {exc}")
        return False
    _log(f"charged ${amount:.2f} -> bank ({'accepted' if ok else 'HTTP ' + str(resp.status_code)})")
    return ok


def _receipt(amount, extra=""):
    _send_email(
        subject=f"Your {CFG['name']} receipt \u2014 ${amount:.2f}",
        body=(f"We charged ${amount:.2f} to your card on file for your "
              f"{CFG['name']} subscription.{(' ' + extra) if extra else ''}"),
        kind="receipt",
    )


# =============================================================
# Manual billing actions — you drive these from the console.
# =============================================================
@app.post("/charge")
def charge():
    """Bill the user once at `amount` (defaults to the current price)."""
    data = request.get_json(silent=True) or {}
    amount = float(data.get("amount", _get_price()))
    _set_price(amount)
    _send_charge(amount, _now())
    _receipt(amount)
    _log(f"manual charge ${amount:.2f}")
    return jsonify({"ok": True, "current_price": amount,
                    "summary": f"Charged ${amount:.2f}"})


@app.post("/hike")
def hike():
    """Silent price hike: a baseline charge at the OLD price last cycle, then a
    higher charge now — so Avenor's detector has two points to compare."""
    data = request.get_json(silent=True) or {}
    old = _get_price()
    new = float(data.get("new_price", CFG["hiked_amount"]))
    _send_charge(old, _now() - timedelta(days=35))
    _send_charge(new, _now())
    _set_price(new)
    _receipt(new, extra="Your plan price has changed.")
    _log(f"price hike ${old:.2f} -> ${new:.2f}")
    return jsonify({"ok": True, "current_price": new,
                    "summary": f"Silent hike ${old:.2f} \u2192 ${new:.2f}"})


@app.post("/trial")
def trial():
    """Start a FREE trial: email a welcome notice, but DON'T bill. Nothing hits
    the bank — so only Avenor's email connector can discover this subscription."""
    days = int((request.get_json(silent=True) or {}).get("days", 30))
    _send_email(
        subject=f"Your {CFG['name']} free trial has started",
        body=(f"Welcome! Your {days}-day free trial of {CFG['name']} is active. "
              f"We'll convert it to a paid plan at ${_get_price():.2f} when it ends."),
        kind="trial",
    )
    _log(f"free trial started ({days} days) — no charge")
    return jsonify({"ok": True, "summary": f"Free trial started ({days} days)"})


@app.post("/duplicate")
def duplicate():
    """Double-bill: two identical charges moments apart."""
    data = request.get_json(silent=True) or {}
    amount = float(data.get("amount", _get_price()))
    _set_price(amount)
    _send_charge(amount, _now() - timedelta(minutes=2))
    _send_charge(amount, _now())
    _receipt(amount)
    _log(f"duplicate charge ${amount:.2f} (x2)")
    return jsonify({"ok": True, "current_price": amount,
                    "summary": f"Double-billed ${amount:.2f}"})


# =============================================================
# POST /claims — Avenor files an approved claim with us.
# =============================================================
@app.post("/claims")
def claims():
    payload = request.get_json(silent=True) or {}
    citation = (payload.get("citation") or "").strip()
    claim_type = payload.get("claim_type") or "REFUND"
    amount = payload.get("amount") or "0"

    received = {
        "at": _iso(_now()),
        "claim_type": claim_type,
        "amount": str(amount),
        "citation": citation,
    }

    # Our desk honours a claim that cites our own policy (Avenor only files
    # claims its verifier grounded in our terms). No citation -> we decline.
    if citation:
        reference = f"{SLUG[:3].upper()}-{os.urandom(4).hex().upper()}"
        decision = "APPROVED"
        received.update(decision=decision, reference=reference)
        _send_email(
            subject=f"Your {CFG['name']} claim was approved \u2014 ${amount} refunded",
            body=(f"We reviewed your claim and approved a refund of ${amount}. "
                  f"Reference {reference}. It will reach your original payment "
                  f"method shortly. Cited policy: \u201c{citation}\u201d"),
            kind="claim_approved",
        )
        _log(f"claim ({claim_type}, ${amount}) APPROVED -> {reference}")
        resp = {"decision": decision, "reference": reference,
                "merchant": CFG["name"], "refund_amount": str(amount)}
    else:
        decision = "DENIED"
        received.update(decision=decision, reference="")
        _send_email(
            subject=f"About your {CFG['name']} claim",
            body=("We reviewed your claim but could not find a policy basis to "
                  "approve it, so no refund was issued."),
            kind="claim_denied",
        )
        _log(f"claim ({claim_type}, ${amount}) DENIED (no citation)")
        resp = {"decision": decision, "reference": "", "merchant": CFG["name"]}

    with _LOCK:
        STATE["inbox"].insert(0, received)
        del STATE["inbox"][200:]
    return jsonify(resp)


# =============================================================
# POST /cancel — Avenor cancels the user's subscription with us.
# =============================================================
@app.post("/cancel")
def cancel():
    reference = f"CXL-{os.urandom(4).hex().upper()}"
    with _LOCK:
        STATE["cancelled"] = True
    _send_email(
        subject=f"Your {CFG['name']} subscription is cancelled",
        body=(f"We've cancelled your {CFG['name']} subscription at your request. "
              f"You won't be billed again. Confirmation {reference}."),
        kind="message",
    )
    _log(f"subscription CANCELLED by user via Avenor -> {reference}")
    return jsonify({"ok": True, "reference": reference,
                    "summary": "Subscription cancelled"})


# =============================================================
# Console + support
# =============================================================
@app.get("/")
def console():
    return render_template("console.html", cfg=CFG, slug=SLUG)


@app.get("/api/state")
def api_state():
    with _LOCK:
        return jsonify({
            "merchant": CFG["name"], "slug": SLUG, "accent": CFG["accent"],
            "tagline": CFG["tagline"], "policy": CFG["policy"],
            "base_amount": CFG["base_amount"], "hiked_amount": CFG["hiked_amount"],
            "current_price": STATE["current_price"],
            "inbox": list(STATE["inbox"]),
            "outbox": list(STATE["outbox"]),
            "events": list(STATE["events"]),
        })


@app.post("/reset")
def reset():
    with _LOCK:
        STATE["current_price"] = float(CFG["base_amount"])
        STATE["inbox"].clear()
        STATE["outbox"].clear()
        STATE["events"].clear()
    _log("console reset")
    return jsonify({"ok": True})


@app.get("/health")
def health():
    return jsonify({"ok": True, "merchant": CFG["name"], "slug": SLUG})


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    app.run(host="0.0.0.0", port=port)
