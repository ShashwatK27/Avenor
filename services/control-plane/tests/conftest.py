"""Shared pytest fixtures for the control-plane test suite."""

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken


@pytest.fixture
def user(db):
    """A plain signed-up user to own claims/subscriptions."""
    return get_user_model().objects.create_user(username="tester", password="pw-12345678")


@pytest.fixture
def api():
    """An unauthenticated API client."""
    return APIClient()


@pytest.fixture
def auth(api, user):
    """An API client carrying `user`'s JWT access token."""
    access = RefreshToken.for_user(user).access_token
    api.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")
    return api
