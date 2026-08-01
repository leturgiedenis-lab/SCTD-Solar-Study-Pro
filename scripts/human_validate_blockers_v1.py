from __future__ import annotations

import json
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


ALLOWED_FINAL_STATUSES = {
    "Valide conforme",
    "Validé conforme",
    "Correction technique approuvee",
    "Correction technique approuvée",
    "En attente fiche technique",
    "En attente fournisseur",
    "En attente visite chantier",
    "Bloquant maintenu",
}

CRITICAL_FIELDS = {
    "nombre_strings",
    "affectation_mppt",
    "tension_dc",
    "courant_dc",
    "protections_dc",
    "protections_ac",
    "sections_cables",
    "capacite_batterie_kwh",
    "backup",
    "mise_a_la_terre",
    "puissance_totale_kwc",
    "nombre_panneaux",
}

OPEN_BUTTONS = [
    "Ouvrir devis",
    "Ouvrir commande Wattuneed",
    "Ouvrir fiche technique",
    "Ouvrir schema unifilaire",
    "Ouvrir dossier client",
    "Ouvrir dossier poseur",
]

POST_VALIDATION_STEPS = [
    "creer_nouvelle_version_digital_twin",
    "regenerer_schema",
    "regenerer_bom",
    "regenerer_consuel",
    "synchroniser_crm",
    "synchroniser_dossier_poseur",
    "regenerer_pdf_v2",
]

RULES_BY_FIELD = {
    "nombre_panneaux": "Coherence du comptage panneaux entre source technique et livrables.",
    "puissance_totale_kwc": "Coherence puissance DC/AC avec dimensionnement valide.",
    "affectation_mppt": "Affectation MPPT conforme au schema de cablage.",
    "nombre_strings": "Nombre de strings conforme aux limites onduleur.",
    "protections_dc": "Protections DC conformes a la regle de selectivite.",
    "protections_ac": "Protections AC conformes a la regle de selectivite.",
    "sections_cables": "Sections de cables conformes aux intensites calculees.",
    "capacite_batterie_kwh": "Capacite batterie coherente avec architecture backup/autonomie.",
    "mise_a_la_terre": "Mise a la terre conforme au schema de principe.",
}

DOCS_BY_FIELD = {
    "nombre_panneaux": ["Devis signe", "Plan de calepinage"],
    "puissance_totale_kwc": ["Note de calcul", "Fiche technique modules"],
    "affectation_mppt": ["Schema unifilaire", "Fiche technique onduleur"],
    "nombre_strings": ["Schema unifilaire", "Fiche technique onduleur"],
    "protections_dc": ["Schema unifilaire", "Note de protection"],
    "protections_ac": ["Schema unifilaire", "Note de protection"],
    "sections_cables": ["Note de calcul cables", "Schema de principe"],
    "capacite_batterie_kwh": ["Fiche technique batterie", "Note de dimensionnement"],
    "mise_a_la_terre": ["Plan de terre", "Schema de principe"],
}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _read_json(path: Path) -> dict[str, Any]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, dict):
        raise ValueError("JSON invalide.")
    return payload


def load_technical_blockers(report_path: Path) -> list[dict[str, Any]]:
    payload = _read_json(report_path)
    rows = list(payload.get("treatedRows") or [])
    return [
        row
        for row in rows
        if str(row.get("priority") or "") == "A"
        and str(row.get("niveau") or "").lower() == "bloquant"
        and str(row.get("gapType") or "") == "technique"
    ]


def _rule_for(field: str) -> str:
    return RULES_BY_FIELD.get(field, "Validation technique manuelle obligatoire.")


def _docs_for(field: str) -> list[str]:
    return DOCS_BY_FIELD.get(field, ["Fiche technique", "Preuve documentaire metier"])


def _source_values(blocker: dict[str, Any]) -> dict[str, Any]:
    sources = blocker.get("sources") if isinstance(blocker.get("sources"), dict) else {}
    return {
        "ElectricalGraph": sources.get("electricalGraph"),
        "devis": sources.get("devis"),
        "Wattuneed": sources.get("wattuneed"),
        "CRM": sources.get("crm"),
        "PDF": sources.get("pdf"),
        "dossier_poseur": sources.get("dossierPoseur"),
        "Consuel": sources.get("consuel"),
    }


def _blank_guided_form() -> dict[str, Any]:
    return {
        "sourceRetenue": "",
        "valeurValidee": None,
        "justification": "",
        "documentReference": "",
        "validateur": "",
        "date": "",
        "statutFinal": "",
        "confirmationExplicite": False,
    }


def build_blocker_card(blocker: dict[str, Any]) -> dict[str, Any]:
    field = str(blocker.get("champ") or "")
    return {
        "rowId": blocker.get("rowId"),
        "client": blocker.get("client"),
        "referenceDossier": blocker.get("dossier"),
        "composant": blocker.get("categorie"),
        "champ": field,
        "valeursSources": _source_values(blocker),
        "regleTechniqueConcernee": _rule_for(field),
        "causeProbable": str(blocker.get("decision", {}).get("justification") or "Validation technique requise"),
        "documentsNecessaires": _docs_for(field),
        "actionsOuverture": OPEN_BUTTONS,
        "saisieGuidee": _blank_guided_form(),
    }


def _is_critical(field: str) -> bool:
    return field in CRITICAL_FIELDS


def _normalize_status(value: str) -> str:
    lowered = str(value or "").strip().lower()
    if lowered == "validé conforme":
        return "Valide conforme"
    if lowered == "correction technique approuvée":
        return "Correction technique approuvee"
    return str(value or "").strip()


def _form_value(form: dict[str, Any], *keys: str) -> Any:
    for key in keys:
        if key in form:
            return form.get(key)
    return None


def _validate_human_form(card: dict[str, Any], form: dict[str, Any]) -> None:
    status = _normalize_status(str(_form_value(form, "statutFinal", "finalStatus") or ""))
    if status not in ALLOWED_FINAL_STATUSES:
        raise ValueError("Statut final invalide.")

    if not str(form.get("justification") or "").strip():
        raise ValueError("Justification obligatoire.")

    if not str(_form_value(form, "validateur", "validatorName") or "").strip():
        raise ValueError("Validateur obligatoire.")

    source = str(_form_value(form, "sourceRetenue", "retainedSource") or "").strip()
    if source not in {"ElectricalGraph", "devis", "Wattuneed", "CRM", "PDF", "dossier_poseur", "Consuel"}:
        raise ValueError("Source retenue invalide.")

    field = str(card.get("champ") or "")
    if _is_critical(field) and not str(_form_value(form, "documentReference", "referenceDocument") or "").strip():
        raise ValueError("Document de reference obligatoire pour valeur critique.")


def _next_graph_version(version_index: dict[str, int], dossier: str) -> str:
    current = int(version_index.get(dossier, 0)) + 1
    version_index[dossier] = current
    return f"DT-{dossier}-{current:03d}"


def apply_human_validation(card: dict[str, Any], form: dict[str, Any], *, version_index: dict[str, int]) -> dict[str, Any]:
    _validate_human_form(card, form)

    dossier = str(card.get("referenceDossier") or "")
    status = _normalize_status(str(_form_value(form, "statutFinal", "finalStatus") or ""))
    confirm_value = _form_value(form, "confirmationExplicite", "propagationConfirmed")
    confirm = bool(confirm_value is True)

    graph_version = None
    propagation = {
        "enabled": False,
        "steps": [],
        "mode": "controlled",
    }

    if status in {"Valide conforme", "Correction technique approuvee"} and confirm:
        graph_version = _next_graph_version(version_index, dossier)
        propagation = {
            "enabled": True,
            "steps": POST_VALIDATION_STEPS,
            "mode": "controlled",
        }

    old_value = card.get("valeursSources", {}).get("devis")
    new_value = _form_value(form, "valeurValidee", "validatedValue")

    return {
        "rowId": card.get("rowId"),
        "client": card.get("client"),
        "referenceDossier": dossier,
        "champ": card.get("champ"),
        "sourceRetenue": _form_value(form, "sourceRetenue", "retainedSource"),
        "ancienneValeur": old_value,
        "nouvelleValeur": new_value,
        "justification": form.get("justification"),
        "documentReference": _form_value(form, "documentReference", "referenceDocument"),
        "validateur": _form_value(form, "validateur", "validatorName"),
        "date": _form_value(form, "date", "validationDate") or _now_iso(),
        "statutFinal": status,
        "graphVersion": graph_version,
        "propagation": propagation,
        "protections": {
            "devisSigne": "immutable",
            "commandeWattuneed": "immutable",
            "autoTechnicalChange": False,
        },
        "postValidation": {
            "requiresDocumentProof": True,
            "explicitConfirmation": confirm,
        },
    }


def generate_human_validation_report(
    report_path: Path,
    output_json_path: Path,
    output_md_path: Path,
    validations_by_row: dict[str, dict[str, Any]] | None = None,
) -> dict[str, Any]:
    blockers = load_technical_blockers(report_path)
    cards = [build_blocker_card(blocker) for blocker in blockers]

    by_dossier: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for card in cards:
        by_dossier[str(card.get("referenceDossier") or "-")].append(card)

    version_index: dict[str, int] = {}
    history: list[dict[str, Any]] = []
    status_counter: dict[str, int] = defaultdict(int)

    validations_by_row = validations_by_row or {}
    for card in cards:
        row_id = str(card.get("rowId") or "")
        form = validations_by_row.get(row_id)
        if form is None:
            history.append(
                {
                    "rowId": row_id,
                    "referenceDossier": card.get("referenceDossier"),
                    "statutFinal": "Bloquant maintenu",
                    "qualification": "Action precise definie",
                    "actionRequise": {
                        "documents": card.get("documentsNecessaires"),
                        "regle": card.get("regleTechniqueConcernee"),
                        "demande": "Validation humaine et preuve documentaire requises.",
                    },
                    "protections": {
                        "devisSigne": "immutable",
                        "commandeWattuneed": "immutable",
                    },
                }
            )
            status_counter["Bloquant maintenu"] += 1
            continue

        result = apply_human_validation(card, form, version_index=version_index)
        history.append(result)
        status_counter[str(result.get("statutFinal") or "")] += 1

    unresolved = [
        item
        for item in history
        if str(item.get("statutFinal") or "")
        in {
            "Bloquant maintenu",
            "En attente fiche technique",
            "En attente fournisseur",
            "En attente visite chantier",
        }
    ]

    payload = {
        "generatedAt": _now_iso(),
        "inputReport": str(report_path),
        "totalTechnicalBlockers": len(cards),
        "dossiersCount": len(by_dossier),
        "dossiers": [
            {
                "referenceDossier": dossier,
                "clientCount": len({str(card.get('client') or '-') for card in dossier_cards}),
                "blockers": dossier_cards,
            }
            for dossier, dossier_cards in sorted(by_dossier.items())
        ],
        "guidedFields": [
            "sourceRetenue",
            "valeurValidee",
            "justification",
            "documentReference",
            "validateur",
            "date",
            "statutFinal",
        ],
        "allowedStatuses": sorted(ALLOWED_FINAL_STATUSES),
        "history": history,
        "statusSummary": dict(status_counter),
        "remainingTechnicalBlockers": len(unresolved),
        "objective": {
            "qualified": len(history),
            "allQualified": len(history) == len(cards),
            "documentProofMandatory": True,
            "automaticTechnicalChange": False,
        },
    }

    output_json_path.parent.mkdir(parents=True, exist_ok=True)
    output_md_path.parent.mkdir(parents=True, exist_ok=True)

    output_json_path.write_text(json.dumps(payload, ensure_ascii=True, indent=2), encoding="utf-8")

    lines: list[str] = []
    lines.append("# Human Validation Report V1")
    lines.append("")
    lines.append(f"Generated at: {payload['generatedAt']}")
    lines.append("")
    lines.append("## Summary")
    lines.append("")
    lines.append(f"- Total technical blockers loaded: {payload['totalTechnicalBlockers']}")
    lines.append(f"- Dossiers: {payload['dossiersCount']}")
    lines.append(f"- Qualified blockers: {payload['objective']['qualified']}")
    lines.append(f"- Remaining technical blockers: {payload['remainingTechnicalBlockers']}")
    lines.append(f"- Status summary: {json.dumps(payload['statusSummary'], ensure_ascii=True)}")
    lines.append("")
    lines.append("## Dossier by dossier")
    lines.append("")

    for dossier in payload["dossiers"]:
        lines.append(f"### {dossier['referenceDossier']}")
        for blocker in dossier["blockers"]:
            values = blocker["valeursSources"]
            lines.append(
                "- "
                + " | ".join(
                    [
                        f"client={blocker['client']}",
                        f"composant={blocker['composant']}",
                        f"champ={blocker['champ']}",
                        f"ElectricalGraph={values.get('ElectricalGraph')}",
                        f"devis={values.get('devis')}",
                        f"Wattuneed={values.get('Wattuneed')}",
                        f"CRM={values.get('CRM')}",
                        f"PDF={values.get('PDF')}",
                        f"dossier_poseur={values.get('dossier_poseur')}",
                        f"Consuel={values.get('Consuel')}",
                    ]
                )
            )
            lines.append(f"  regle={blocker['regleTechniqueConcernee']}")
            lines.append(f"  cause={blocker['causeProbable']}")
            lines.append(f"  documents={', '.join(blocker['documentsNecessaires'])}")
            lines.append(f"  actions={', '.join(blocker['actionsOuverture'])}")
        lines.append("")

    lines.append("## Historique")
    lines.append("")
    for item in payload["history"]:
        lines.append(
            "- "
            + " | ".join(
                [
                    f"rowId={item.get('rowId')}",
                    f"dossier={item.get('referenceDossier')}",
                    f"statut={item.get('statutFinal')}",
                    f"validateur={item.get('validateur', '-')}",
                    f"document={item.get('documentReference', '-')}",
                    f"graphVersion={item.get('graphVersion', '-')}",
                ]
            )
        )

    output_md_path.write_text("\n".join(lines), encoding="utf-8")
    return payload


def _load_manual_validations(path: Path) -> dict[str, dict[str, Any]]:
    if not path.exists():
        return {}
    payload = _read_json(path)
    rows = list(payload.get("rows") or [])
    out: dict[str, dict[str, Any]] = {}
    for row in rows:
        if isinstance(row, dict) and row.get("rowId"):
            out[str(row["rowId"])] = row
    return out


def main() -> None:
    root = Path(__file__).resolve().parents[1]
    report_path = root / "debug" / "digital_twin_real_validation_v1" / "validation_closure_report_v1.json"
    manual_path = root / "debug" / "digital_twin_real_validation_v1" / "human_validation_inputs_v1.json"
    out_json = root / "debug" / "digital_twin_real_validation_v1" / "human_validation_report_v1.json"
    out_md = root / "debug" / "digital_twin_real_validation_v1" / "human_validation_report_v1.md"

    manual = _load_manual_validations(manual_path)
    report = generate_human_validation_report(report_path, out_json, out_md, manual)
    print(f"Loaded technical blockers: {report['totalTechnicalBlockers']}")
    print(f"Remaining technical blockers: {report['remainingTechnicalBlockers']}")
    print(f"Report JSON: {out_json}")
    print(f"Report MD: {out_md}")


if __name__ == "__main__":
    main()
