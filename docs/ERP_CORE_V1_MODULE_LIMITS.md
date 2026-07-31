# SCTD ERP V1 - Limites des Modules

Généré automatiquement le 2026-07-31T06:09:32.096693+00:00.

Règle globale: aucun module ne lit/écrit directement les données d'un autre module.
Tous les échanges passent par Project Orchestrator via /api/internal/projects/{project_id}/state.

## Responsabilités officielles
- CRM: relation client, qualification, dossier commercial.
- Étude: données techniques du besoin et contexte site.
- Calepinage: géométrie toiture/panneaux et placement.
- Production: calculs énergétiques et hypothèses.
- Devis: chiffrage, versions, statut de signature.
- PDF: rendu documentaire V2 sans logique métier transverse.
- Workflow: orchestration d'étapes métier basée événements.
- Planning: interventions et ressources pose.
- Facturation: factures, TVA, exports.
- Paiements: échéancier, encaissements, relances.
- SAV: tickets post-installation et résolutions.
- Assistant IA: suggestions, alertes et priorisation.
- Project Orchestrator: source de vérité, EventBus, règles, timeline, tâches, notifications.

## Contrat d'échange
- Entrée unique: PATCH /api/internal/projects/{project_id}/state
- Sorties de lecture: state, timeline, tasks, notifications, dashboards
- Evénements obligatoires: documentés dans ERP_CORE_V1_EVENTBUS.md