"""
Data models for ClaimPilot.

A Django "model" is a Python class that becomes a PostgreSQL TABLE.
Each attribute (a `models.*Field`) becomes a COLUMN. You describe the
shape in Python; `makemigrations` + `migrate` create the real tables.
You almost never write SQL by hand for this.
"""

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.utils import timezone
from pgvector.django import VectorField


class Subscription(models.Model):
    """A recurring paid service the user has (Netflix, a gym, etc.).
    ClaimPilot watches these for silent price hikes."""

    # TextChoices = a fixed menu of allowed string values. Django stores
    # the left value ("MONTHLY") and shows the right label ("Monthly").
    class BillingCycle(models.TextChoices):
        WEEKLY = "WEEKLY", "Weekly"
        MONTHLY = "MONTHLY", "Monthly"
        YEARLY = "YEARLY", "Yearly"

    class Status(models.TextChoices):
        ACTIVE = "ACTIVE", "Active"
        PAUSED = "PAUSED", "Paused"
        CANCELLED = "CANCELLED", "Cancelled"

    # ForeignKey = a link to another table (here, the built-in User).
    # "one user has many subscriptions." on_delete=CASCADE means: if the
    # user is deleted, delete their subscriptions too. related_name lets
    # us go backwards: `user.subscriptions.all()`.
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="subscriptions",
    )
    merchant_name = models.CharField(max_length=120)

    # DecimalField (NOT FloatField!) for money — floats lose precision
    # (0.1 + 0.2 != 0.3). max_digits=10, decimal_places=2 -> up to 99,999,999.99
    current_amount = models.DecimalField(max_digits=10, decimal_places=2)

    billing_cycle = models.CharField(
        max_length=10, choices=BillingCycle.choices, default=BillingCycle.MONTHLY
    )
    status = models.CharField(
        max_length=10, choices=Status.choices, default=Status.ACTIVE
    )
    # auto_now_add: set once, automatically, when the row is created.
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        # What shows in the admin panel / shell instead of "Subscription object (1)".
        return f"{self.merchant_name} — {self.current_amount} ({self.user})"


class Transaction(models.Model):
    """One actual charge that hit the user's account. The SQL price-hike
    queries (Feature 2) run over these rows."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="transactions",
    )
    # SET_NULL: if the subscription is deleted, keep the transaction but
    # null out the link (we don't want to lose financial history).
    subscription = models.ForeignKey(
        Subscription,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="transactions",
    )
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    charged_at = models.DateTimeField()

    # The messy, original payload for this charge lives in MongoDB.
    # We keep only its id here, as a bridge between the two databases.
    mongo_event_id = models.CharField(max_length=64, null=True, blank=True)

    # Stable id from the source system (e.g. "bank:txn_000123"), so re-syncing
    # the same statement doesn't create the charge twice.
    external_id = models.CharField(max_length=80, blank=True, default="", db_index=True)

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        # Default sort order when we query: newest charge first.
        ordering = ["-charged_at"]

    def __str__(self):
        return f"{self.amount} on {self.charged_at:%Y-%m-%d}"


class Claim(models.Model):
    """A detected issue ClaimPilot wants to act on (a refund, a cancellation,
    a price-hike dispute). Its `status` is a STATE MACHINE — see below."""

    class ClaimType(models.TextChoices):
        PRICE_HIKE = "PRICE_HIKE", "Silent price hike"
        REFUND = "REFUND", "Refund claim"
        DUPLICATE = "DUPLICATE", "Duplicate charge"
        CANCELLATION = "CANCELLATION", "Cancellation"

    # ---- The state machine's possible states ----
    class Status(models.TextChoices):
        DETECTED = "DETECTED", "Detected"
        POLICY_CHECKED = "POLICY_CHECKED", "Policy checked"
        PENDING_APPROVAL = "PENDING_APPROVAL", "Pending approval"
        SUBMITTED = "SUBMITTED", "Submitted"
        RESOLVED = "RESOLVED", "Resolved"
        REJECTED = "REJECTED", "Rejected"

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="claims",
    )
    merchant_name = models.CharField(max_length=120)
    claim_type = models.CharField(max_length=20, choices=ClaimType.choices)
    estimated_refund = models.DecimalField(
        max_digits=10, decimal_places=2, default=0
    )
    status = models.CharField(
        max_length=20, choices=Status.choices, default=Status.DETECTED
    )
    # The exact policy clause the Policy Verifier agent cited (Feature 3).
    policy_citation = models.TextField(blank=True, default="")
    # The reference number the merchant returned once the claim was filed
    # (set by the Executor after a human approves). Proof it was submitted.
    merchant_reference = models.CharField(max_length=64, blank=True, default="")
    # Links this claim to its paused LangGraph run so it can be resumed
    # after the human approves (Feature 3 / Week 3).
    langgraph_thread_id = models.CharField(max_length=64, null=True, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    resolved_at = models.DateTimeField(null=True, blank=True)

    # =========================================================
    # THE STATE MACHINE — the core safety mechanism.
    #
    # A claim may only move along approved edges. This map says
    # "from state X, you may only go to these states." Anything
    # else is illegal and gets rejected. This is HOW we guarantee
    # nothing reaches SUBMITTED (an external action) without first
    # passing through PENDING_APPROVAL (the human gate).
    # =========================================================
    ALLOWED_TRANSITIONS = {
        Status.DETECTED: {Status.POLICY_CHECKED, Status.REJECTED},
        Status.POLICY_CHECKED: {Status.PENDING_APPROVAL, Status.REJECTED},
        Status.PENDING_APPROVAL: {Status.SUBMITTED, Status.REJECTED},
        Status.SUBMITTED: {Status.RESOLVED, Status.REJECTED},
        Status.RESOLVED: set(),   # terminal — no way out
        Status.REJECTED: set(),   # terminal — no way out
    }

    def can_transition_to(self, new_status: str) -> bool:
        """Is moving from the current status to new_status allowed?"""
        return new_status in self.ALLOWED_TRANSITIONS.get(self.status, set())

    def transition_to(self, new_status: str, *, save: bool = True):
        """Move the claim to new_status, but ONLY if the edge is legal.
        Raises ValidationError on an illegal jump (e.g. DETECTED -> SUBMITTED,
        which would skip the human approval gate)."""
        if not self.can_transition_to(new_status):
            raise ValidationError(
                f"Illegal transition: {self.status} -> {new_status}"
            )
        self.status = new_status
        if new_status in (self.Status.RESOLVED, self.Status.REJECTED):
            self.resolved_at = timezone.now()
        if save:
            self.save(update_fields=["status", "resolved_at"])

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.claim_type} @ {self.merchant_name} [{self.status}]"


class Connection(models.Model):
    """A linked data source the user connected to Avenor (their bank, their
    email). Holds the connection state the Settings page shows and the sync
    pipeline respects — a disconnected source is skipped on the next sync."""

    class Provider(models.TextChoices):
        BANK = "bank", "Bank"
        EMAIL = "email", "Email"

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="connections",
    )
    provider = models.CharField(max_length=16, choices=Provider.choices)
    label = models.CharField(max_length=120)        # e.g. "Northwind Bank"
    connected = models.BooleanField(default=True)
    last_synced_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("user", "provider")
        ordering = ["provider"]

    def __str__(self):
        return f"{self.get_provider_display()} — {self.label} ({self.user})"


class Notification(models.Model):
    """Avenor talking TO the user — the bell. Created as claims move through the
    pipeline (overcharge found, action needed, refund approved, declined,
    subscription cancelled). This is Avenor's own channel, distinct from the
    simulated email inbox the connectors read."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="notifications",
    )
    title = models.CharField(max_length=160)
    body = models.TextField(blank=True, default="")
    # hike | duplicate | pending | approved | rejected | cancelled | info
    kind = models.CharField(max_length=24, default="info")
    claim = models.ForeignKey(
        "Claim", on_delete=models.SET_NULL, null=True, blank=True, related_name="notifications",
    )
    is_read = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.title} ({self.user})"


class Email(models.Model):
    """An email in the USER's mailbox. The bot companies deliver their receipts,
    price notices and claim responses here (via the signed /api/webhooks/mail/
    endpoint), and Avenor itself can drop in alerts. This is the user side of the
    two-sided mail in the demo — the companies keep their own outbox."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="emails",
    )
    sender = models.CharField(max_length=160)        # address, e.g. billing@spotify.example
    sender_name = models.CharField(max_length=120)   # display, e.g. "Spotify" or "Avenor"
    subject = models.CharField(max_length=200)
    body = models.TextField(blank=True, default="")
    # receipt | price_notice | trial | claim_approved | claim_denied | alert | message
    kind = models.CharField(max_length=24, default="message")
    merchant_name = models.CharField(max_length=120, blank=True, default="")
    is_read = models.BooleanField(default=False)
    # Whether the EmailConnector has already parsed this message (discovered its
    # subscription / read its notice), so re-syncing doesn't process it twice.
    ingested = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.sender_name}: {self.subject} ({self.user})"


class PolicyVerdict(models.Model):
    """A cached Policy-Verifier result for a (merchant, claim type) pair.

    The grounded verdict for, say, a Netflix price hike is the same every time
    (the policy doesn't change between claims), so we compute it with Gemini
    ONCE and reuse it. This is the main cure for slow policy checks: the first
    claim of a kind pays the LLM latency; every claim after it is instant.
    Clearing this row (or the admin 'recheck') forces a fresh verification."""

    merchant_name = models.CharField(max_length=120)
    claim_type = models.CharField(max_length=20, choices=Claim.ClaimType.choices)
    eligible = models.BooleanField()
    cited_clause = models.TextField(blank=True, default="")
    reasoning = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        # One cached verdict per merchant + claim type.
        unique_together = ("merchant_name", "claim_type")

    def __str__(self):
        verdict = "eligible" if self.eligible else "not eligible"
        return f"{self.merchant_name} / {self.claim_type}: {verdict} (cached)"


class PolicyChunk(models.Model):
    """A small piece of a merchant/airline policy, plus its embedding.

    A long policy document is split into chunks (short passages). Each chunk
    is turned into an embedding (a list of 384 numbers capturing its meaning)
    and stored here. To answer a question we embed the question and find the
    chunks whose embeddings are CLOSEST — that's semantic search (RAG)."""

    merchant_name = models.CharField(max_length=120)
    content = models.TextField()  # the actual policy passage text

    # The 384-number meaning-fingerprint. Null until we compute it.
    # 384 matches the local embedding model 'all-MiniLM-L6-v2'.
    embedding = VectorField(dimensions=384, null=True, blank=True)

    # Link back to the full policy document stored in MongoDB.
    source_doc_id = models.CharField(max_length=64, null=True, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.merchant_name} chunk #{self.id}"
