from pathlib import Path


FRONTEND = Path(__file__).parents[1] / "frontend"


def _js() -> str:
    return (FRONTEND / "js" / "crm" / "DigitalTwinValidationCenterV1.js").read_text(encoding="utf-8")


def test_ui_contract_renders_kpi_filters_table_form_history_exports() -> None:
    javascript = _js()

    # KPI cards
    assert "dtvc-kpi-grid" in javascript
    assert "Dossiers testes" in javascript
    assert "Ecarts conformes" in javascript
    assert "Avertissements" in javascript
    assert "Bloquants" in javascript
    assert "Donnees manquantes" in javascript
    assert "Restants a valider" in javascript
    assert "Conformite" in javascript
    assert "Total ecarts" in javascript

    # Filters
    assert "Filtres" in javascript
    assert 'createOption(severity, "", "Niveau: tous", state.query.severity)' in javascript
    assert 'createOption(dossier, "", "Dossier: tous", state.query.dossier)' in javascript
    assert 'createOption(composant, "", "Composant: tous", state.query.composant)' in javascript
    assert 'createOption(gapType, "", "Type ecart: tous", state.query.gapType)' in javascript
    assert 'createOption(status, "", "Statut: tous", state.query.validationStatus)' in javascript

    # Rows table and decision form
    assert "Ecarts detectes" in javascript
    assert "<th>Dossier</th><th>Client</th><th>Categorie</th><th>Champ</th><th>Niveau</th><th>Type</th><th>Cause</th><th>Statut</th><th>Sources</th><th>Action</th>" in javascript
    assert "Justification obligatoire" in javascript
    assert "sourceRetained" in javascript
    assert "Ancienne valeur" in javascript
    assert "Nouvelle valeur" in javascript
    assert "validationStatus" in javascript
    assert "Confirmer propagation controlee" in javascript
    assert "Enregistrer decision" in javascript

    # Batch actions
    assert "Validation par lot (ecarts de synchronisation identiques uniquement)" in javascript
    assert "Appliquer au lot" in javascript

    # History
    assert "Historique des validations" in javascript
    assert "<th>Date</th><th>Utilisateur</th><th>Ligne</th><th>Action</th><th>Source</th><th>Statut</th><th>Justification</th><th>Document</th>" in javascript

    # Exports
    assert '"json", "html", "pdf"' in javascript
    assert "Exporter ${format.toUpperCase()}" in javascript


def test_filters_are_wired_to_expected_callbacks() -> None:
    javascript = _js()

    assert 'severity.addEventListener("change", () => actions.setQueryField("severity", severity.value))' in javascript
    assert 'dossier.addEventListener("change", () => actions.setQueryField("dossier", dossier.value))' in javascript
    assert 'composant.addEventListener("change", () => actions.setQueryField("composant", composant.value))' in javascript
    assert 'gapType.addEventListener("change", () => actions.setQueryField("gapType", gapType.value))' in javascript
    assert 'status.addEventListener("change", () => actions.setQueryField("validationStatus", status.value))' in javascript


def test_decision_actions_and_protection_messages_are_present() -> None:
    javascript = _js()

    # Per-row action plumbing
    assert 'check.addEventListener("change", () => actions.toggleSelect(row.rowId, check.checked))' in javascript
    assert 'open.addEventListener("click", () => actions.toggleExpanded(row.rowId))' in javascript
    assert 'save.addEventListener("click", () => actions.submitRow(row.rowId))' in javascript
    assert 'btn.addEventListener("click", () => actions.quickAction(row, item))' in javascript

    # Batch submission and export plumbing
    assert 'submit.addEventListener("click", () => actions.submitBatch())' in javascript
    assert 'btn.addEventListener("click", () => actions.exportReport(format))' in javascript

    # Immutable-protection message surfaced in UI
    assert "Protection active: devis signes et commandes Wattuneed non modifiables automatiquement." in javascript


def test_target_module_export_signature_is_stable() -> None:
    javascript = _js()

    assert "export function renderDigitalTwinValidationCenterV1(container, state, actions)" in javascript
    assert "container.innerHTML = \"\";" in javascript
    assert "Validation technique Digital Twin" in javascript
    assert "Aucune correction technique automatique. Validation humaine obligatoire avec journal d'audit." in javascript
