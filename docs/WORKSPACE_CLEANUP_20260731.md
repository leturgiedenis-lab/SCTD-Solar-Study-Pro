# WORKSPACE CLEANUP 2026-07-31

## Objectif
Nettoyage non destructif du workspace, classification des changements restants, et plan de commits metier separes sans push.

## Regles appliquees
- Aucun refactoring.
- Aucune suppression automatique de donnees locales.
- Aucun push GitHub.
- Exclusion des artefacts techniques via `.gitignore`.

## Decision explicite - factures Wattuneed
- Decision par defaut: **rester locales et etre ignorees dans Git**.
- Action appliquee: ajout d'une regle `.gitignore` pour `database/wattuneed/orders/**/*.pdf`.
- Aucune facture locale supprimee.
- Option alternative (non appliquee): stockage en espace documentaire externe (GED/chiffre) avec references techniques en base.

## Classification des fichiers restants

### A. Code metier a conserver
- `backend/crm/data_governance_service_v1.py`
- `backend/crm/clients_service_v1.py`
- `backend/routes.py`
- `backend/schemas.py`
- `backend/extensions/dp_mairie_v1/service_v1.py`
- `backend/extensions/dp_mairie_v1/visual_renderer_v2.py`
- `backend/extensions/single_line_diagram_v2/__init__.py`
- `backend/extensions/single_line_diagram_v2/ai_v2.py`
- `backend/extensions/single_line_diagram_v2/cable_engine_v2.py`
- `backend/extensions/single_line_diagram_v2/consistency_v2.py`
- `backend/extensions/single_line_diagram_v2/context_v2.py`
- `backend/extensions/single_line_diagram_v2/electrical_core_v1.py`
- `backend/extensions/single_line_diagram_v2/engine_v2.py`
- `backend/extensions/single_line_diagram_v2/equipment_mapper_v2.py`
- `backend/extensions/single_line_diagram_v2/export_v2.py`
- `backend/extensions/single_line_diagram_v2/layout_engine_v2.py`
- `backend/extensions/single_line_diagram_v2/models_v2.py`
- `backend/extensions/single_line_diagram_v2/renderer_v2.py`
- `backend/extensions/single_line_diagram_v2/rules_v2.py`
- `backend/extensions/single_line_diagram_v2/service_v2.py`
- `backend/extensions/single_line_diagram_v2/symbol_engine_v2.py`
- `backend/extensions/single_line_diagram_v2/validator_v2.py`
- `backend/extensions/single_line_diagram_v2/version_v2.py`
- `backend/crm/workflow_v4_service.py`
- `migrations/versions/20260731_0003_crm_workflow_v4.py`
- `frontend/index.html`
- `frontend/js/app.js`
- `frontend/js/crm/CrmWorkspace.js`
- `frontend/css/crm-study-quote.css`
- `frontend/css/dp-mairie-v1.css`
- `frontend/css/single-line-diagram-v2.css`
- `frontend/human-validation-blockers-v1.html`
- `frontend/css/human-validation-blockers-v1.css`
- `frontend/js/diagrams/single-line-v2/**`
- `frontend/js/tools/**`
- `pdf-server/server/pdf/chromium/ChromiumPdfService.js`
- `scripts/human_validate_blockers_v1.py`
- `scripts/run_dp_mairie_final_human_visual_test.py`
- `tests/test_data_governance_v1.py`
- `tests/test_data_governance_routes_v1.py`
- `tests/test_dp_mairie_v1.py`
- `tests/test_crm_workflow_v4.py`

### B. Fichiers generes a ignorer
- `debug/**`
- `pdf-server/debug/**`
- `database/dp_mairie_v1/**`
- `database/backups/**`
- `sctd.db`
- `*.db`, `*.db-journal`, `*.sqlite`, `*.sqlite3`
- `__pycache__/`, `.pytest_cache/`, `*.pyc`
- `debug/chromium.png`, `debug/test-report.pdf`, `debug/pdf.pdf`, `debug/html.html`, `debug/viewmodel.json`, `debug/payload.json`

### C. Sauvegardes locales a ignorer
- `database/backups/purge_backup_20260731_153017.db`
- `database/backups/sctd_solar_study_before_crm_v1_20260730_230205.db`
- `database/dp_mairie_v1/**`
- `debug/data_purge/**`
- `debug/quote_persistence/**`
- `debug/dp_mairie_v1/final_human_visual_test/**`

### D. Fichiers temporaires supprimables apres sauvegarde
- `debug/log.txt`
- `debug/e2e/**`
- `debug/dp_mairie_v1/demo/**`
- `debug/dp_mairie_v1/dp_blockers_correction/**`
- `debug/dp_mairie_v2/**`
- `debug/digital_twin_real_validation_v1/digital_twin_real_validation_v1_*.json`
- `debug/digital_twin_real_validation_v1/digital_twin_real_validation_v1_*.md`
- `debug/digital_twin_real_validation_v1/validation_center_state_v1.json`

## Fichiers sensibles
- `database/wattuneed/orders/**/*.pdf` (factures fournisseurs)
- `database/wattuneed/orders/**` (donnees commerciales fournisseur)
- `sctd.db` (base locale)
- Tout fichier `.env*`

## Fichiers centraux modifies (analyse)

### 1) backend/app.py
- Fonctionnalite concernee:
  - Routage frontend direct vers `index.html` pour `/dp-mairie` et `/devis/enregistres`.
- Modifications reelles:
  - Ajout imports `Path`, `HTMLResponse`.
  - Ajout 2 routes frontend.
- Risque:
  - Faible. Risque principal: duplication de routes similaires dans `backend/routes.py`.
- Commit metier recommande:
  - **Integration complete du module DP Mairie**.

### 2) backend/routes.py
- Fonctionnalite concernee:
  - Gouvernance des donnees CRM (diagnostic, inventory, backup, dry-run, execute, delete/restore metier).
  - Alias frontend `/dp-mairie` et `/devis/enregistres`.
- Modifications reelles:
  - Imports service gouvernance + schemas associes.
  - Ajout endpoints `/api/crm/maintenance/*`.
  - Ajout endpoints business delete/restore quote, dp, project, client.
  - Ajout routes frontend directes.
- Risque:
  - Moyen. Surface API et permissions elargies, impact possible sur contrat API.
- Commit metier recommande:
  - **Gouvernance securisee des donnees clients** (et garder aliases frontend avec le commit DP si necessaire).

### 3) backend/schemas.py
- Fonctionnalite concernee:
  - Contrats API de gouvernance CRM.
- Modifications reelles:
  - Ajout des models request/response maintenance et business delete/restore.
- Risque:
  - Moyen. Validation stricte des payloads; mismatch possible si front non aligne.
- Commit metier recommande:
  - **Gouvernance securisee des donnees clients**.

### 4) frontend/index.html
- Fonctionnalite concernee:
  - Navigation shell pour DP Mairie et Devis enregistres.
- Modifications reelles:
  - CSS DP Mairie ajoute.
  - Boutons nav DP et Devis enregistres.
  - Sections pages `saved-quotes-page` et `dp-mairie-page`.
- Risque:
  - Faible a moyen (regression d'affichage/navigation).
- Commit metier recommande:
  - **Integration complete du module DP Mairie**.

### 5) frontend/js/app.js
- Fonctionnalite concernee:
  - Orchestration des workspaces, persistence devis/client/projet, actions devis, synchro refresh multi-ecrans.
- Modifications reelles:
  - Ajouts persistence CRM locale.
  - Ajouts boutons sauvegarde client/projet.
  - Ajouts actions devis (save/validate/duplicate/history/print).
  - Ajout evenement `quotes:data-changed` et refresh immediate des ecrans dependants.
- Risque:
  - Eleve. Fichier central a fort couplage (navigation, quote, CRM, DP).
- Commit metier recommande:
  - Preferer l'associer au commit **Integration complete du module DP Mairie** si c'est le socle de navigation/workspaces.

## Regroupement par fonctionnalite (restant)

### Gouvernance des donnees
- Backend:
  - `backend/crm/data_governance_service_v1.py`
  - `backend/crm/clients_service_v1.py`
  - `backend/routes.py`
  - `backend/schemas.py`
- Front:
  - `frontend/js/crm/CrmWorkspace.js`
  - `frontend/css/crm-study-quote.css`
- Tests:
  - `tests/test_data_governance_v1.py`
  - `tests/test_data_governance_routes_v1.py`

### DP Mairie
- Backend:
  - `backend/extensions/dp_mairie_v1/service_v1.py`
  - `backend/extensions/dp_mairie_v1/visual_renderer_v2.py`
  - `backend/app.py`
- Front:
  - `frontend/index.html`
  - `frontend/js/app.js`
  - `frontend/css/dp-mairie-v1.css`
- Tests:
  - `tests/test_dp_mairie_v1.py`

### Digital Twin / schema unifilaire
- Backend:
  - `backend/extensions/single_line_diagram_v2/**`
- Front:
  - `frontend/js/diagrams/single-line-v2/**`
  - `frontend/css/single-line-diagram-v2.css`
- PDF:
  - `pdf-server/server/pdf/chromium/ChromiumPdfService.js`

### CRM Workflow V4
- Backend:
  - `backend/crm/workflow_v4_service.py`
  - `migrations/versions/20260731_0003_crm_workflow_v4.py`
- Tests:
  - `tests/test_crm_workflow_v4.py`

### Validation humaine
- Front:
  - `frontend/human-validation-blockers-v1.html`
  - `frontend/css/human-validation-blockers-v1.css`
- Scripts:
  - `scripts/human_validate_blockers_v1.py`
  - `scripts/run_dp_mairie_final_human_visual_test.py`

### Styles / shell applicatif
- `frontend/index.html`
- `frontend/js/app.js`
- `frontend/css/crm-study-quote.css`
- `frontend/css/dp-mairie-v1.css`

## Strategie de commit recommandee
1. Gouvernance securisee des donnees clients
2. Integration complete du module DP Mairie
3. Digital Twin electrique et schema unifilaire V2
4. CRM Workflow V4

Condition avant commit: tests de la fonctionnalite au vert et verification explicite du diff stage.
