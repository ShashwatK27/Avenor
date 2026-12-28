"""
Fake Bank — a stand-in for a real bank / aggregator API (Plaid-style).

This is where the user's money movements actually live. The bot companies post
their charges here (as a card network would), and Avenor pulls the statement
through a token-protected API and EXTRACTS clean transactions from the messy
bank descriptors — the same shape a real BankConnector would.

  POST /charge                         companies add a charge to the statement
  GET  /accounts/<ref>/transactions    Avenor pulls the statement (Bearer token)
  GET  / , /api/state , /reset , /health

State is in memory; /reset clears it.
"""

import hmac
import os
import threading
from datetime import datetime, timezone

from flask import Flask, jsonify, render_template, request

# How each merchant shows up on a real statement — deliberately messy, so the
# connector has to normalise it back to a clean merchant name.
DESCRIPTORS = {
    "Netflix": "NETFLIX.COM 866-579-7172 CA",
    "Spotify": "SPOTIFY P0A1B2C3 STOCKHOLM",
    "Adobe": "ADOBE *CREATIVECLD 408-536 CA",
    "Amazon Prime": "AMZN Mktp US*PRIME MMBR",
    "NordVPN": "NORDVPN.COM 4089 PANAMA",
}

BANK_API_TOKEN = os.environ.get("BANK_API_TOKEN", "dev-bank-token")
BANK_NAME = os.environ.get("BANK_NAME", "Northwind Bank")

app = Flask(__name__)

_LOCK = threading.Lock()
# account_ref -> {"transactions": [ ... ]}
ACCOUNTS: dict[str, dict] = {}
_SEQ = {"n": 0}


def _now():
    return datetime.now(timezone.utc)


def _acct(ref):
    return ACCOUNTS.setdefault(ref, {"transactions": []})


@app.post("/charge")
def charge():
    """A merchant bills the account. Body: {account_ref, merchant, amount, occurred_at}."""
    data = request.get_json(silent=True) or {}
    ref = data.get("account_ref") or "demo"
    merchant = data.get("merchant") or "Unknown"
    amount = round(float(data.get("amount") or 0), 2)
    occurred_at = data.get("occurred_at") or _now().isoformat()
    description = DESCRIPTORS.get(merchant, merchant.upper())

    with _LOCK:
        _SEQ["n"] += 1
        txn = {
            "id": f"txn_{_SEQ['n']:06d}",
            "posted_at": occurred_at,
            "description": description,
            "amount": amount,
            "currency": "USD",
        }
        _acct(ref)["transactions"].insert(0, txn)
    return jsonify({"ok": True, "transaction": txn})


@app.get("/accounts/<ref>/transactions")
def transactions(ref):
    """Avenor pulls the statement here. Requires Authorization: Bearer <token>."""
    auth = request.headers.get("Authorization", "")
    if not hmac.compare_digest(auth, f"Bearer {BANK_API_TOKEN}"):
        return jsonify({"error": "unauthorized"}), 401
    with _LOCK:
        txns = list(_acct(ref)["transactions"])
    return jsonify({"account_ref": ref, "bank": BANK_NAME, "transactions": txns})


@app.get("/")
def console():
    return render_template("console.html", bank=BANK_NAME)


@app.get("/api/state")
def api_state():
    with _LOCK:
        # The console shows the demo account (all accounts merged for simplicity).
        all_txns = []
        for ref, data in ACCOUNTS.items():
            for t in data["transactions"]:
                all_txns.append({**t, "account_ref": ref})
    all_txns.sort(key=lambda t: t["posted_at"], reverse=True)
    return jsonify({"bank": BANK_NAME, "transactions": all_txns})


@app.post("/reset")
def reset():
    with _LOCK:
        ACCOUNTS.clear()
        _SEQ["n"] = 0
    return jsonify({"ok": True})


@app.get("/health")
def health():
    return jsonify({"ok": True, "bank": BANK_NAME})


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    app.run(host="0.0.0.0", port=port)
