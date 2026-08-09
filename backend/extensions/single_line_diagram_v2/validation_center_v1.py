from __future__ import annotations

import base64
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


VALIDATION_STATUSES = {
    "A_ANALYSER",
    "CONFIRME_CONFORME",
    "CORRECTION_VALIDEE",
    "EN_ATTENTE_DOCUMENT",
    "EN_ATTENTE_FOURNISSEUR",
    "IGNORE_JUSTIFIE",
    "BLOQUANT_NON_RESOLU",
}


SEVERITY_MAP = {
    "conforme": "conforme",
    "avertissement": "avertissement",
    "bloquant": "bloquant",
    "donnee_manquante": "donnee_manquante",
}


FIELD_CATEGORY = {
    "nombre_panneaux": "panneau",
    "puissance_totale_kwc": "puissance",
    "nombre_strings": "string",
    "affectation_mppt": "MPPT",
    "modele_onduleur": "onduleur",
    "capacite_batterie_kwh": "batterie",
    "protections_dc": "protection DC",
    "protections_ac": "protection AC",
    "sections_cables": "cable",
    "coffrets": "coffret",
    "mise_a_la_terre": "terre",
    "bom": "BOM",
    "schema_unifilaire": "schema",
    "schema_principe": "schema",
    "consuel": "Consuel",
    "commande_wattuneed": "commande fournisseur",
}


TECHNICAL_CRITICAL_FIELDS = {
    "puissance_totale_kwc",
    "nombre_strings",
    "affectation_mppt",
    "modele_onduleur",
    "capacite_batterie_kwh",
    "protections_dc",
    "protections_ac",
    "sections_cables",
    "coffrets",
    "mise_a_la_terre",
}


def _root_dir() -> Path:
    return Path(__file__).resolve().parents[3]


def _reports_dir() -> Path:
    return _root_dir() / "debug" / "digital_twin_real_validation_v1"


def _base_report_path() -> Path:
    return _reports_dir() / "digital_twin_real_validation_v1_20260731_075332.json"


def _state_path() -> Path:
    return _reports_dir() / "validation_center_state_v1.json"


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _json_read(path: Path, fallback: Any) -> Any:
    if not path.exists():
        return fallback
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return fallback


def _json_write(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def _cause_probable(field: str, severity: str) -> str:
    if field in {"schema_unifilaire", "schema_principe", "dossier_poseur", "pdf", "consuel", "bom"}:
        return "synchronisation"
    if severity == "donnee_manquante":
        return "donnee absente"
    if field in TECHNICAL_CRITICAL_FIELDS:
        return "valeur technique"
    if field in {"commande_wattuneed", "nombre_panneaux"}:
        return "mapping fournisseur"
    return "synchronisation"


def _source_values(field: str, sources: dict[str, Any]) -> dict[str, Any]:
    payload = {
        "devis": None,
        "wattuneed": None,
        "crm": None,
        "pdf": None,
        "poseur": None,
        "consuel": None,
    }
    if not isinstance(sources, dict):
        return payload

    for key, value in sources.items():
        probe = str(key or "").lower()
        if "devis" in probe:
            payload["devis"] = value
        elif "watt" in probe:
            payload["wattuneed"] = value
        elif "crm" in probe:
            payload["crm"] = value
        elif "pdf" in probe:
            payload["pdf"] = value
        elif "poseur" in probe:
            payload["poseur"] = value
        elif "consuel" in probe:
            payload["consuel"] = value
    return payload


def _suggested_actions(row: dict[str, Any]) -> list[str]:
    actions = [
        "valider_graph",
        "valider_devis",
        "valider_wattuneed",
        "corriger_mapping",
        "marquer_a_confirmer",
        "ignorer_avec_justification",
        "ouvrir_dossier",
        "ouvrir_schema",
        "ouvrir_commande",
        "ouvrir_devis",
    ]
    if row.get("gapType") == "synchronisation":
        actions.append("synchroniser_depuis_graph")
    return actions


def _normalize_status(value: Any) -> str:
    token = str(value or "A_ANALYSER").strip().upper()
    if token in VALIDATION_STATUSES:
        return token
    return "A_ANALYSER"


def _load_base_report() -> dict[str, Any]:
    payload = _json_read(_base_report_path(), {})
    if not isinstance(payload, dict):
        return {}
    return payload


def _load_state() -> dict[str, Any]:
    return _json_read(_state_path(), {"decisions": {}, "history": [], "updatedAt": None})


def _save_state(state: dict[str, Any]) -> None:
    state["updatedAt"] = _now_iso()
    _json_write(_state_path(), state)


def _build_rows() -> tuple[list[dict[str, Any]], dict[str, Any]]:
    report = _load_base_report()
    state = _load_state()
    decisions = state.get("decisions") if isinstance(state.get("decisions"), dict) else {}

    rows: list[dict[str, Any]] = []
    for case in list(report.get("cases") or []):
        project_reference = str(case.get("projectReference") or "")
        dossier = project_reference or str(case.get("projectId") or "")
        client = str(case.get("client") or "Client non renseigne")
        target = str(case.get("target") or "")
        gaps = list(case.get("gaps") or [])
        for gap in gaps:
            field = str(gap.get("field") or "")
            row_id = f"{project_reference}:{field}"
            severity = SEVERITY_MAP.get(str(gap.get("status") or ""), "avertissement")
            category = FIELD_CATEGORY.get(field, "synchronisation")
            source_values = _source_values(field, gap.get("sources") if isinstance(gap.get("sources"), dict) else {})
            cause = _cause_probable(field, severity)
            gap_type = "synchronisation" if cause == "synchronisation" else ("donnee_absente" if cause == "donnee absente" else "technique")

            decision = decisions.get(row_id) if isinstance(decisions.get(row_id), dict) else {}
            status = _normalize_status(decision.get("validationStatus") or "A_ANALYSER")

            row = {
                "rowId": row_id,
                "dossier": dossier,
                "client": client,
                "profil": target,
                "categorie": category,
                "champ": field,
                "electricalGraph": gap.get("graph"),
                "devis": source_values.get("devis"),
                "wattuneed": source_values.get("wattuneed"),
                "crm": source_values.get("crm"),
                "pdf": source_values.get("pdf"),
                "dossierPoseur": source_values.get("poseur"),
                "consuel": source_values.get("consuel"),
                "niveau": severity,
                "gapType": gap_type,
                "causeProbable": cause,
                "actionSuggestions": _suggested_actions({"gapType": gap_type}),
                "validationStatus": status,
                "decision": decision,
                "criticalTechnical": field in TECHNICAL_CRITICAL_FIELDS,
                "comment": str(gap.get("comment") or ""),
            }
            rows.append(row)

    summary = _compute_summary(rows, report)
    return rows, summary


def _compute_summary(rows: list[dict[str, Any]], report: dict[str, Any]) -> dict[str, Any]:
    conformes = len([row for row in rows if row.get("niveau") == "conforme"])
    avertissements = len([row for row in rows if row.get("niveau") == "avertissement"])
    bloquants = len([row for row in rows if row.get("niveau") == "bloquant"])
    manquantes = len([row for row in rows if row.get("niveau") == "donnee_manquante"])

    remaining = int(report.get("summary", {}).get("remainingToValidate") or 0)
    tested = len(list(report.get("cases") or []))

    total = len(rows)
    conformity_percent = 0.0
    if total > 0:
        conformity_percent = round((conformes / total) * 100.0, 2)

    return {
        "dossiersTestes": tested,
        "ecartsConformes": conformes,
        "avertissements": avertissements,
        "bloquants": bloquants,
        "donneesManquantes": manquantes,
        "ecartsRestantsAValider": remaining,
        "pourcentageConformite": conformity_percent,
        "totalRows": total,
    }


def _apply_filters(rows: list[dict[str, Any]], filters: dict[str, Any]) -> list[dict[str, Any]]:
    severity = str(filters.get("severity") or "").strip().lower()
    dossier = str(filters.get("dossier") or "").strip().lower()
    composant = str(filters.get("composant") or "").strip().lower()
    source = str(filters.get("source") or "").strip().lower()
    gap_type = str(filters.get("gapType") or "").strip().lower()
    status = str(filters.get("validationStatus") or "").strip().upper()

    result = list(rows)
    if severity and severity != "tous":
        result = [row for row in result if str(row.get("niveau") or "").lower() == severity]
    if dossier:
        result = [row for row in result if dossier in str(row.get("dossier") or "").lower()]
    if composant:
        result = [row for row in result if composant in str(row.get("categorie") or "").lower()]
    if source:
        result = [
            row
            for row in result
            if source in {
                "devis" if row.get("devis") is not None else "",
                "wattuneed" if row.get("wattuneed") is not None else "",
                "crm" if row.get("crm") is not None else "",
                "pdf" if row.get("pdf") is not None else "",
                "poseur" if row.get("dossierPoseur") is not None else "",
                "consuel" if row.get("consuel") is not None else "",
            }
        ]
    if gap_type:
        result = [row for row in result if gap_type == str(row.get("gapType") or "").lower()]
    if status:
        result = [row for row in result if status == str(row.get("validationStatus") or "").upper()]

    return result


def list_validation_rows_v1(filters: dict[str, Any] | None = None) -> dict[str, Any]:
    rows, summary = _build_rows()
    filtered = _apply_filters(rows, filters or {})

    unique_dossiers = sorted({str(row.get("dossier") or "") for row in rows if str(row.get("dossier") or "")})
    unique_components = sorted({str(row.get("categorie") or "") for row in rows if str(row.get("categorie") or "")})
    unique_types = sorted({str(row.get("gapType") or "") for row in rows if str(row.get("gapType") or "")})

    return {
        "summary": summary,
        "filters": {
            "dossiers": unique_dossiers,
            "components": unique_components,
            "gapTypes": unique_types,
            "statuses": sorted(VALIDATION_STATUSES),
        },
        "rows": filtered,
    }


def _validate_decision_payload(row: dict[str, Any], payload: dict[str, Any], batch_mode: bool) -> None:
    justification = str(payload.get("justification") or "").strip()
    if not justification:
        raise ValueError("Justification obligatoire.")

    validation_status = _normalize_status(payload.get("validationStatus"))
    if validation_status not in VALIDATION_STATUSES:
        raise ValueError("Statut de validation invalide.")

    action = str(payload.get("action") or "").strip().lower()
    if not action:
        raise ValueError("Action obligatoire.")

    if action == "synchroniser_depuis_graph" and str(row.get("gapType") or "") != "synchronisation":
        raise ValueError("Synchroniser depuis ElectricalGraph uniquement pour ecarts de synchronisation.")

    if batch_mode and bool(row.get("criticalTechnical")):
        raise ValueError("Validation par lot interdite pour ecarts techniques critiques.")


def _build_decision_record(row: dict[str, Any], payload: dict[str, Any], *, batch_id: str | None) -> dict[str, Any]:
    user = str(payload.get("user") or "local-user").strip() or "local-user"
    record = {
        "rowId": row.get("rowId"),
        "user": user,
        "date": _now_iso(),
        "oldValue": payload.get("oldValue"),
        "newValue": payload.get("newValue"),
        "sourceRetained": str(payload.get("sourceRetained") or "ElectricalGraph"),
        "justification": str(payload.get("justification") or "").strip(),
        "documentReference": str(payload.get("documentReference") or "").strip(),
        "action": str(payload.get("action") or "").strip(),
        "validationStatus": _normalize_status(payload.get("validationStatus") or "A_ANALYSER"),
        "batchId": batch_id,
        "gapType": row.get("gapType"),
        "criticalTechnical": bool(row.get("criticalTechnical")),
        "protectedSources": {
            "devisSigneUnchanged": True,
            "wattuneedOrderUnchanged": True,
        },
    }

    confirm_propagation = bool(payload.get("confirmPropagation") is True)
    if confirm_propagation:
        record["propagation"] = {
            "confirmed": True,
            "targets": ["CRM", "PDF", "Dossier poseur", "Consuel"],
            "mode": "controlled",
            "note": "Propagation planifiee apres confirmation explicite, sans modification devis signe/commande fournisseur.",
        }
    else:
        record["propagation"] = {
            "confirmed": False,
            "targets": [],
            "mode": "none",
        }
    return record


def decide_validation_row_v1(row_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    rows, _summary = _build_rows()
    row = next((item for item in rows if str(item.get("rowId")) == str(row_id)), None)
    if row is None:
        raise LookupError("Ecart introuvable.")

    _validate_decision_payload(row, payload, batch_mode=False)

    state = _load_state()
    decisions = state.get("decisions") if isinstance(state.get("decisions"), dict) else {}
    history = state.get("history") if isinstance(state.get("history"), list) else []

    record = _build_decision_record(row, payload, batch_id=None)
    decisions[row_id] = record
    history.append(record)
    state["decisions"] = decisions
    state["history"] = history[-2000:]
    _save_state(state)

    return {
        "rowId": row_id,
        "decision": record,
    }


def batch_decide_validation_rows_v1(payload: dict[str, Any]) -> dict[str, Any]:
    row_ids = [str(item) for item in list(payload.get("rowIds") or []) if str(item).strip()]
    if not row_ids:
        raise ValueError("Aucune ligne selectionnee.")

    rows, _summary = _build_rows()
    by_id = {str(row.get("rowId")): row for row in rows}

    selected_rows = []
    for row_id in row_ids:
        row = by_id.get(row_id)
        if row is None:
            raise LookupError(f"Ecart introuvable: {row_id}")
        selected_rows.append(row)

    if any(str(row.get("gapType") or "") != "synchronisation" for row in selected_rows):
        raise ValueError("Validation par lot autorisee uniquement pour ecarts de synchronisation identiques.")

    gap_types = {str(row.get("categorie") or "") for row in selected_rows}
    if len(gap_types) > 1:
        raise ValueError("Validation par lot requiert des ecarts de meme composant.")

    for row in selected_rows:
        _validate_decision_payload(row, payload, batch_mode=True)

    state = _load_state()
    decisions = state.get("decisions") if isinstance(state.get("decisions"), dict) else {}
    history = state.get("history") if isinstance(state.get("history"), list) else []

    batch_id = f"BATCH-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}"
    updated: list[dict[str, Any]] = []
    for row in selected_rows:
        row_id = str(row.get("rowId"))
        record = _build_decision_record(row, payload, batch_id=batch_id)
        decisions[row_id] = record
        history.append(record)
        updated.append({"rowId": row_id, "decision": record})

    state["decisions"] = decisions
    state["history"] = history[-2000:]
    _save_state(state)

    return {
        "batchId": batch_id,
        "updated": updated,
        "count": len(updated),
    }


def get_validation_history_v1(limit: int = 200) -> dict[str, Any]:
    state = _load_state()
    history = state.get("history") if isinstance(state.get("history"), list) else []
    safe_limit = max(1, min(2000, int(limit or 200)))
    return {
        "rows": list(reversed(history))[:safe_limit],
    }


def _final_report_payload() -> dict[str, Any]:
    view = list_validation_rows_v1({})
    rows = list(view.get("rows") or [])
    history = get_validation_history_v1(limit=2000).get("rows") or []

    by_dossier: dict[str, dict[str, Any]] = {}
    for row in rows:
        dossier = str(row.get("dossier") or "Dossier")
        bucket = by_dossier.setdefault(
            dossier,
            {
                "dossier": dossier,
                "ecartsInitiaux": 0,
                "decisionsPrises": [],
                "valeursRetenues": [],
                "ecartsOuverts": [],
                "statutFinal": "A_ANALYSER",
                "utilisateurs": set(),
            },
        )
        bucket["ecartsInitiaux"] += 1

        decision = row.get("decision") if isinstance(row.get("decision"), dict) else {}
        if decision:
            bucket["decisionsPrises"].append(
                {
                    "rowId": row.get("rowId"),
                    "action": decision.get("action"),
                    "status": decision.get("validationStatus"),
                    "justification": decision.get("justification"),
                }
            )
            bucket["valeursRetenues"].append(
                {
                    "rowId": row.get("rowId"),
                    "source": decision.get("sourceRetained"),
                    "newValue": decision.get("newValue"),
                }
            )
            if decision.get("user"):
                bucket["utilisateurs"].add(str(decision.get("user")))

        if str(row.get("validationStatus") or "A_ANALYSER") in {"A_ANALYSER", "BLOQUANT_NON_RESOLU", "EN_ATTENTE_DOCUMENT", "EN_ATTENTE_FOURNISSEUR"}:
            bucket["ecartsOuverts"].append(
                {
                    "rowId": row.get("rowId"),
                    "champ": row.get("champ"),
                    "niveau": row.get("niveau"),
                    "status": row.get("validationStatus"),
                }
            )

    output_rows = []
    for dossier, bucket in by_dossier.items():
        ouverts = len(bucket["ecartsOuverts"])
        if ouverts == 0:
            final_status = "CORRECTION_VALIDEE"
        else:
            has_blocking = any(item.get("status") == "BLOQUANT_NON_RESOLU" or item.get("niveau") == "bloquant" for item in bucket["ecartsOuverts"])
            final_status = "BLOQUANT_NON_RESOLU" if has_blocking else "A_ANALYSER"

        output_rows.append(
            {
                "dossier": dossier,
                "ecartsInitiaux": bucket["ecartsInitiaux"],
                "decisionsPrises": bucket["decisionsPrises"],
                "valeursRetenues": bucket["valeursRetenues"],
                "ecartsRestantOuverts": bucket["ecartsOuverts"],
                "statutFinal": final_status,
                "utilisateurValidateur": sorted(bucket["utilisateurs"]),
            }
        )

    summary = view.get("summary") or {}
    return {
        "generatedAt": _now_iso(),
        "summary": summary,
        "dossiers": output_rows,
        "historyCount": len(history),
    }


def build_final_validation_report_v1(format_name: str) -> dict[str, Any]:
    payload = _final_report_payload()
    format_token = str(format_name or "json").strip().lower()

    if format_token == "json":
        return {
            "format": "json",
            "payload": payload,
        }

    if format_token == "html":
        lines = [
            "<html><head><meta charset='utf-8'><title>Rapport validation Digital Twin</title></head><body>",
            "<h1>Rapport final de validation Digital Twin</h1>",
            f"<p>Genere le: {payload.get('generatedAt')}</p>",
            "<table border='1' cellspacing='0' cellpadding='6'>",
            "<thead><tr><th>Dossier</th><th>Ecarts initiaux</th><th>Ecarts ouverts</th><th>Statut final</th><th>Validateurs</th></tr></thead><tbody>",
        ]
        for row in payload.get("dossiers") or []:
            lines.append(
                "<tr>"
                f"<td>{row.get('dossier')}</td>"
                f"<td>{row.get('ecartsInitiaux')}</td>"
                f"<td>{len(row.get('ecartsRestantOuverts') or [])}</td>"
                f"<td>{row.get('statutFinal')}</td>"
                f"<td>{', '.join(row.get('utilisateurValidateur') or [])}</td>"
                "</tr>"
            )
        lines.append("</tbody></table></body></html>")
        html = "".join(lines)
        return {
            "format": "html",
            "content": html,
        }

    if format_token == "pdf":
        # Keep PDF generation non-intrusive: deliver a deterministic PDF payload without changing PDF V2 engine.
        text = [
            "Rapport final de validation Digital Twin",
            f"Généré le: {payload.get('generatedAt')}",
        ]
        for row in payload.get("dossiers") or []:
            text.append(
                f"{row.get('dossier')} | init:{row.get('ecartsInitiaux')} | ouverts:{len(row.get('ecartsRestantOuverts') or [])} | {row.get('statutFinal')}"
            )
        normalized = [
            str(line)
            .replace("\r", " ")
            .replace("\n", " ")
            .replace("(", "[")
            .replace(")", "]")[:240]
            for line in text
        ]
        stream = "\n".join(normalized).encode("cp1252", errors="replace")
        pdf = (
            b"%PDF-1.4\n"
            b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n"
            b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n"
            b"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n"
            + f"4 0 obj << /Length {len(stream)} >> stream\n".encode("ascii")
            + stream
            + b"\nendstream endobj\n"
            + b"5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n"
            + b"xref\n0 6\n0000000000 65535 f \n"
            + b"0000000010 00000 n \n0000000060 00000 n \n0000000118 00000 n \n0000000245 00000 n \n0000000000 00000 n \n"
            + b"trailer << /Size 6 /Root 1 0 R >>\nstartxref\n320\n%%EOF"
        )
        return {
            "format": "pdf",
            "mimeType": "application/pdf",
            "contentBase64": base64.b64encode(pdf).decode("ascii"),
        }

    raise ValueError("Format non supporte. Utiliser: json, html, pdf.")
