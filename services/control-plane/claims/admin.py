"""Register our models with Django's built-in admin site.
This gives us a ready-made web UI at /admin to browse and edit rows —
no frontend code needed. `list_display` picks which columns to show."""

from django.contrib import admin

from .models import Claim, Subscription, Transaction


@admin.register(Subscription)
class SubscriptionAdmin(admin.ModelAdmin):
    list_display = ("merchant_name", "user", "current_amount", "billing_cycle", "status")
    list_filter = ("status", "billing_cycle")
    search_fields = ("merchant_name",)


@admin.register(Transaction)
class TransactionAdmin(admin.ModelAdmin):
    list_display = ("amount", "subscription", "user", "charged_at")
    list_filter = ("charged_at",)


@admin.register(Claim)
class ClaimAdmin(admin.ModelAdmin):
    list_display = ("merchant_name", "claim_type", "status", "estimated_refund", "user", "created_at")
    list_filter = ("status", "claim_type")
    search_fields = ("merchant_name",)
