"""
A DRF router auto-generates all the URLs for each ViewSet.
Registering "claims" gives us /claims/, /claims/<id>/, and (because of
our @action methods) /claims/<id>/approve/ and /claims/<id>/reject/ too.
"""

from django.urls import path
from rest_framework.routers import DefaultRouter

from .views import (
    ClaimViewSet,
    SubscriptionViewSet,
    TransactionViewSet,
    charge_webhook,
    mock_merchant_claim,
)

router = DefaultRouter()
router.register(r"claims", ClaimViewSet, basename="claim")
router.register(r"subscriptions", SubscriptionViewSet, basename="subscription")
router.register(r"transactions", TransactionViewSet, basename="transaction")

urlpatterns = router.urls + [
    path("webhooks/charge/", charge_webhook, name="charge-webhook"),
    path("mock-merchant/claims/", mock_merchant_claim, name="mock-merchant-claim"),
]
