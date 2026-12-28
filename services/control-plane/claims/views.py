"""
Views = the code that runs when a URL is hit.

A ViewSet bundles the standard endpoints for a model:
    GET    /api/claims/        -> list
    POST   /api/claims/        -> create
    GET    /api/claims/5/      -> retrieve one
    PATCH  /api/claims/5/      -> update
    DELETE /api/claims/5/      -> delete

@action adds EXTRA custom endpoints beyond the standard set — that's how
we add the all-important human-approval gate.
"""

import hashlib
import hmac
import uuid
from decimal import Decimal

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import mixins
from rest_framework import status as http_status
from rest_framework import viewsets
from rest_framework.decorators import action, api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework_simplejwt.tokens import RefreshToken, TokenError
from rest_framework_simplejwt.views import TokenObtainPairView


class AuthRateThrottle(AnonRateThrottle):
    """Rate-limit the unauthenticated auth endpoints (login/register) by IP to
    blunt brute-force and credential stuffing. Rate from the 'auth' scope."""
    scope = "auth"


class ThrottledTokenObtainPairView(TokenObtainPairView):
    """Login (JWT obtain) with the auth throttle applied."""
    throttle_classes = [AuthRateThrottle]

from .models import Claim, Connection, Email, Notification, Subscription, Transaction
from .mongo import get_db
from .serializers import (
    ClaimSerializer,
    ConnectionSerializer,
    EmailSerializer,
    NotificationSerializer,
    SubscriptionSerializer,
    TransactionSerializer,
)
from .tasks import (
    bank_sync_task,
    cancel_subscription_task,
    run_detection_task,
    submit_claim_task,
    verify_claim_task,
)


class OwnedByUserMixin:
    """Scope every endpoint to the logged-in user:
      - get_queryset: you only SEE your own rows (no peeking at others')
      - perform_create: new rows are owned by YOU automatically
    Because auth is now required, self.request.user is always a real user."""

    def get_queryset(self):
        return super().get_queryset().filter(user=self.request.user)

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)


class SubscriptionViewSet(OwnedByUserMixin, viewsets.ReadOnlyModelViewSet):
    # Read-only to clients: subscriptions are created only by the connectors /
    # signed webhooks, never by a direct client write.
    queryset = Subscription.objects.all()
    serializer_class = SubscriptionSerializer


class TransactionViewSet(OwnedByUserMixin, viewsets.ReadOnlyModelViewSet):
    # Read-only to clients: transactions come only from the bank connector /
    # signed charge webhook — a client can't fabricate financial history.
    queryset = Transaction.objects.all()
    serializer_class = TransactionSerializer


class MailViewSet(OwnedByUserMixin, viewsets.ReadOnlyModelViewSet):
    """The user's mailbox. Read-only to clients (mail arrives via the inbound
    webhook, not by POST), plus actions to mark messages read."""
    queryset = Email.objects.all()
    serializer_class = EmailSerializer

    @action(detail=False, methods=["post"])
    def read_all(self, request):
        """POST /api/mail/read_all/ — mark every unread message read."""
        n = self.get_queryset().filter(is_read=False).update(is_read=True)
        return Response({"marked_read": n})

    @action(detail=True, methods=["post"])
    def read(self, request, pk=None):
        """POST /api/mail/<id>/read/ — mark one message read."""
        email = self.get_object()
        if not email.is_read:
            email.is_read = True
            email.save(update_fields=["is_read"])
        return Response(EmailSerializer(email).data)


class ConnectionViewSet(OwnedByUserMixin, viewsets.ReadOnlyModelViewSet):
    """The user's linked data sources (bank, email). Read-only, plus connect /
    disconnect actions that the sync pipeline respects."""
    queryset = Connection.objects.all()
    serializer_class = ConnectionSerializer

    @action(detail=True, methods=["post"])
    def disconnect(self, request, pk=None):
        """POST /api/connections/<id>/disconnect/ — stop syncing this source."""
        conn = self.get_object()
        conn.connected = False
        conn.save(update_fields=["connected"])
        return Response(ConnectionSerializer(conn).data)

    @action(detail=True, methods=["post"])
    def connect(self, request, pk=None):
        """POST /api/connections/<id>/connect/ — resume syncing this source."""
        conn = self.get_object()
        conn.connected = True
        conn.save(update_fields=["connected"])
        return Response(ConnectionSerializer(conn).data)


class NotificationViewSet(OwnedByUserMixin, viewsets.ReadOnlyModelViewSet):
    """The bell. Avenor's own notifications to the user. Read-only to clients
    (they're created by the pipeline), plus actions to mark them read."""
    queryset = Notification.objects.all()
    serializer_class = NotificationSerializer

    @action(detail=False, methods=["post"])
    def read_all(self, request):
        """POST /api/notifications/read_all/ — mark every one read."""
        n = self.get_queryset().filter(is_read=False).update(is_read=True)
        return Response({"marked_read": n})

    @action(detail=True, methods=["post"])
    def read(self, request, pk=None):
        """POST /api/notifications/<id>/read/ — mark one read."""
        note = self.get_object()
        if not note.is_read:
            note.is_read = True
            note.save(update_fields=["is_read"])
        return Response(NotificationSerializer(note).data)


class ClaimViewSet(OwnedByUserMixin, mixins.ListModelMixin,
                   mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    # Claims are NOT client-writable: no create/update/delete. They appear only
    # via detection + the Policy Verifier, and move only through the state-machine
    # actions below (verify/approve/reject/cancel). This stops a client from
    # POSTing a self-approved refund with a forged citation + amount.
    queryset = Claim.objects.all()
    serializer_class = ClaimSerializer

    # ---- Detection on demand ----

    @action(detail=False, methods=["post"])
    def detect(self, request):
        """POST /api/claims/detect/
        Kick a background scan of THIS user's charges for silent price hikes.
        Any new claim is auto-verified (detect -> policy check -> pending), so
        the user just polls the list to watch claims appear. 202 Accepted."""
        async_result = run_detection_task.delay(request.user.id)
        return Response(
            {"status": "queued", "message": "Scanning your charges for price hikes.",
             "task_id": async_result.id},
            status=http_status.HTTP_202_ACCEPTED,
        )

    # ---- The AI brain, as an HTTP endpoint ----

    @action(detail=True, methods=["post"])
    def verify(self, request, pk=None):
        """POST /api/claims/<id>/verify/
        QUEUE the Policy Verifier (RAG + Gemini) to run in the background.
        Returns immediately with 202 Accepted — it does NOT wait for the slow
        AI call. A Celery worker picks up the job and advances the claim to
        PENDING_APPROVAL (if eligible) or REJECTED. Poll GET /api/claims/<id>/
        to see the result once the worker finishes. An optional
        {"situation": "..."} in the body overrides the auto description."""
        claim = self.get_object()  # 404s / scopes to the user before we queue
        async_result = verify_claim_task.delay(
            claim.id, request.data.get("situation", "")
        )
        return Response(
            {
                "status": "queued",
                "message": "Verification is running in the background.",
                "task_id": async_result.id,
                "claim": ClaimSerializer(claim).data,
            },
            status=http_status.HTTP_202_ACCEPTED,
        )

    # ---- The Human-in-the-Loop gate, as HTTP endpoints ----

    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        """POST /api/claims/<id>/approve/
        The human says "go ahead" -> move PENDING_APPROVAL -> SUBMITTED.
        The model's state machine REFUSES this unless the claim is actually
        waiting for approval, so a claim can never be submitted out of turn.
        (Later: this is where we resume the paused LangGraph workflow and
        call the Mock Merchant API.)"""
        claim = self.get_object()
        try:
            claim.transition_to(Claim.Status.SUBMITTED)
        except ValidationError as exc:
            return Response(
                {"error": exc.messages[0]},
                status=http_status.HTTP_400_BAD_REQUEST,
            )
        # Approved! Hand the actual filing to the Executor in the background.
        submit_claim_task.delay(claim.id)
        return Response(ClaimSerializer(claim).data)

    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        """POST /api/claims/<id>/reject/
        The human (or a policy failure) says "no" -> move to REJECTED."""
        claim = self.get_object()
        try:
            claim.transition_to(Claim.Status.REJECTED)
        except ValidationError as exc:
            return Response(
                {"error": exc.messages[0]},
                status=http_status.HTTP_400_BAD_REQUEST,
            )
        return Response(ClaimSerializer(claim).data)

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        """POST /api/claims/<id>/cancel/
        The 'cancel instead of dispute' choice on a price hike: stop the
        subscription so the user isn't overpaying going forward. We close the
        dispute path on the hike claim, mark the subscription CANCELLED, record
        a resolved CANCELLATION claim, and tell the merchant (background)."""
        claim = self.get_object()
        if claim.claim_type != Claim.ClaimType.PRICE_HIKE:
            return Response({"error": "Only a price-hike claim can be cancelled this way."},
                            status=http_status.HTTP_400_BAD_REQUEST)
        if claim.status in (Claim.Status.SUBMITTED, Claim.Status.RESOLVED, Claim.Status.REJECTED):
            return Response({"error": f"This claim is already {claim.status.lower()}."},
                            status=http_status.HTTP_400_BAD_REQUEST)

        sub = Subscription.objects.filter(
            user=claim.user, merchant_name=claim.merchant_name,
        ).first()
        monthly = sub.current_amount if sub else claim.estimated_refund
        if sub:
            sub.status = Subscription.Status.CANCELLED
            sub.save(update_fields=["status"])

        # Close the dispute path on the hike claim (we chose to cancel instead).
        # REJECTED is reachable directly from DETECTED/POLICY_CHECKED/PENDING_APPROVAL.
        claim.transition_to(Claim.Status.REJECTED)

        # The positive record: a resolved CANCELLATION claim.
        ref = f"CXL-{uuid.uuid4().hex[:8].upper()}"
        rec = Claim.objects.create(
            user=claim.user, merchant_name=claim.merchant_name,
            claim_type=Claim.ClaimType.CANCELLATION,
            estimated_refund=monthly, merchant_reference=ref,
        )
        for step in (Claim.Status.POLICY_CHECKED, Claim.Status.PENDING_APPROVAL,
                     Claim.Status.SUBMITTED, Claim.Status.RESOLVED):
            rec.transition_to(step)

        from .notifications import notify
        notify(claim.user,
               f"Subscription cancelled at {claim.merchant_name}",
               f"You'll stop paying ${monthly}/mo. Confirmation {ref}.",
               kind="cancelled", claim=rec)

        # Tell the merchant in the background (best effort; sends the user a
        # cancellation confirmation email from their side).
        cancel_subscription_task.delay(claim.merchant_name, claim.user.id)
        return Response(ClaimSerializer(rec).data, status=http_status.HTTP_201_CREATED)


# =============================================================
# Account registration: create a user and hand back JWT tokens so the
# new account is signed in immediately. MACHINE-open (AllowAny) because a
# brand-new visitor has no token yet.
# =============================================================
@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([AuthRateThrottle])
def register(request):
    """POST /api/auth/register/  {username, password, email?}
    Creates the user (if the name is free) and returns {access, refresh}."""
    username = (request.data.get("username") or "").strip()
    password = request.data.get("password") or ""
    email = (request.data.get("email") or "").strip()

    if not username or not password:
        return Response({"error": "Username and password are required."},
                        status=http_status.HTTP_400_BAD_REQUEST)
    if len(password) < 8:
        return Response({"error": "Password must be at least 8 characters."},
                        status=http_status.HTTP_400_BAD_REQUEST)

    User = get_user_model()
    if User.objects.filter(username__iexact=username).exists():
        # Deliberately generic so this isn't a username-enumeration oracle.
        return Response({"error": "Could not create the account with those details."},
                        status=http_status.HTTP_400_BAD_REQUEST)

    user = User.objects.create_user(username=username, password=password, email=email)
    refresh = RefreshToken.for_user(user)
    return Response(
        {"access": str(refresh.access_token), "refresh": str(refresh)},
        status=http_status.HTTP_201_CREATED,
    )


@api_view(["POST"])
def logout_view(request):
    """POST /api/auth/logout/  {refresh}
    Blacklist the refresh token so it can't mint new access tokens. Best effort:
    an already-invalid token still returns success (idempotent sign-out)."""
    token = request.data.get("refresh")
    if token:
        try:
            RefreshToken(token).blacklist()
        except TokenError:
            pass
    return Response(status=http_status.HTTP_205_RESET_CONTENT)


# =============================================================
# Webhook ingestion (Feature 1): simulated billing feed.
# This is a MACHINE endpoint — external systems POST here, so it's
# AllowAny (no user JWT) but gated by an HMAC shared-secret signature
# (see _webhook_signature_ok). It demonstrates the two-database pattern:
#   raw payload -> MongoDB   |   clean fields -> PostgreSQL
# =============================================================
def _webhook_signature_ok(request) -> bool:
    """Verify the shared-secret HMAC on an incoming webhook.

    The sender signs the RAW request body with HMAC-SHA256 under WEBHOOK_SECRET
    and sends it as `X-Avenor-Signature: sha256=<hex>`. We recompute it and
    compare in constant time (hmac.compare_digest) so a forged or tampered
    payload is rejected. If no secret is configured the check is skipped (dev)."""
    secret = settings.WEBHOOK_SECRET
    if not secret:
        return True
    sent = request.headers.get("X-Avenor-Signature", "")
    expected = "sha256=" + hmac.new(secret.encode(), request.body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(sent, expected)


@api_view(["POST"])
@permission_classes([AllowAny])
def charge_webhook(request):
    """POST /api/webhooks/charge/
    Accepts a messy charge event, stores it raw in Mongo, then
    normalizes the useful bits into a Postgres Transaction.

    AllowAny (no user JWT) because an external billing system calls it — but it
    must carry a valid HMAC signature, so it isn't open to the world."""
    if not _webhook_signature_ok(request):
        return Response({"error": "Invalid or missing webhook signature."},
                        status=http_status.HTTP_401_UNAUTHORIZED)

    payload = request.data

    # --- 1) Store the RAW payload verbatim in MongoDB (nothing lost) ---
    db = get_db()
    inserted = db.raw_events.insert_one({
        "source": "billing_webhook",
        "raw_payload": payload,
        # A real datetime (not a string) so the TTL index can expire old rows.
        "received_at": timezone.now(),
    })
    mongo_id = str(inserted.inserted_id)

    # --- 2) Figure out WHOSE charge this is (demo: account_ref=username) ---
    # Require an exact match — no silent fallback to "the first user", which
    # would misattribute a mis-addressed event to an arbitrary account.
    User = get_user_model()
    user = User.objects.filter(username=payload.get("account_ref")).first()
    if user is None:
        return Response({"error": "unknown account_ref"},
                        status=http_status.HTTP_400_BAD_REQUEST)

    # --- 3) Pull the CLEAN fields out of the messy shape ---
    merchant = payload.get("merchant") or {}
    merchant_name = merchant.get("name") or payload.get("merchant_name") or "Unknown"
    raw_amount = payload.get("amount")
    amount = Decimal(str(raw_amount)) if raw_amount is not None else Decimal("0")
    charged_at = parse_datetime(payload.get("occurred_at") or "") or timezone.now()

    # --- 4) Upsert the Subscription (track latest price) + log the Transaction ---
    sub, _ = Subscription.objects.get_or_create(
        user=user, merchant_name=merchant_name,
        defaults={"current_amount": amount},
    )
    sub.current_amount = amount
    sub.save(update_fields=["current_amount"])

    txn = Transaction.objects.create(
        user=user, subscription=sub, amount=amount,
        charged_at=charged_at, mongo_event_id=mongo_id,  # the bridge to Mongo
    )

    # --- 5) Autonomy: scan this user's charges for a silent price hike right
    # now, in the background. If one is found a claim is opened and the Policy
    # Verifier runs on it automatically — no human action until the approval gate.
    run_detection_task.delay(user.id)

    return Response(
        {
            "stored_in_mongo": mongo_id,
            "created_transaction": TransactionSerializer(txn).data,
            "merchant": merchant_name,
            "subscription_current_amount": str(sub.current_amount),
            "detection": "queued",
        },
        status=http_status.HTTP_201_CREATED,
    )


# =============================================================
# Connectors: pull the user's financial activity from outside sources.
# =============================================================
@api_view(["POST"])
def bank_sync(request):
    """POST /api/connectors/bank/sync/
    Pull THIS user's bank statement, extract transactions, and run detection +
    auto-verify on anything new. Requires auth. 202 Accepted (runs async)."""
    async_result = bank_sync_task.delay(request.user.id)
    return Response(
        {"status": "queued", "message": "Syncing your bank statement.",
         "task_id": async_result.id},
        status=http_status.HTTP_202_ACCEPTED,
    )


# =============================================================
# Inbound mail: the bot companies (and Avenor) deliver email into the
# user's mailbox here. Signed with the same HMAC secret as charges.
# =============================================================
@api_view(["POST"])
@permission_classes([AllowAny])
def mail_inbound(request):
    """POST /api/webhooks/mail/
    Deliver one email to a user's mailbox. Body:
    {account_ref, sender, sender_name, subject, body, kind, merchant_name}."""
    if not _webhook_signature_ok(request):
        return Response({"error": "Invalid or missing signature."},
                        status=http_status.HTTP_401_UNAUTHORIZED)

    payload = request.data
    User = get_user_model()
    user = User.objects.filter(username=payload.get("account_ref")).first()
    if user is None:
        return Response({"error": "unknown account_ref"},
                        status=http_status.HTTP_400_BAD_REQUEST)

    email = Email.objects.create(
        user=user,
        sender=payload.get("sender") or "",
        sender_name=payload.get("sender_name") or payload.get("sender") or "Mail",
        subject=payload.get("subject") or "(no subject)",
        body=payload.get("body") or "",
        kind=payload.get("kind") or "message",
        merchant_name=payload.get("merchant_name") or "",
    )
    return Response({"id": email.id}, status=http_status.HTTP_201_CREATED)


# =============================================================
# Mock Merchant API (Feature 5): a STAND-IN for a real merchant's
# claim desk (Netflix support, IndiGo refunds, etc.). The Executor
# POSTs a filed claim here over HTTP and gets back a decision +
# reference number. This lets us demo the full loop safely, with
# no real company involved. It's a MACHINE endpoint -> AllowAny.
#
# Rule: if the claim carries a policy citation (i.e. it passed the
# Policy Verifier), the merchant "approves" it; otherwise it denies.
# =============================================================
@api_view(["POST"])
@permission_classes([AllowAny])
def mock_merchant_claim(request):
    """POST /api/mock-merchant/claims/
    Pretend to be the merchant receiving a filed claim."""
    payload = request.data
    citation = (payload.get("citation") or "").strip()
    merchant = payload.get("merchant_name") or "Unknown"

    if citation:
        reference = f"MCK-{uuid.uuid4().hex[:8].upper()}"
        return Response({
            "decision": "APPROVED",
            "reference": reference,
            "merchant": merchant,
            "refund_amount": payload.get("amount", "0"),
            "message": f"{merchant} approved the claim. Ref {reference}.",
        })

    return Response({
        "decision": "DENIED",
        "reference": "",
        "merchant": merchant,
        "message": f"{merchant} denied the claim: no supporting policy citation.",
    })
