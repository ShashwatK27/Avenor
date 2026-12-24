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

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from rest_framework import status as http_status
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from .models import Claim, Subscription, Transaction
from .serializers import (
    ClaimSerializer,
    SubscriptionSerializer,
    TransactionSerializer,
)


class AttachUserMixin:
    """On create, set the row's owner.
    TODO(next step/JWT): once auth is on, use ONLY self.request.user and
    drop the fallback. The fallback (first user) is a dev convenience so
    we can test with curl before login exists."""

    def perform_create(self, serializer):
        user = self.request.user
        if not user.is_authenticated:
            user = get_user_model().objects.first()  # dev-only fallback
        serializer.save(user=user)


class SubscriptionViewSet(AttachUserMixin, viewsets.ModelViewSet):
    queryset = Subscription.objects.all()
    serializer_class = SubscriptionSerializer


class TransactionViewSet(AttachUserMixin, viewsets.ModelViewSet):
    queryset = Transaction.objects.all()
    serializer_class = TransactionSerializer


class ClaimViewSet(AttachUserMixin, viewsets.ModelViewSet):
    queryset = Claim.objects.all()
    serializer_class = ClaimSerializer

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
