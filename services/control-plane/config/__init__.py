"""
Make the Celery app load whenever Django starts, so the @shared_task
decorators are registered and `celery -A config` can find everything.
"""

from .celery import app as celery_app

__all__ = ("celery_app",)
