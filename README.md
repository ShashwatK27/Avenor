<p align="center">
  <img src="docs/assets/avenor-logo.png" alt="Avenor" width="420">
</p>

<h3 align="center">Your autonomous guardian against silent price hikes, forgotten trials, and unclaimed refunds.</h3>

<p align="center">
  <img alt="status" src="https://img.shields.io/badge/status-in%20development-yellow">
  <img alt="backend" src="https://img.shields.io/badge/backend-Django%20%2B%20DRF-092E20">
  <img alt="db" src="https://img.shields.io/badge/data-PostgreSQL%20%7C%20MongoDB%20%7C%20Redis-blue">
  <img alt="python" src="https://img.shields.io/badge/python-3.11-3776AB">
</p>

---

## What is Avenor?

**Avenor** is a consumer-facing, multi-agent AI platform that watches your subscriptions and
payments, detects anomalies (silent price hikes, duplicate charges, refundable events), checks
eligibility against real merchant/airline policies, and files cancellations or refund claims
on your behalf — always behind a **human-in-the-loop (HITL) approval gate**.

Nothing external ever happens without your explicit approval. That guarantee is enforced in the
data model itself as a strict **state machine**, not just by convention.

> **Note:** External billing feeds and merchant APIs are **simulated** so the full agent
> architecture, RAG, and safety layer can be built and demoed end-to-end without touching
> anyone's real accounts.

---

## Architecture

A single, clean backend language (**Python**) with a JavaScript frontend — each sector uses
exactly one technology.

```
        React / Next.js (TypeScript)         ← dashboard, live feed, 1-click approvals
                    │  REST + WebSockets
        ┌───────────┴────────────┐
        │   Django + DRF (Python) │           ← auth (JWT), claim state machine,
        │  control plane          │             webhook ingestion, HITL endpoints
        └───────────┬────────────┘
      ┌─────────────┼───────────────┬───────────────┐
      ▼             ▼               ▼               ▼
 PostgreSQL     MongoDB          Redis        LangGraph + Celery
 + pgvector   (raw events,    (broker,         (multi-agent workflow:
 (ledger,      policies,       rate-limit,      Extractor → Policy RAG
  claims,      agent traces)   WS layer)        → Executor, HITL pause/resume)
  embeddings)
```

## Tech stack

| Layer | Technology |
|---|---|
| Control plane / API / auth | Django, Django REST Framework, SimpleJWT |
| Relational data + vectors | PostgreSQL + `pgvector` |
| Document store | MongoDB (`pymongo`) |
| Cache / broker / rate-limit | Redis |
| Multi-agent orchestration | LangGraph + Celery *(planned)* |
| Frontend | React / Next.js (TypeScript) *(planned)* |
| Local orchestration | Docker Compose |

---

## Features

- ✅ Containerized infrastructure (Postgres + pgvector, MongoDB, Redis) via Docker Compose
- ✅ Django + DRF control plane with JWT auth and per-user data isolation
- ✅ Claim **state machine** (`DETECTED → POLICY_CHECKED → PENDING_APPROVAL → SUBMITTED → RESOLVED / REJECTED`) with a guarded human-approval gate
- ✅ Webhook ingestion: raw payload → MongoDB, normalized → PostgreSQL
- ✅ SQL price-hike detection using window functions (`LAG`) that auto-opens claims
- ⬜ Policy RAG with pgvector embeddings *(in progress)*
- ⬜ LLM gateway with Redis rate-limiting + provider fallback *(planned)*
- ⬜ Multi-agent LangGraph workflow with HITL pause/resume *(planned)*
- ⬜ React dashboard with live WebSocket agent feed *(planned)*

---

## Getting started

Requirements: Docker Desktop.

```bash
# 1. Clone and enter the repo
git clone https://github.com/ShashwatK27/Avenor.git
cd Avenor

# 2. Create your local env file from the template
cp .env.example .env

# 3. Start everything (Postgres+pgvector, MongoDB, Redis, Django)
docker compose up -d --build

# 4. Apply database migrations
docker compose exec control-plane python manage.py migrate

# 5. (optional) create an admin user for the Django admin panel
docker compose exec control-plane python manage.py createsuperuser
```

- API base: `http://localhost:8000/api/`
- Admin panel: `http://localhost:8000/admin/`
- Log in for a token: `POST /api/auth/login/` with `{ "username", "password" }`

---

## Project layout

```
.
├── docker-compose.yml          # Postgres+pgvector, MongoDB, Redis, Django
├── services/
│   └── control-plane/          # Django + DRF backend
│       ├── config/             # project settings & URLs
│       └── claims/             # models, serializers, views, detection
├── docs/                       # docs & assets (logo)
└── postman/                    # API test collection (planned)
```
