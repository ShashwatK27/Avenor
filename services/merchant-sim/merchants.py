"""
The five bot companies. One Flask codebase (app.py) runs once per company,
selected by the MERCHANT_SLUG env var, so each gets its own localhost port and
its own console. Each entry carries what the company needs to *act*:

  - display name / look (for its console)
  - billing: the normal price, and the hiked price for a silent increase
  - scenario: what this company does when told to "emit" events
  - policy: the clauses shown on its console. The AUTHORITATIVE copy used by
    Avenor's RAG verifier is seeded separately (control-plane seed_policies),
    and is kept in step with these.
"""

MERCHANTS = {
    "netflix": {
        "name": "Netflix",
        "accent": "#E50914",
        "tagline": "Streaming",
        "cycle": "MONTHLY",
        "base_amount": 15.49,
        "hiked_amount": 18.49,
        "scenario": "price_hike",
        "policy": [
            "You can cancel your Netflix membership at any time, and it stays active until the end of the current billing period.",
            "Netflix does not provide refunds or credits for partially used membership periods.",
            "When subscription prices change, existing members are notified by email at least 30 days before the new price applies.",
            "If you were charged after cancelling, contact support within 30 days to request a review of the charge.",
        ],
    },
    "spotify": {
        "name": "Spotify",
        "accent": "#1DB954",
        "tagline": "Music",
        "cycle": "MONTHLY",
        "base_amount": 10.99,
        "hiked_amount": 13.49,
        "scenario": "price_hike",
        "policy": [
            "Spotify Premium can be cancelled anytime and remains active until the end of the paid period.",
            "When a Premium price increase takes effect, subscribers are notified by email at least 30 days in advance.",
            "If a price increase was applied without the required 30-day notice, the difference will be refunded on request.",
            "Unused Premium time may be refunded within 14 days of a charge if the service was not used.",
            "Refunds are returned to the original payment method within 5 business days.",
        ],
    },
    "adobe": {
        "name": "Adobe",
        "accent": "#FA0F00",
        "tagline": "Creative software",
        "cycle": "MONTHLY",
        "base_amount": 29.99,
        "hiked_amount": 34.99,
        "scenario": "price_hike",
        "policy": [
            "Annual plans paid monthly include an early termination fee of 50% of the remaining contract.",
            "Adobe does not offer refunds for subscription periods that have already begun.",
            "Cancellations within 14 days of the initial purchase are eligible for a full refund.",
            "Price changes apply at the next renewal and are considered accepted if the plan is not cancelled before renewal.",
            "Duplicate or erroneous charges are reviewed case by case and may take up to 30 days.",
        ],
    },
    "amazon-prime": {
        "name": "Amazon Prime",
        "accent": "#00A8E1",
        "tagline": "Retail membership",
        "cycle": "MONTHLY",
        "base_amount": 14.99,
        "hiked_amount": 16.99,
        "scenario": "duplicate",
        "policy": [
            "Amazon Prime can be cancelled at any time; a full refund is available if no Prime benefits were used in the period.",
            "If you were charged twice for the same membership, the duplicate charge is fully refundable.",
            "Prime membership price changes are communicated by email before the renewal date.",
            "Partial refunds may be issued for annual memberships based on benefits used.",
            "Approved refunds are returned to the original payment method within 3 to 5 business days.",
        ],
    },
    "nordvpn": {
        "name": "NordVPN",
        "accent": "#4687FF",
        "tagline": "VPN",
        "cycle": "MONTHLY",
        "base_amount": 11.99,
        "hiked_amount": 13.99,
        "scenario": "price_hike",
        "policy": [
            "All NordVPN subscription plans are covered by a 30-day money-back guarantee.",
            "If you request a refund within 30 days of a charge, the most recent payment is fully refunded, no questions asked.",
            "Subscriptions renew automatically at the standard rate unless cancelled before the renewal date.",
            "If a renewal price is higher than advertised at signup, the difference can be refunded on request.",
            "Refunds are processed to the original payment method within 10 business days.",
        ],
    },
}
