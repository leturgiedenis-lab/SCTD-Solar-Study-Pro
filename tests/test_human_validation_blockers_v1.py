from __future__ import annotations

import importlib.util
from pathlib import Path


ROOT = Path(__file__).parents[1]
SCRIPT_PATH = ROOT / "scripts" / "human_validate_blockers_v1.py"
REPORT_PATH = ROOT / "debug" / "digital_twin_real_validation_v1" / "validation_closure_report_v1.json"


def _load_module():
    spec = importlib.util.spec_from_file_location("human_validate_blockers_v1", SCRIPT_PATH)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_loads_exactly_12_technical_blockers() -> None:
    mod = _load_module()
    blockers = mod.load_technical_blockers(REPORT_PATH)
    assert len(blockers) == 12
    assert all(str(item.get("priority")) == "A" for item in blockers)
    assert all(str(item.get("gapType")) == "technique" for item in blockers)


def test_guided_validation_success_creates_graph_version_and_controlled_propagation() -> None:
    mod = _load_module()
    blocker = mod.load_technical_blockers(REPORT_PATH)[0]
    card = mod.build_blocker_card(blocker)

    form = {
        "sourceRetenue": "ElectricalGraph",
        "valeurValidee": blocker["sources"]["electricalGraph"],
        "justification": "Validation humaine avec preuve documentaire.",
        "documentReference": "FT-001",
        "validateur": "QA-Tech",
        "date": "2026-07-31T12:00:00Z",
        "statutFinal": "Correction technique approuvee",
        "confirmationExplicite": True,
    }

    result = mod.apply_human_validation(card, form, version_index={})
    assert result["graphVersion"] is not None
    assert result["propagation"]["enabled"] is True
    assert result["propagation"]["mode"] == "controlled"
    assert result["propagation"]["steps"] == mod.POST_VALIDATION_STEPS


def test_refuses_without_justification() -> None:
    mod = _load_module()
    blocker = mod.load_technical_blockers(REPORT_PATH)[0]
    card = mod.build_blocker_card(blocker)

    form = {
        "sourceRetenue": "ElectricalGraph",
        "valeurValidee": 1,
        "justification": "",
        "documentReference": "FT-001",
        "validateur": "QA-Tech",
        "date": "2026-07-31T12:00:00Z",
        "statutFinal": "Valide conforme",
        "confirmationExplicite": True,
    }

    try:
        mod.apply_human_validation(card, form, version_index={})
        assert False, "Expected ValueError"
    except ValueError as error:
        assert "Justification obligatoire" in str(error)


def test_refuses_without_validator() -> None:
    mod = _load_module()
    blocker = mod.load_technical_blockers(REPORT_PATH)[0]
    card = mod.build_blocker_card(blocker)

    form = {
        "sourceRetenue": "ElectricalGraph",
        "valeurValidee": 1,
        "justification": "ok",
        "documentReference": "FT-001",
        "validateur": "",
        "date": "2026-07-31T12:00:00Z",
        "statutFinal": "Valide conforme",
        "confirmationExplicite": True,
    }

    try:
        mod.apply_human_validation(card, form, version_index={})
        assert False, "Expected ValueError"
    except ValueError as error:
        assert "Validateur obligatoire" in str(error)


def test_refuses_without_document_for_critical_value() -> None:
    mod = _load_module()
    blockers = mod.load_technical_blockers(REPORT_PATH)
    critical = next(item for item in blockers if item.get("champ") in mod.CRITICAL_FIELDS)
    card = mod.build_blocker_card(critical)

    form = {
        "sourceRetenue": "ElectricalGraph",
        "valeurValidee": critical["sources"]["electricalGraph"],
        "justification": "ok",
        "documentReference": "",
        "validateur": "QA-Tech",
        "date": "2026-07-31T12:00:00Z",
        "statutFinal": "Valide conforme",
        "confirmationExplicite": True,
    }

    try:
        mod.apply_human_validation(card, form, version_index={})
        assert False, "Expected ValueError"
    except ValueError as error:
        assert "Document de reference obligatoire" in str(error)


def test_protects_signed_quote_and_supplier_order() -> None:
    mod = _load_module()
    blocker = mod.load_technical_blockers(REPORT_PATH)[0]
    card = mod.build_blocker_card(blocker)

    form = {
        "sourceRetenue": "ElectricalGraph",
        "valeurValidee": blocker["sources"]["electricalGraph"],
        "justification": "ok",
        "documentReference": "FT-001",
        "validateur": "QA-Tech",
        "date": "2026-07-31T12:00:00Z",
        "statutFinal": "Bloquant maintenu",
        "confirmationExplicite": False,
    }

    result = mod.apply_human_validation(card, form, version_index={})
    assert result["protections"]["devisSigne"] == "immutable"
    assert result["protections"]["commandeWattuneed"] == "immutable"
    assert result["protections"]["autoTechnicalChange"] is False


def test_generates_full_history_report() -> None:
    mod = _load_module()
    out_json = ROOT / "debug" / "digital_twin_real_validation_v1" / "human_validation_report_v1.json"
    out_md = ROOT / "debug" / "digital_twin_real_validation_v1" / "human_validation_report_v1.md"

    blockers = mod.load_technical_blockers(REPORT_PATH)
    first = blockers[0]
    validations = {
        first["rowId"]: {
            "sourceRetenue": "ElectricalGraph",
            "valeurValidee": first["sources"]["electricalGraph"],
            "justification": "validation explicite",
            "documentReference": "FT-009",
            "validateur": "Lead-Tech",
            "date": "2026-07-31T13:00:00Z",
            "statutFinal": "Valide conforme",
            "confirmationExplicite": True,
        }
    }

    payload = mod.generate_human_validation_report(REPORT_PATH, out_json, out_md, validations)
    assert payload["totalTechnicalBlockers"] == 12
    assert payload["objective"]["allQualified"] is True
    assert len(payload["history"]) == 12
    first_history = next(item for item in payload["history"] if item.get("rowId") == first["rowId"])
    assert "ancienneValeur" in first_history
    assert "nouvelleValeur" in first_history
    assert "sourceRetenue" in first_history
    assert "justification" in first_history
    assert "documentReference" in first_history
    assert "validateur" in first_history
    assert "date" in first_history
    assert "graphVersion" in first_history
