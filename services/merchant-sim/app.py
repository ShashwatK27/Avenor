"""
A bot company. One Flask app, run once per company (MERCHANT_SLUG picks which),
so each gets its own localhost port and its own console.

What a company does:
  POST /emit    -> bill the user: send one or more HMAC-signed charge webhooks
                   into Avenor (a silent price hike, a duplicate charge, or a
                   normal charge). This is what kicks the whole pipeline off.
  POST /claims  -> Avenor's executor files an approved claim here. The company
                   decides by its policy, mails the user a response, and returns
                   a decision + reference number.
  GET  /        -> the company console: its inbox (claims filed), its outbox
                   (receipts + responses it sent), and an event log.
  GET  /api/state, POST /reset, GET /health -> support the console + demo reset.

Everything is kept in memory — a company is a throwaway demo actor, and /reset
(or a restart) clears it.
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

AVENOR_WEBHOOK_URL = os.environ.get(
    "AVENOR_WEBHOOK_URL", "http://control-plane:8000/api/webhooks/charge/"
)
WEBHOOK_SECRET = os.environ.get("WEBHOOK_SECRET", "dev-webhook-secret-change-me")
ACCOUNT_REF = os.environ.get("ACCOUNT_REF", "demo")
USER_EMAIL = os.environ.get("DEMO_USER_EMAIL", "you@avenor.app")

app = Flask(__name__)

# ---- in-memory state (per company instance) ----
_LOCK = threading.Lock()
STATE = {
    "inbox": [],   # claims Avenor filed with us
    "outbox": [],  # emails we sent (receipts, notices, claim responses)
    "events": [],  # a plain activity log
}


def _now():
    return datetime.now(timezone.utc)


def _iso(dt):
    return dt.isoformat()


def _log(msg):
    with _LOCK:
        STATE["events"].insert(0, {"at": _iso(_now()), "msg": msg})
        del STATE["events"][200:]


def _send_email(subject, body, kind, to=None):
    """Record an email in this company's outbox (the 'company mail' side)."""
    with _LOCK:
        STATE["outbox"].insert(0, {
            "at": _iso(_now()),
            "to": to or USER_EMAIL,
            "from": f"billing@{SLUG}.example",
            "subject": subject,
            "body": body,
            "kind": kind,
        })
        del STATE["outbox"][200:]


def _sign(body: bytes) -> str:
    return "sha256=" + hmac.new(WEBHOOK_SECRET.encode(), body, hashlib.sha256).hexdigest()


def _send_charge(amount: float, occurred_at: datetime) -> bool:
    """POST one signed charge webhook into Avenor."""
    payload = {
        "account_ref": ACCOUNT_REF,
        "merchant": {"name": CFG["name"]},
        "amount": round(float(amount), 2),
        "occurred_at": _iso(occurred_at),
        "source": f"{SLUG}-billing",
    }
    body = json.dumps(payload).encode()
    try:
        resp = requests.post(
            AVENOR_WEBHOOK_URL,
            data=body,
            headers={"Content-Type": "application/json", "X-Avenor-Signature": _sign(body)},
            timeout=10,
        )
        ok = resp.status_code in (200, 201)
    except requests.RequestException as exc:
        _log(f"charge ${amount:.2f} FAILED to reach Avenor: {exc}")
        return False
    _log(f"charged ${amount:.2f} -> Avenor ({'accepted' if ok else 'HTTP ' + str(resp.status_code)})")
    return ok


# =============================================================
# POST /emit — the company bills the user.
# =============================================================
@app.post("/emit")
def emit():
    scenario = (request.json or {}).get("scenario") if request.is_json else None
    scenario = scenario or CFG["scenario"]
    now = _now()
    base = CFG["base_amount"]

    if scenario == "price_hike":
        hiked = CFG["hiked_amount"]
        # A baseline charge last cycle, then a higher one now — with NO advance
        # notice. That silent increase is what Avenor is meant to catch.
        _send_charge(base, now - timedelta(days=35))
        _send_charge(hiked, now)
        _send_email(
            subject=f"Your {CFG['name']} receipt — ${hiked:.2f}",
            body=(f"Thanks for being a {CFG['name']} member. We charged "
                  f"${hiked:.2f} to your card on file."),
            kind="receipt",
        )
        summary = f"Silent price hike: ${base:.2f} -> ${hiked:.2f}"

    elif scenario == "duplicate":
        # Two identical charges moments apart — a double-bill.
        _send_charge(base, now - timedelta(minutes=2))
        _send_charge(base, now)
        _send_email(
            subject=f"Your {CFG['name']} receipt — ${base:.2f}",
            body=f"We charged ${base:.2f} for your {CFG['name']} membership.",
            kind="receipt",
        )
        summary = f"Duplicate charge: ${base:.2f} billed twice"

    else:  # normal
        _send_charge(base, now)
        _send_email(
            subject=f"Your {CFG['name']} receipt — ${base:.2f}",
            body=f"We charged ${base:.2f} for your {CFG['name']} subscription.",
            kind="receipt",
        )
        summary = f"Normal charge: ${base:.2f}"

    _log(f"emit ({scenario}): {summary}")
    return jsonify({"merchant": CFG["name"], "scenario": scenario, "summary": summary})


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
            subject=f"Your {CFG['name']} claim was approved — ${amount} refunded",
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
            "base_amount": CFG["base_amount"], "scenario": CFG["scenario"],
            "inbox": list(STATE["inbox"]),
            "outbox": list(STATE["outbox"]),
            "events": list(STATE["events"]),
        })


@app.post("/reset")
def reset():
    with _LOCK:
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
