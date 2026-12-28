"""
A DRF router auto-generates all the URLs for each ViewSet.
Registering "claims" gives us /claims/, /claims/<id>/, and (because of
our @action methods) /claims/<id>/approve/ and /claims/<id>/reject/ too.
"""

from django.urls import path
from rest_framework.routers import DefaultRouter

from .views import (
    ClaimViewSet,
    ConnectionViewSet,
    MailViewSet,
    NotificationViewSet,
    SubscriptionViewSet,
    TransactionViewSet,
    bank_sync,
    charge_webhook,
    mail_inbound,
    mock_merchant_claim,
)

router = DefaultRouter()
router.register(r"claims", ClaimViewSet, basename="claim")
router.register(r"subscriptions", SubscriptionViewSet, basename="subscription")
router.register(r"transactions", TransactionViewSet, basename="transaction")
router.register(r"mail", MailViewSet, basename="mail")
router.register(r"notifications", NotificationViewSet, basename="notification")
router.register(r"connections", ConnectionViewSet, basename="connection")

# Explicit paths FIRST so e.g. /webhooks/mail/ isn't captured by a router route.
urlpatterns = [
    path("webhooks/charge/", charge_webhook, name="charge-webhook"),
    path("webhooks/mail/", mail_inbound, name="mail-inbound"),
    path("connectors/bank/sync/", bank_sync, name="bank-sync"),
    path("mock-merchant/claims/", mock_merchant_claim, name="mock-merchant-claim"),
] + router.urls
