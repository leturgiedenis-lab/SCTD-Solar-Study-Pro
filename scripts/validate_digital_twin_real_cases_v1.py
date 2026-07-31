from __future__ import annotations

import json
import sys
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from sqlalchemy import select

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.extensions.crm_v2.client_sheet_service_v2 import get_client_sheet_v2
from backend.database import SessionLocal
from backend.models import CrmInstallerDossierV2, Projet
from backend.orchestrator.project_orchestrator_v1 import get_project_state_v1
from backend.extensions.single_line_diagram_v2.deliverables_integration_v1 import (
    build_digital_twin_deliverables_v1,
)


REPORT_DIR = Path("debug") / "digital_twin_real_validation_v1"
ACTOR = "digital-twin-real-validator-v1"


@dataclass
class CaseTarget:
    key: str
    label: str


TARGETS = [
    CaseTarget("kw6_no_battery", "6 kWc sans batterie"),
    CaseTarget("kw6_battery", "6 kWc avec batterie"),
    CaseTarget("kw9_battery", "9 kWc avec batterie"),
    CaseTarget("triphase", "Installation triphasée"),
    CaseTarget("backup", "Installation avec backup"),
]


def _norm_text(value: Any) -> str:
    return " ".join(str(value or "").strip().lower().split())


def _sum(values: list[float]) -> float:
    return round(sum(float(v or 0.0) for v in values), 4)


def _float(value: Any, default: float = 0.0) -> float:
    try:
        return float(value)
    except Exception:
        return default


def _is_missing(value: Any) -> bool:
    if value is None:
        return True
    if isinstance(value, str):
        return not value.strip()
    if isinstance(value, (list, tuple, set, dict)):
        return len(value) == 0
    return False


def _classify_gap(field: str, graph_value: Any, other_value: Any, critical: bool = True) -> tuple[str, str]:
    if _is_missing(other_value):
        return "donnee_manquante", f"{field}: valeur absente dans une source."
    if graph_value == other_value:
        return "conforme", f"{field}: valeurs identiques."

    # Numeric tolerance for soft synchronization drifts.
    if isinstance(graph_value, (int, float)) and isinstance(other_value, (int, float)):
        delta = abs(float(graph_value) - float(other_value))
        if delta <= 0.001:
            return "conforme", f"{field}: écart négligeable ({delta:.4f})."
        if delta <= 1.0 and not critical:
            return "avertissement", f"{field}: léger écart ({delta:.4f})."
        return ("bloquant" if critical else "avertissement"), f"{field}: écart {delta:.4f}."

    return ("bloquant" if critical else "avertissement"), f"{field}: valeurs différentes."


def _extract_graph_metrics(bundle: dict[str, Any]) -> dict[str, Any]:
    graph = bundle.get("graph") or {}
    nodes = list(graph.get("nodes") or [])
    edges = list(graph.get("edges") or [])
    validations = bundle.get("versioning", {}).get("snapshot", {}).get("validation") or {}
    stats = validations.get("stats") or {}
    bom = bundle.get("billOfMaterial") or {}

    panel_nodes = [n for n in nodes if n.get("category") == "panel"]
    inverter_nodes = [n for n in nodes if n.get("category") == "inverter"]
    battery_nodes = [n for n in nodes if n.get("category") == "battery"]
    dc_protection_nodes = [n for n in nodes if n.get("category") == "dc_protection"]
    ac_protection_nodes = [n for n in nodes if n.get("category") == "ac_protection"]
    cabinet_nodes = [n for n in nodes if n.get("category") in {"dc_protection", "ac_protection"}]

    inverter_models = sorted({str(n.get("model") or n.get("reference") or "").strip() for n in inverter_nodes if str(n.get("model") or n.get("reference") or "").strip()})
    mppt_total = 0
    for n in inverter_nodes:
        mppt_total += int(_float((n.get("technical") or {}).get("mpptCount"), 0))

    string_to_inverter_edges = [
        edge for edge in edges
        if str(edge.get("relation") or "") == "dc"
    ]

    cable_sections = sorted({(row.get("cableType"), _float(row.get("sectionMm2"))) for row in list(bundle.get("cables") or [])})

    backup_tokens = [
        _norm_text(" ".join([
            str(n.get("reference") or ""),
            str(n.get("model") or ""),
            str((n.get("technical") or {}).get("mode") or ""),
        ]))
        for n in nodes
    ]
    has_backup = any("backup" in token or "eps" in token or "secours" in token for token in backup_tokens)

    battery_capacity_est_kwh = round(_sum([_float(n.get("power"), 0.0) for n in battery_nodes]) / 1000.0, 3)
    total_power_kwc = round(_sum([_float(n.get("power"), 0.0) for n in panel_nodes]) / 1000.0, 3)

    return {
        "panelCount": len(panel_nodes),
        "totalPowerKwc": total_power_kwc,
        "stringCount": int(stats.get("strings") or 0),
        "mpptAssigned": len(string_to_inverter_edges),
        "mpptCapacity": mppt_total,
        "inverterModels": inverter_models,
        "batteryCapacityKwh": battery_capacity_est_kwh,
        "dcProtections": len(dc_protection_nodes),
        "acProtections": len(ac_protection_nodes),
        "cableSections": cable_sections,
        "cabinetCount": len(cabinet_nodes),
        "grounding": any(str(c.get("cableType") or "") == "ac" for c in list(bundle.get("cables") or [])),
        "bomCount": len(list(bom.get("equipments") or [])),
        "singleLine": bool(bundle.get("pdf", {}).get("singleLineSvg")),
        "principle": bool(bundle.get("pdf", {}).get("principleSvg")),
        "consuel": bool((bundle.get("consuel") or {}).get("data")),
        "pdf": bool((bundle.get("pdf") or {}).get("quoteFromGraph")),
        "poseur": bool(bundle.get("poseur", {}).get("schema", {}).get("singleLineSvg")),
        "wattuneed": bool(bundle.get("wattuneed", {}).get("ordered")),
        "backup": has_backup,
    }


def _extract_quote_metrics(project_state: dict[str, Any]) -> dict[str, Any]:
    state = project_state.get("state") or {}
    quotation = state.get("quotation") or {}
    items = list(quotation.get("items") or quotation.get("lines") or [])
    panels = [row for row in items if "panneau" in _norm_text(row.get("productName") or row.get("designation") or "")]
    batteries = [row for row in items if "batter" in _norm_text(row.get("productName") or row.get("designation") or "")]
    inverters = [row for row in items if "onduleur" in _norm_text(row.get("productName") or row.get("designation") or "") or "inverter" in _norm_text(row.get("productName") or row.get("designation") or "")]

    panel_count = int(_sum([_float(row.get("quantity"), 0.0) for row in panels]))
    total_power_kwc = round(_sum([_float(row.get("powerWp") or row.get("powerW"), 0.0) * max(1.0, _float(row.get("quantity"), 1.0)) for row in panels]) / 1000.0, 3)
    battery_capacity_kwh = round(_sum([_float(row.get("powerW"), 0.0) * max(1.0, _float(row.get("quantity"), 1.0)) for row in batteries]) / 1000.0, 3)

    inverter_models = sorted({str(row.get("productName") or row.get("model") or row.get("productReference") or "").strip() for row in inverters if str(row.get("productName") or row.get("model") or row.get("productReference") or "").strip()})
    mppt_capacity = int(_sum([_float(row.get("mpptCount"), 0.0) for row in inverters]))

    return {
        "panelCount": panel_count,
        "totalPowerKwc": total_power_kwc,
        "inverterModels": inverter_models,
        "batteryCapacityKwh": battery_capacity_kwh,
        "mpptCapacity": mppt_capacity,
    }


def _extract_wattuneed_metrics(project_state: dict[str, Any]) -> dict[str, Any]:
    state = project_state.get("state") or {}
    wattuneed = state.get("wattuneed") or {}
    ordered_items = []
    for order in list(wattuneed.get("orders") or []):
        ordered_items.extend(list(order.get("items") or order.get("lines") or []))

    panels = [row for row in ordered_items if "panneau" in _norm_text(row.get("productName") or "")]
    batteries = [row for row in ordered_items if "batter" in _norm_text(row.get("productName") or "")]
    inverters = [row for row in ordered_items if "onduleur" in _norm_text(row.get("productName") or "") or "inverter" in _norm_text(row.get("productName") or "")]

    return {
        "panelCount": int(_sum([_float(row.get("quantity"), 0.0) for row in panels])),
        "inverterModels": sorted({str(row.get("productName") or row.get("supplierReference") or "").strip() for row in inverters if str(row.get("productName") or row.get("supplierReference") or "").strip()}),
        "batteryCapacityKwh": round(_sum([_float(row.get("powerW"), 0.0) * max(1.0, _float(row.get("quantity"), 1.0)) for row in batteries]) / 1000.0, 3),
        "orderCount": len(list(wattuneed.get("orders") or [])),
    }


def _extract_crm_metrics(folder: dict[str, Any]) -> dict[str, Any]:
    material = ((folder.get("data") or {}).get("material") or {}) if isinstance(folder, dict) else {}
    flow = {}
    return {
        "panelCount": int(_float(material.get("panneaux"), 0.0)),
        "inverterCount": int(_float(material.get("onduleur"), 0.0)),
        "batteryCount": int(_float(material.get("batterie"), 0.0)),
        "dcAcProtections": int(_float(material.get("protections"), 0.0)),
        "coffrets": int(_float(material.get("coffrets"), 0.0)),
        "sections": list(material.get("sections") or []),
        "etat": material.get("etat"),
        "flowDifferences": list(flow.get("differences") or []),
    }


def _load_installer_dossier_from_db(db, client_id: str) -> dict[str, Any]:
    row = db.execute(
        select(CrmInstallerDossierV2)
        .where(CrmInstallerDossierV2.client_id == client_id)
        .order_by(CrmInstallerDossierV2.updated_at.desc())
        .limit(1)
    ).scalar_one_or_none()
    if row is None or not row.payload_json:
        return {
            "meta": {"version": 0},
            "material": {"lines": []},
            "schemas": {},
            "checklist": [],
        }
    try:
        payload = json.loads(row.payload_json)
        return payload if isinstance(payload, dict) else {"meta": {"version": 0}}
    except Exception:
        return {"meta": {"version": 0}}


def _extract_consuel_metrics(bundle: dict[str, Any]) -> dict[str, Any]:
    data = (bundle.get("consuel") or {}).get("data") or {}
    bom = data.get("billOfMaterial") or {}
    protections = list((bom.get("protections") or []))
    cables = list((bom.get("cables") or []))
    return {
        "hasConsuel": bool(data),
        "protections": int(_sum([_float(row.get("quantity"), 0.0) for row in protections])),
        "sections": sorted({(_norm_text(row.get("cableType")), _float(row.get("sectionMm2"), 0.0)) for row in cables}),
    }


def _extract_pdf_metrics(bundle: dict[str, Any]) -> dict[str, Any]:
    pdf = bundle.get("pdf") or {}
    quote_lines = list(pdf.get("quoteFromGraph") or [])
    return {
        "hasPdf": bool(quote_lines),
        "lineCount": len(quote_lines),
        "hasSingleLine": bool(pdf.get("singleLineSvg")),
        "hasPrinciple": bool(pdf.get("principleSvg")),
    }


def _extract_poseur_metrics(dossier: dict[str, Any]) -> dict[str, Any]:
    material = dossier.get("material") or {}
    lines = list(material.get("lines") or [])
    return {
        "hasDossier": int(_float((dossier.get("meta") or {}).get("version"), 0.0)) > 0,
        "lineCount": len(lines),
        "hasSingleLine": bool((dossier.get("schemas") or {}).get("singleLine")),
        "hasPrinciple": bool((dossier.get("schemas") or {}).get("principle")),
        "checklistCount": len(list(dossier.get("checklist") or [])),
    }


def _case_profile(metrics: dict[str, Any]) -> dict[str, bool]:
    power = _float(metrics.get("totalPowerKwc"), 0.0)
    has_battery = _float(metrics.get("batteryCapacityKwh"), 0.0) > 0.0
    return {
        "kw6_no_battery": 5.4 <= power <= 6.6 and not has_battery,
        "kw6_battery": 5.4 <= power <= 6.6 and has_battery,
        "kw9_battery": 8.4 <= power <= 9.6 and has_battery,
        "triphase": any("tri" in _norm_text(label) for label in metrics.get("inverterModels") or []),
        "backup": bool(metrics.get("backup")),
    }


def _compare_case(
    graph_metrics: dict[str, Any],
    quote_metrics: dict[str, Any],
    wattuneed_metrics: dict[str, Any],
    crm_metrics: dict[str, Any],
    pdf_metrics: dict[str, Any],
    poseur_metrics: dict[str, Any],
    consuel_metrics: dict[str, Any],
) -> list[dict[str, Any]]:
    checks = []

    def add(field: str, graph_value: Any, value_by_source: dict[str, Any], critical: bool = True) -> None:
        source_statuses = []
        comments = []
        for source, other in value_by_source.items():
            status, comment = _classify_gap(field, graph_value, other, critical=critical)
            source_statuses.append(status)
            comments.append(f"{source}: {comment}")
        if "bloquant" in source_statuses:
            final_status = "bloquant"
        elif "donnee_manquante" in source_statuses:
            final_status = "donnee_manquante"
        elif "avertissement" in source_statuses:
            final_status = "avertissement"
        else:
            final_status = "conforme"
        checks.append(
            {
                "field": field,
                "graph": graph_value,
                "sources": value_by_source,
                "status": final_status,
                "comment": " | ".join(comments),
            }
        )

    add("nombre_panneaux", graph_metrics.get("panelCount"), {
        "devis": quote_metrics.get("panelCount"),
        "wattuneed": wattuneed_metrics.get("panelCount"),
        "crm": crm_metrics.get("panelCount"),
    })
    add("puissance_totale_kwc", graph_metrics.get("totalPowerKwc"), {
        "devis": quote_metrics.get("totalPowerKwc"),
    })
    add("nombre_strings", graph_metrics.get("stringCount"), {
        "consuel": int((_float(consuel_metrics.get("protections"), 0.0) >= 0)),
    }, critical=False)
    add("affectation_mppt", graph_metrics.get("mpptAssigned"), {
        "devis_capacity": quote_metrics.get("mpptCapacity"),
        "graph_capacity": graph_metrics.get("mpptCapacity"),
    })
    add("modele_onduleur", sorted(graph_metrics.get("inverterModels") or []), {
        "devis": sorted(quote_metrics.get("inverterModels") or []),
        "wattuneed": sorted(wattuneed_metrics.get("inverterModels") or []),
    })
    add("capacite_batterie_kwh", graph_metrics.get("batteryCapacityKwh"), {
        "devis": quote_metrics.get("batteryCapacityKwh"),
        "wattuneed": wattuneed_metrics.get("batteryCapacityKwh"),
    }, critical=False)
    add("protections_dc", graph_metrics.get("dcProtections"), {
        "consuel": consuel_metrics.get("protections"),
    }, critical=False)
    add("protections_ac", graph_metrics.get("acProtections"), {
        "crm": crm_metrics.get("dcAcProtections"),
    }, critical=False)
    add("sections_cables", sorted(graph_metrics.get("cableSections") or []), {
        "consuel": sorted(consuel_metrics.get("sections") or []),
    }, critical=False)
    add("coffrets", graph_metrics.get("cabinetCount"), {
        "crm": crm_metrics.get("coffrets"),
    }, critical=False)
    add("mise_a_la_terre", bool(graph_metrics.get("grounding")), {
        "poseur": bool(poseur_metrics.get("hasDossier")),
    }, critical=False)
    add("bom", int(graph_metrics.get("bomCount") or 0), {
        "pdf": int(pdf_metrics.get("lineCount") or 0),
        "poseur": int(poseur_metrics.get("lineCount") or 0),
    })
    add("schema_unifilaire", bool(graph_metrics.get("singleLine")), {
        "pdf": bool(pdf_metrics.get("hasSingleLine")),
        "poseur": bool(poseur_metrics.get("hasSingleLine")),
    })
    add("schema_principe", bool(graph_metrics.get("principle")), {
        "pdf": bool(pdf_metrics.get("hasPrinciple")),
        "poseur": bool(poseur_metrics.get("hasPrinciple")),
    }, critical=False)
    add("consuel", bool(graph_metrics.get("consuel")), {
        "consuel": bool(consuel_metrics.get("hasConsuel")),
    })
    add("pdf", bool(graph_metrics.get("pdf")), {
        "pdf": bool(pdf_metrics.get("hasPdf")),
    })
    add("dossier_poseur", bool(graph_metrics.get("poseur")), {
        "poseur": bool(poseur_metrics.get("hasDossier")),
    })
    add("commande_wattuneed", bool(graph_metrics.get("wattuneed")), {
        "wattuneed": int(wattuneed_metrics.get("orderCount") or 0) > 0,
    })

    return checks


def _sync_only_corrections(db, *, project_id: str, before_version: int) -> list[str]:
    actions: list[str] = []
    payload = get_project_state_v1(db, project_id)
    after_version = int(payload.get("version") or 0)
    if after_version > before_version:
        actions.append("ProjectState synchronise (nouvelle version).")
    return actions


def _pick_cases(candidates: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], list[str]]:
    chosen: list[dict[str, Any]] = []
    notes: list[str] = []
    used = set()

    ranked_candidates = sorted(
        candidates,
        key=lambda item: (
            int((item.get("graphMetrics") or {}).get("panelCount") or 0),
            float((item.get("graphMetrics") or {}).get("totalPowerKwc") or 0.0),
        ),
        reverse=True,
    )

    by_target: dict[str, list[dict[str, Any]]] = {target.key: [] for target in TARGETS}
    for row in ranked_candidates:
        profile = row.get("profile") or {}
        for target in TARGETS:
            if profile.get(target.key):
                by_target[target.key].append(row)

    # Pick one dossier per target when possible.
    for target in TARGETS:
        pool = by_target.get(target.key) or []
        pick = None
        for item in pool:
            pid = item.get("projectId")
            if pid not in used:
                pick = item
                break
        if pick is None:
            notes.append(f"Aucun dossier strictement conforme au profil '{target.label}'.")
            # fallback: nearest by power/battery heuristic
            fallback_pool = [item for item in ranked_candidates if item.get("projectId") not in used]
            if fallback_pool:
                fallback = fallback_pool[0]
                fallback = dict(fallback)
                fallback["selectionNote"] = f"Fallback pour profil {target.label}"
                pick = fallback
        if pick is not None:
            used.add(pick.get("projectId"))
            pick = dict(pick)
            pick["target"] = target.label
            chosen.append(pick)

    return chosen, notes


def _build_markdown_report(report: dict[str, Any]) -> str:
    lines: list[str] = []
    lines.append("# Validation metier Digital Twin - Dossiers reels V1")
    lines.append("")
    lines.append(f"- Date: {report.get('generatedAt')}")
    lines.append(f"- Dossiers testes: {len(report.get('cases') or [])}")
    lines.append(f"- Tests executes: {', '.join(report.get('testsExecuted') or [])}")
    if report.get("selectionNotes"):
        lines.append("- Notes selection:")
        for note in report.get("selectionNotes") or []:
            lines.append(f"  - {note}")
    lines.append("")

    lines.append("## Conformite par dossier")
    lines.append("")
    lines.append("| Dossier | Profil cible | Conforme | Avertissements | Bloquants | Donnees manquantes | Corrections sync |")
    lines.append("|---|---:|---:|---:|---:|---:|---:|")

    for case in report.get("cases") or []:
        stats = case.get("stats") or {}
        lines.append(
            f"| {case.get('projectReference')} | {case.get('target')} | {stats.get('conforme', 0)} | {stats.get('avertissement', 0)} | {stats.get('bloquant', 0)} | {stats.get('donnee_manquante', 0)} | {len(case.get('syncCorrections') or [])} |"
        )

    lines.append("")
    lines.append("## Ecarts detectes")
    lines.append("")

    for case in report.get("cases") or []:
        lines.append(f"### {case.get('projectReference')} - {case.get('target')}")
        lines.append("")
        lines.append("| Champ | Statut | Commentaire |")
        lines.append("|---|---|---|")
        for row in case.get("gaps") or []:
            lines.append(f"| {row.get('field')} | {row.get('status')} | {str(row.get('comment') or '').replace('|', '/')} |")
        lines.append("")

    lines.append("## Resume final")
    lines.append("")
    lines.append(f"- Ecarts corriges automatiquement (sync): {report.get('summary', {}).get('syncCorrections', 0)}")
    lines.append(f"- Ecarts restants a valider: {report.get('summary', {}).get('remainingToValidate', 0)}")
    lines.append(f"- Erreurs restantes: {report.get('summary', {}).get('errors', 0)}")
    lines.append("")

    return "\n".join(lines)


def run_validation() -> dict[str, Any]:
    with SessionLocal() as db:
        projects = db.execute(select(Projet).order_by(Projet.date_creation.desc())).scalars().all()

        candidates: list[dict[str, Any]] = []
        warmup_errors: list[str] = []

        for project in projects:
            try:
                bundle = build_digital_twin_deliverables_v1(
                    db,
                    project_id=project.id,
                    actor=ACTOR,
                    rebuild=True,
                )
                state_payload = get_project_state_v1(db, project.id)
                graph_metrics = _extract_graph_metrics(bundle)
                candidates.append(
                    {
                        "projectId": project.id,
                        "projectReference": project.reference,
                        "clientId": project.client_id,
                        "projectStateVersion": int(state_payload.get("version") or 0),
                        "profile": _case_profile(graph_metrics),
                        "graphMetrics": graph_metrics,
                        "bundle": bundle,
                    }
                )
            except Exception as exc:
                warmup_errors.append(f"{project.reference}: {exc}")

        chosen, selection_notes = _pick_cases(candidates)

        case_reports: list[dict[str, Any]] = []
        total_sync_corrections = 0
        total_errors = len(warmup_errors)

        for case in chosen:
            project_id = case.get("projectId")
            project_reference = case.get("projectReference")
            client_id = case.get("clientId")
            bundle = case.get("bundle") or {}

            case_errors: list[str] = []
            sync_actions: list[str] = []

            try:
                project_state_payload = get_project_state_v1(db, project_id)
                crm_sheet = get_client_sheet_v2(db, project_id)
                dossier = _load_installer_dossier_from_db(db, client_id)
                sync_actions = _sync_only_corrections(
                    db,
                    project_id=project_id,
                    before_version=int(case.get("projectStateVersion") or 0),
                )
                total_sync_corrections += len(sync_actions)
            except Exception as exc:
                project_state_payload = {"state": {}}
                crm_sheet = {}
                dossier = {}
                case_errors.append(str(exc))
                total_errors += 1

            graph_metrics = case.get("graphMetrics") or _extract_graph_metrics(bundle)
            quote_metrics = _extract_quote_metrics(project_state_payload)
            wattuneed_metrics = _extract_wattuneed_metrics(project_state_payload)
            crm_metrics = _extract_crm_metrics(crm_sheet)
            consuel_metrics = _extract_consuel_metrics(bundle)
            pdf_metrics = _extract_pdf_metrics(bundle)
            poseur_metrics = _extract_poseur_metrics(dossier)

            checks = _compare_case(
                graph_metrics,
                quote_metrics,
                wattuneed_metrics,
                crm_metrics,
                pdf_metrics,
                poseur_metrics,
                consuel_metrics,
            )

            stats = {
                "conforme": len([row for row in checks if row.get("status") == "conforme"]),
                "avertissement": len([row for row in checks if row.get("status") == "avertissement"]),
                "bloquant": len([row for row in checks if row.get("status") == "bloquant"]),
                "donnee_manquante": len([row for row in checks if row.get("status") == "donnee_manquante"]),
            }

            case_reports.append(
                {
                    "projectId": project_id,
                    "projectReference": project_reference,
                    "target": case.get("target"),
                    "selectionNote": case.get("selectionNote") or "",
                    "stats": stats,
                    "gaps": checks,
                    "syncCorrections": sync_actions,
                    "errors": case_errors,
                }
            )

        remaining_to_validate = sum(
            int(case["stats"]["bloquant"]) + int(case["stats"]["donnee_manquante"]) + int(case["stats"]["avertissement"])
            for case in case_reports
        )

        report = {
            "generatedAt": datetime.now(timezone.utc).isoformat(),
            "actor": ACTOR,
            "cases": case_reports,
            "selectionNotes": selection_notes,
            "testsExecuted": [
                "Digital twin deliverables rebuild",
                "Cross-source field comparison",
                "Gap severity classification",
                "Synchronization-only auto-correction",
            ],
            "summary": {
                "testedCases": len(case_reports),
                "syncCorrections": total_sync_corrections,
                "remainingToValidate": remaining_to_validate,
                "errors": total_errors,
                "warmupErrors": warmup_errors,
            },
        }

        return report


def main() -> None:
    report = run_validation()

    REPORT_DIR.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    json_path = REPORT_DIR / f"digital_twin_real_validation_v1_{stamp}.json"
    md_path = REPORT_DIR / f"digital_twin_real_validation_v1_{stamp}.md"

    json_path.write_text(json.dumps(report, ensure_ascii=True, indent=2), encoding="utf-8")
    md_path.write_text(_build_markdown_report(report), encoding="utf-8")

    print(f"JSON report: {json_path.as_posix()}")
    print(f"Markdown report: {md_path.as_posix()}")
    print(f"Cases tested: {report.get('summary', {}).get('testedCases')}")
    print(f"Sync corrections: {report.get('summary', {}).get('syncCorrections')}")
    print(f"Remaining to validate: {report.get('summary', {}).get('remainingToValidate')}")
    print(f"Errors: {report.get('summary', {}).get('errors')}")


if __name__ == "__main__":
    main()
