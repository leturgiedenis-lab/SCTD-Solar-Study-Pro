# SCTD ERP V1 - Audit et Gel Architecture

Généré automatiquement le 2026-07-31T06:09:32.096693+00:00.

## PHASE 1 - AUDIT

### Schéma des modules
```mermaid
flowchart LR
    Project_Orchestrator((Project Orchestrator))
    CRM[CRM]
    Etude[Etude]
    Calepinage[Calepinage]
    Production[Production]
    Devis[Devis]
    PDF[PDF]
    Workflow[Workflow]
    Planning[Planning]
    Facturation[Facturation]
    Paiements[Paiements]
    SAV[SAV]
    Assistant_IA[Assistant IA]
    Documents[Documents]
    Wattuneed[Wattuneed]
    CRM --> Project_Orchestrator
    Etude --> Project_Orchestrator
    Calepinage --> Project_Orchestrator
    Production --> Project_Orchestrator
    Devis --> Project_Orchestrator
    PDF --> Project_Orchestrator
    Workflow --> Project_Orchestrator
    Planning --> Project_Orchestrator
    Facturation --> Project_Orchestrator
    Paiements --> Project_Orchestrator
    SAV --> Project_Orchestrator
    Documents --> Project_Orchestrator
    Assistant_IA --> Project_Orchestrator
    Wattuneed --> Project_Orchestrator
```

### Dépendances détectées (imports Python internes)
```mermaid
flowchart LR
    CRM --> Core
    Core --> CRM
    Core --> Project_Orchestrator
    Core --> Workflow
    Project_Orchestrator --> Core
    Workflow --> Core
```

### Flux de données cible
```mermaid
flowchart TD
    ClientUpdated[CLIENT_UPDATED] --> QuoteUpdated[QUOTE_UPDATED]
    QuoteUpdated --> PdfUpdated[PDF_UPDATED]
    PdfUpdated --> CrmUpdated[CRM_UPDATED]
    CrmUpdated --> TimelineUpdated[TIMELINE_UPDATED]
    QuoteSigned[QUOTE_SIGNED] --> RuleEngine[Rules Engine]
    RuleEngine --> InstallerFolder[CREATE_INSTALLER_FOLDER]
    RuleEngine --> PlanningCreated[INSTALL_PLANNED]
    RuleEngine --> PaymentSchedule[PAYMENT_SCHEDULE_CREATED]
    RuleEngine --> SupplierOrder[SUPPLIER_ORDER_REQUESTED]
    RuleEngine --> DepositInvoice[INVOICE_CREATED]
```

### EventBus
- Nombre d'événements détectés: 29
- Source principale: backend/orchestrator/project_orchestrator_v1.py

### ProjectState
- Table: project_states_v1
- Clé de vérité: 1 ligne par projet (unique project_id)

### API
- Nombre de routes API détectées: 69
- Routes internes orchestrateur: 10

### Base de données
- Nombre de tables SQLAlchemy détectées: 40

### Dépendances circulaires
- Aucune dépendance circulaire Python détectée.

### Doublons
- Aucun doublon de route HTTP détecté.

### Code mort (indicateurs statiques)
- Aucun code mort certain détecté automatiquement (audit statique conservateur).
- Recommandation: confirmer via couverture de tests et traces runtime.

### Modules orphelins (fichiers backend sans import entrant)
- Aucun module orphelin détecté.

## PHASE 2 - LIMITES
- Voir document dédié: ERP_CORE_V1_MODULE_LIMITS.md

## PHASE 3 - EVENTBUS
- Voir document dédié: ERP_CORE_V1_EVENTBUS.md

## PHASE 4 - PROJECTSTATE
- Voir document dédié: ERP_CORE_V1_PROJECTSTATE.md

## PHASE 5 - TESTS D'INTÉGRATION
- Scénario automatisé: tests/test_erp_core_journey_v1.py

## PHASE 6 - GEL
- Tag à créer après validation CI: erp-core-v1
