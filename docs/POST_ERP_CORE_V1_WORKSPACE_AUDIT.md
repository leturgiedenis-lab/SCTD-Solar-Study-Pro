# Post ERP Core V1 Workspace Audit

Date: 2026-07-31
Reference tag: erp-core-v1
Scope: modifications not included in erp-core-v1 (working tree snapshot)

## Backup Safety

A full workspace backup snapshot was created before V2 operations:

- `backup_after_erp_core_v1_freeze_20260731_081249/`

No secrets from `.env` are reproduced in this report.

## Files Outside erp-core-v1

| Path | Git State | Classification | Recommendation |
|---|---|---|---|
| backend/crm/clients_service_v1.py | Modified | a committer separement | Keep for dedicated CRM V4/V2 hardening commit after review. |
| pdf-server/server/pdf/chromium/ChromiumPdfService.js | Modified | a restaurer | Restore to `erp-core-v1` unless a validated hotfix is explicitly required. |
| CRM_EXECUTION_PLAN_V1.md | Untracked | a ignorer | Planning artifact, keep untracked or move to docs/roadmap in separate docs commit. |
| backend/crm/workflow_v4_service.py | Untracked | a committer separement | Keep as separate workflow feature commit after code review and tests. |
| database/backups/sctd_solar_study_before_crm_v1_20260730_230205.db | Untracked | a conserver | Keep as recovery backup; do not commit in Git. |
| debug/ | Untracked | a supprimer (apres verification) | Remove after confirming no needed diagnostics remain; keep in backup only. |
| migrations/versions/20260731_0003_crm_workflow_v4.py | Untracked | a committer separement | Keep as separate migration stream if corresponding service/tests are committed together. |
| pdf-server/debug/ | Untracked | a supprimer (apres verification) | Remove after validating no active incident investigation depends on it. |
| tests/test_crm_workflow_v4.py | Untracked | a committer separement | Keep with workflow_v4 service + migration in dedicated commit. |

## Global Decision Matrix

- A conserver: database backup artifacts outside Git history.
- A committer separement: CRM workflow V4 related service/migration/tests and optional clients service patch.
- A ignorer: transient planning markdown not required for runtime.
- A supprimer: debug folders after manual verification only.
- A restaurer: PDF Chromium service modification to respect frozen ERP core and PDF V2 stability policy.

## Non-Destructive Policy Applied

- No file was auto-deleted.
- No file was auto-restored.
- Recommendations above are intentionally staged for manual validation.
