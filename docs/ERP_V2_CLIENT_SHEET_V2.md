# Fiche Client Complete ERP V2

## Scope

First V2 module implemented as extension: **Client Sheet V2**.

It is built around the existing frozen `ProjectState` and does not duplicate source-of-truth data.

## Tabs

1. Informations client
2. Étude
3. Devis
4. Commande Wattuneed
5. Matériel
6. Dossier poseur
7. Planning
8. Photos
9. Facturation
10. Paiements
11. SAV
12. Documents
13. E-mails
14. Historique
15. Assistant IA

## Read/Write Contract

- Read: `GET /api/extensions/crm-v2/projects/{project_id}/client-sheet`
- Write: `PATCH /api/extensions/crm-v2/projects/{project_id}/client-sheet/{tab_key}`

Write operations are translated to orchestrator updates via `apply_project_state_patch_v1`.

## Event Usage

Client Sheet V2 maps tab writes to existing V1 events whenever possible:

- `crm` -> `client.updated`
- `quotation` -> `quotation.sent`
- `wattuneed` -> `wattuneed.synced`
- `material` -> `material.received`
- `planning` -> `planning.created`
- `billing` -> `billing.invoice.created`
- `payments` -> `payment.received`
- `sav` -> `sav.ticket.created`
- `assistantIa` -> `assistant.synced`

No V1 event is renamed or removed.
