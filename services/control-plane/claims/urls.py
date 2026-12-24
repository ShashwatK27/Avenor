"""
A DRF router auto-generates all the URLs for each ViewSet.
Registering "claims" gives us /claims/, /claims/<id>/, and (because of
our @action methods) /claims/<id>/approve/ and /claims/<id>/reject/ too.
"""

from rest_framework.routers import DefaultRouter

from .views import ClaimViewSet, SubscriptionViewSet, TransactionViewSet

router = DefaultRouter()
router.register(r"claims", ClaimViewSet, basename="claim")
router.register(r"subscriptions", SubscriptionViewSet, basename="subscription")
router.register(r"transactions", TransactionViewSet, basename="transaction")

urlpatterns = router.urls
