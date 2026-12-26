"""
The Celery application.

Celery is our background-task system. This file creates the Celery "app"
(like Django's project object, but for background jobs) and tells it:
  - which settings to read (the ones in Django's settings.py, prefixed CELERY_)
  - where to find tasks (autodiscover: look in every app's tasks.py)

The actual "where is Redis" config lives in settings.py as CELERY_BROKER_URL.
"""

import os

from celery import Celery

# Tell Celery where Django's settings live, same as manage.py does.
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

# The Celery app. The name "config" is just a label for this project.
app = Celery("config")

# Read any setting named CELERY_* from Django settings (e.g. CELERY_BROKER_URL).
app.config_from_object("django.conf:settings", namespace="CELERY")

# Scan each installed app for a tasks.py and register the @shared_task functions.
app.autodiscover_tasks()
