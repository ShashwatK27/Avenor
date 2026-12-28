"""
Serializers = translators between model objects and JSON.

A ModelSerializer looks at the model and auto-builds the JSON fields.
`read_only_fields` are ones the API will SEND but never let a client SET
directly — e.g. a claim's `status` must only change through the
approve/reject endpoints, never by a client PATCHing it to "RESOLVED".
"""

from rest_framework import serializers

from .models import Claim, Connection, Email, Notification, Subscription, Transaction


class SubscriptionSerializer(serializers.ModelSerializer):
    class Meta:
        model = Subscription
        fields = [
            "id", "merchant_name", "current_amount",
            "billing_cycle", "status", "created_at",
        ]
        read_only_fields = ["created_at"]


class TransactionSerializer(serializers.ModelSerializer):
    class Meta:
        model = Transaction
        fields = [
            "id", "subscription", "amount", "charged_at",
            "mongo_event_id", "created_at",
        ]
        read_only_fields = ["created_at"]


class EmailSerializer(serializers.ModelSerializer):
    class Meta:
        model = Email
        fields = [
            "id", "sender", "sender_name", "subject", "body",
            "kind", "merchant_name", "is_read", "created_at",
        ]
        # The only thing a client may change is whether it's read.
        read_only_fields = [
            "sender", "sender_name", "subject", "body",
            "kind", "merchant_name", "created_at",
        ]


class ConnectionSerializer(serializers.ModelSerializer):
    class Meta:
        model = Connection
        fields = ["id", "provider", "label", "connected", "last_synced_at", "created_at"]
        read_only_fields = fields


class NotificationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Notification
        fields = ["id", "title", "body", "kind", "claim", "is_read", "created_at"]
        read_only_fields = ["title", "body", "kind", "claim", "created_at"]


class ClaimSerializer(serializers.ModelSerializer):
    class Meta:
        model = Claim
        fields = [
            "id", "merchant_name", "claim_type", "estimated_refund",
            "status", "policy_citation", "merchant_reference",
            "langgraph_thread_id", "created_at", "resolved_at",
        ]
        # Everything is read-only to clients: claims are produced by detection +
        # the Policy Verifier and only move through the state-machine endpoints.
        # In particular estimated_refund and policy_citation must never be
        # client-settable (the merchant trusts the citation).
        read_only_fields = fields
