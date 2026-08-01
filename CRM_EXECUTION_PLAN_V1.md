# CRM Execution Plan V1 (PDF V2 Frozen)

Date: 2026-07-30

## Product Rules

- PDF V2 engine is frozen and considered stable.
- No PDF V2 refactor is allowed without explicit user request.
- Only critical and reproducible PDF bugs may be fixed.
- Active development focus moves to CRM.

## Objectives and Current Status

1. Main clients table
- Status: Enabled as default CRM landing view.
- Frontend table available in CRM Clients module.
- Backend API available: /api/crm/clients/v1 and /api/crm/clients/v1/{client_id}.

2. Wattuneed orders integration
- Status: Base integration available.
- Existing flows: connect, status, sync preview, import, orders list.
- Next: harden user flows and add operational acceptance checks.

3. Excel Online connection
- Status: OAuth + source sync base available.
- Existing flows: connect, callback, files, workbook metadata, source config, source sync, dual-source sync.
- Next: finalize source templates and conflict resolution policy.

4. Automatic installer dossier generation
- Status: Not implemented (placeholder module only).
- Next: define dossier schema, trigger conditions, and document package output.

5. Electronic signature preparation
- Status: Not implemented.
- Next: provider selection, legal metadata model, quote-to-sign pipeline, signed artifact storage.

6. Payments follow-up preparation
- Status: Partial base (billing overview + payment document classification).
- Next: payment lifecycle states, due dates, reminders, and reconciliation hooks.

## Delivery Order (CRM)

1. Stabilize main clients table and navigation.
2. Complete Wattuneed operational import flow.
3. Complete Excel Online operational sync flow.
4. Implement installer dossier auto-generation.
5. Implement e-signature preparation pipeline.
6. Implement payment follow-up workflow.

## Guardrail

If a PDF V2 issue appears:
- Reproduce bug.
- Classify severity as critical or not.
- Fix only minimal critical path when severity is critical.
- Do not refactor PDF structure.
