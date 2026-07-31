# SCTD ERP V1 - ProjectState

Généré automatiquement le 2026-07-31T06:09:32.096693+00:00.

## Structure
```json
{
  "crm": {},
  "study": {},
  "layout": {},
  "production": {},
  "quotation": {},
  "pdfV2": {},
  "wattuneed": {},
  "material": {},
  "planning": {},
  "installation": {},
  "billing": {},
  "payments": {},
  "sav": {},
  "documents": {},
  "assistantIa": {},
  "metadata": {
    "projectStatus": "BROUILLON",
    "lastEvent": "project.created"
  }
}
```

## Cycle de vie
1. Création: ensure_project_state_v1 lors du premier accès projet.
2. Synchronisation fondation: sync_project_foundation_state_v1 après création et mutations adresse/GPS.
3. Mutation métier: apply_project_state_patch_v1 (event_type + changes + payload).
4. Règles: _evaluate_rules_after_event déclenche tâches/notifications/événements dérivés.
5. Lecture: get_project_state_v1, get_project_timeline_v1, get_project_tasks_v1, get_project_notifications_v1.

## Sérialisation
- Format persistant: JSON texte (snapshot_json).
- Encodage: UTF-8.
- Versionnement: champ version incrémenté à chaque mutation.

## Restauration
- La restauration consiste à relire snapshot_json depuis project_states_v1.
- Les événements project_events_v1 permettent de rejouer l'historique.

## Sauvegarde
- Sauvegarde logique: dump SQL + tables project_states_v1/project_events_v1/project_rule_executions_v1/project_tasks_v1/project_notifications_v1.
- Politique recommandée: snapshot avant migration + export régulier.