from __future__ import annotations

from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
FRONTEND_FILE = ROOT / "frontend" / "js" / "dp-mairie" / "DpMairieWorkspace.js"


def test_dp_missing_data_frontend_router_and_modal_exist() -> None:
    content = FRONTEND_FILE.read_text(encoding="utf-8")

    required_tokens = [
        "openDpMissingDataEditor",
        "saveDpMissingDataEditor",
        "renderMissingDataEditorModal",
        "persistMissingDataViaApi",
        "missing-data/photo",
        "Corriger",
        "Enregistrer",
    ]

    for token in required_tokens:
        assert token in content, f"Token not found in frontend file: {token}"


def test_dp_missing_data_dependencies_table_present() -> None:
    content = FRONTEND_FILE.read_text(encoding="utf-8")
    assert "DP_MISSING_DEPENDENCIES" in content
    assert "photoInsertion" in content
    assert "panelDatasheet" in content


def test_dp_frontend_assistant_first_human_intervention_only() -> None:
    content = FRONTEND_FILE.read_text(encoding="utf-8")

    assert "DP_RESOLVER_HUMAN_STATUSES" in content
    assert "requiresHumanCorrection" in content
    assert "Interventions humaines necessaires" in content
    assert "Recherche automatique des informations manquantes" in content


def test_dp_frontend_reduced_click_actions_labels() -> None:
    content = FRONTEND_FILE.read_text(encoding="utf-8")

    assert "Lancer l'assistant DP" in content
    assert "Etape prete: passage automatique a la previsualisation." in content
    assert "Apercu coherent: passage automatique a la finalisation." in content

    assert "Actualiser les donnees" not in content
    assert "Enregistrer le brouillon" not in content


def test_dp_frontend_auto_visual_validation_assistant_mode() -> None:
    content = FRONTEND_FILE.read_text(encoding="utf-8")

    assert "applyAutoVisualValidationFromGeneratedPieces" in content
    assert "shouldAutoValidateVisualPiece" in content
    assert "CONFORME_AUTO" in content
    assert "Validation automatique: aperçu généré sans alerte technique bloquante." in content


def test_dp_frontend_finalization_is_assistant_driven() -> None:
    content = FRONTEND_FILE.read_text(encoding="utf-8")

    assert "Finalisation: generation automatique de la DP en cours..." in content
    assert "Finalisation: dossier genere automatiquement." in content
    assert "Valider le dossier" not in content


def test_dp_frontend_visual_review_keeps_only_useful_manual_actions() -> None:
    content = FRONTEND_FILE.read_text(encoding="utf-8")

    assert "Mode automatique" in content
    assert "Revenir en mode automatique" in content
    assert "Signaler une non conformite" in content
    assert "Signaler non conformite" in content


def test_dp_frontend_proactive_preparation_is_enabled() -> None:
    content = FRONTEND_FILE.read_text(encoding="utf-8")

    assert "scheduleProactivePreparation" in content
    assert "silentAssist: true" in content
    assert "proactivePreparationKeys" in content
    assert "/prepare?actor=dp-mairie-ui" in content
    assert "Preparation en cours..." in content
    assert "Dossier DP pret" in content
    assert "Afficher aussi les brouillons" not in content


def test_dp_frontend_checklist_actions_are_assistant_first() -> None:
    content = FRONTEND_FILE.read_text(encoding="utf-8")
    block = content.split("function renderChecklistPanel(container)", 1)[1].split("const matrix = document.createElement(\"pre\");", 1)[0]

    assert "Preparer automatiquement le dossier" in block
    assert "Corriger l'element bloquant" in block
    assert "Actualiser automatiquement" in block
    assert "Créer automatiquement la DP" not in block
    assert "Rechercher la parcelle" not in block
    assert "Valider la parcelle" not in block
