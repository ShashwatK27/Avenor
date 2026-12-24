# =============================================================
# Dockerfile — the recipe to build the control-plane IMAGE.
# Each line roughly becomes a cached layer (Docker theory §4).
# =============================================================

# Start FROM an official base image: a minimal Debian Linux that
# already has Python 3.11 installed. "slim" = stripped down, smaller.
FROM python:3.11-slim

# Environment settings for Python inside the container:
#   PYTHONDONTWRITEBYTECODE=1 -> don't litter .pyc files
#   PYTHONUNBUFFERED=1        -> print logs immediately (don't buffer),
#                               so we see Django output live in `docker logs`
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

# Set the working directory INSIDE the container. All following
# commands run from /app, and our code will live here.
WORKDIR /app

# Copy ONLY requirements.txt first, then install.
# Why not copy everything at once? Layer caching: as long as
# requirements.txt doesn't change, Docker reuses the cached
# "pip install" layer on every rebuild — big speedup.
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Now copy the rest of the source code into the image.
COPY . .

# Document that this container serves on port 8000 (Django's dev port).
EXPOSE 8000

# Default command when the container starts: run Django's dev server,
# bound to 0.0.0.0 so it's reachable from OUTSIDE the container
# (127.0.0.1 would only be reachable from inside — a classic gotcha).
CMD ["python", "manage.py", "runserver", "0.0.0.0:8000"]
