# SCTD ERP V2 - Extension Architecture

## Core Rule

The frozen core (`erp-core-v1`) remains immutable:

- no direct modification to orchestrator V1 contracts
- no EventBus V1 breaking changes
- no ProjectState V1 structural break

All V2 behavior is implemented under `backend/extensions/`.

## Extension Layout

- `backend/extensions/crm_v2/`
- `backend/extensions/wattuneed_v2/`
- `backend/extensions/planning_v2/`
- `backend/extensions/billing_v2/`
- `backend/extensions/payments_v2/`
- `backend/extensions/sav_v2/`
- `backend/extensions/notifications_v2/`
- `backend/extensions/ai_v2/`

## Isolation Policy

- No cross-extension direct data access.
- All read/write operations must pass through:
  - Project Orchestrator services
  - EventBus contracts
  - Internal API routes
  - explicit adaptation services

## Initial V2 Endpoints

- `GET /api/extensions/crm-v2/projects/{project_id}/client-sheet`
- `PATCH /api/extensions/crm-v2/projects/{project_id}/client-sheet/{tab_key}`

These endpoints read/write only through frozen core orchestration services.
