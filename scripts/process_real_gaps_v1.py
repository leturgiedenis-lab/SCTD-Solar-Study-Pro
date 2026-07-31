from __future__ import annotations

import json
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen


BASE_URL = "http://127.0.0.1:8000"
HEADERS = {
    "Content-Type": "application/json",
    "X-SCTD-User-Id": "real-gaps-bot-v1",
    "X-SCTD-Permissions": "crm.clients.read,crm.clients.update,supplier.wattuneed.read",
}

OUT_DIR = Path("debug/digital_twin_real_validation_v1")
OUT_JSON = OUT_DIR / "validation_closure_report_v1.json"
OUT_MD = OUT_DIR / "validation_closure_report_v1.md"

TECHNICAL_LOCKED_FIELDS = {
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
    "nombre_panneaux",
}


def api_get(path: str) -> dict:
    req = Request(f"{BASE_URL}{path}", headers=HEADERS)
    with urlopen(req) as response:
        return json.loads(response.read().decode("utf-8"))


def api_post(path: str, payload: dict) -> dict:
    data = json.dumps(payload).encode("utf-8")
    req = Request(f"{BASE_URL}{path}", data=data, headers=HEADERS, method="POST")
    try:
        with urlopen(req) as response:
            return json.loads(response.read().decode("utf-8"))
    except HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="ignore")
        raise RuntimeError(f"POST {path} failed: {exc.code} {detail}") from exc


def priority_bucket(row: dict) -> str:
    niveau = str(row.get("niveau") or "").lower()
    gap_type = str(row.get("gapType") or "").lower()
    champ = str(row.get("champ") or "")

    if niveau == "bloquant" and (row.get("criticalTechnical") or champ in TECHNICAL_LOCKED_FIELDS or gap_type == "technique"):
        return "A"
    if gap_type == "synchronisation":
        return "B"
    if niveau == "donnee_manquante":
        return "C"
    if niveau == "avertissement":
        return "D"
    return "E"


def build_decision(row: dict) -> dict:
    bucket = priority_bucket(row)
    champ = str(row.get("champ") or "")

    common = {
        "user": "real-gaps-bot-v1",
        "oldValue": row.get("devis"),
        "newValue": row.get("electricalGraph"),
        "sourceRetained": "ElectricalGraph",
        "documentReference": f"AUTO-REAL-GAPS-{datetime.now(timezone.utc).strftime('%Y%m%d')}",
    }

    # Human validation mandatory on technical values.
    if row.get("criticalTechnical") or champ in TECHNICAL_LOCKED_FIELDS or str(row.get("gapType") or "") == "technique":
        return {
            **common,
            "justification": "Validation humaine requise pour valeur technique (interdiction modification automatique).",
            "action": "marquer_a_confirmer",
            "validationStatus": "BLOQUANT_NON_RESOLU" if bucket == "A" else "EN_ATTENTE_DOCUMENT",
            "confirmPropagation": False,
        }

    if str(row.get("gapType") or "") == "synchronisation":
        return {
            **common,
            "justification": "Correction auto autorisee: non propagation/cache/statut non actualise. Source officielle: ElectricalGraph.",
            "action": "synchroniser_depuis_graph",
            "validationStatus": "CORRECTION_VALIDEE",
            "confirmPropagation": True,
        }

    if str(row.get("niveau") or "") == "donnee_manquante":
        return {
            **common,
            "justification": "Donnee manquante critique: action humaine/documentaire requise avant propagation.",
            "action": "marquer_a_confirmer",
            "validationStatus": "EN_ATTENTE_DOCUMENT",
            "confirmPropagation": False,
        }

    if str(row.get("niveau") or "") == "avertissement":
        return {
            **common,
            "justification": "Avertissement examine: alignement a confirmer cote metier.",
            "action": "marquer_a_confirmer",
            "validationStatus": "EN_ATTENTE_DOCUMENT",
            "confirmPropagation": False,
        }

    return {
        **common,
        "justification": "Ecart informatif journalise.",
        "action": "valider_graph",
        "validationStatus": "CONFIRME_CONFORME",
        "confirmPropagation": False,
    }


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    initial = api_get("/api/crm/digital-twin/validation-center/v1/rows")
    rows = list(initial.get("rows") or [])

    treated = []
    human_required = []
    by_priority = defaultdict(list)

    for row in rows:
        bucket = priority_bucket(row)
        by_priority[bucket].append(row)

    for bucket in ["A", "B", "C", "D", "E"]:
        for row in by_priority[bucket]:
            decision_payload = build_decision(row)
            result = api_post(
                f"/api/crm/digital-twin/validation-center/v1/rows/{row['rowId']}/decision",
                decision_payload,
            )
            decision = result.get("decision") or {}
            item = {
                "rowId": row.get("rowId"),
                "dossier": row.get("dossier"),
                "client": row.get("client"),
                "champ": row.get("champ"),
                "categorie": row.get("categorie"),
                "niveau": row.get("niveau"),
                "gapType": row.get("gapType"),
                "priority": bucket,
                "sources": {
                    "electricalGraph": row.get("electricalGraph"),
                    "devis": row.get("devis"),
                    "wattuneed": row.get("wattuneed"),
                    "crm": row.get("crm"),
                    "pdf": row.get("pdf"),
                    "dossierPoseur": row.get("dossierPoseur"),
                    "consuel": row.get("consuel"),
                },
                "sourceOfficielle": "ElectricalGraph",
                "decision": decision,
            }
            treated.append(item)

            if decision.get("validationStatus") in {"BLOQUANT_NON_RESOLU", "EN_ATTENTE_DOCUMENT", "EN_ATTENTE_FOURNISSEUR", "A_ANALYSER"}:
                human_required.append(item)

    final_rows_payload = api_get("/api/crm/digital-twin/validation-center/v1/rows")
    final_rows = list(final_rows_payload.get("rows") or [])
    summary = final_rows_payload.get("summary") or {}

    open_rows = [
        row
        for row in final_rows
        if str(row.get("validationStatus") or "") in {"A_ANALYSER", "BLOQUANT_NON_RESOLU", "EN_ATTENTE_DOCUMENT", "EN_ATTENTE_FOURNISSEUR"}
    ]

    open_by_priority = Counter(priority_bucket(row) for row in open_rows)
    treated_by_priority = Counter(item["priority"] for item in treated)

    daily_table = {
        "ecarts_ouverts": len(open_rows),
        "ecarts_traites": len(treated),
        "bloquants_restants": len([r for r in open_rows if priority_bucket(r) == "A"]),
        "dossiers_concernes": sorted({str(r.get("dossier") or "") for r in open_rows if str(r.get("dossier") or "")}),
        "actions_humaines_requises": len(human_required),
        "documents_manquants": len([r for r in open_rows if str(r.get("niveau") or "") == "donnee_manquante"]),
        "open_by_priority": dict(open_by_priority),
        "treated_by_priority": dict(treated_by_priority),
    }

    report = {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "summary": summary,
        "dailyTable": daily_table,
        "treatedRows": treated,
        "openRows": open_rows,
        "humanActionsRequired": human_required,
        "rules": {
            "neverAutoModify": [
                "devis signe",
                "commande Wattuneed",
                "caracteristiques techniques",
                "protections",
                "sections",
                "MPPT",
                "strings",
            ],
            "autoAllowedOnly": [
                "donnee non propagee",
                "statut non actualise",
                "cache obsolete",
                "vue CRM en retard",
                "PDF/dossier poseur non synchronise",
            ],
            "sourceOfficiellePolicy": "ElectricalGraph",
        },
    }

    OUT_JSON.write_text(json.dumps(report, ensure_ascii=True, indent=2), encoding="utf-8")

    md_lines = []
    md_lines.append("# Validation Closure Report V1")
    md_lines.append("")
    md_lines.append(f"Generated at: {report['generatedAt']}")
    md_lines.append("")
    md_lines.append("## Daily Table")
    md_lines.append("")
    md_lines.append(f"- Ecarts ouverts: {daily_table['ecarts_ouverts']}")
    md_lines.append(f"- Ecarts traites: {daily_table['ecarts_traites']}")
    md_lines.append(f"- Bloquants restants: {daily_table['bloquants_restants']}")
    md_lines.append(f"- Dossiers concernes: {', '.join(daily_table['dossiers_concernes']) if daily_table['dossiers_concernes'] else '-'}")
    md_lines.append(f"- Actions humaines requises: {daily_table['actions_humaines_requises']}")
    md_lines.append(f"- Documents manquants: {daily_table['documents_manquants']}")
    md_lines.append(f"- Ouverts par priorite: {json.dumps(daily_table['open_by_priority'], ensure_ascii=True)}")
    md_lines.append(f"- Traites par priorite: {json.dumps(daily_table['treated_by_priority'], ensure_ascii=True)}")
    md_lines.append("")
    md_lines.append("## Remaining Human Actions")
    md_lines.append("")
    for item in human_required[:120]:
        md_lines.append(
            f"- {item['priority']} | {item['dossier']} | {item['champ']} | {item['niveau']} | {item['decision'].get('validationStatus')} | ref: {item['decision'].get('documentReference')}"
        )

    OUT_MD.write_text("\n".join(md_lines), encoding="utf-8")

    print(f"Report JSON: {OUT_JSON}")
    print(f"Report MD: {OUT_MD}")
    print(f"Open rows: {daily_table['ecarts_ouverts']}")
    print(f"Treated rows: {daily_table['ecarts_traites']}")


if __name__ == "__main__":
    main()
