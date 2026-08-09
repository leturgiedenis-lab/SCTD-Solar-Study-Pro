from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy.orm import Session

from backend.extensions.single_line_diagram_v2.ai_v2 import SingleLineDiagramAiEngineV2
from backend.extensions.single_line_diagram_v2.cable_engine_v2 import CableEngineV2
from backend.extensions.single_line_diagram_v2.consistency_v2 import ConsistencyEngineV2
from backend.extensions.single_line_diagram_v2.context_v2 import build_single_line_context_v2
from backend.extensions.single_line_diagram_v2.digital_twin_model_v1 import build_digital_twin_business_audit_v1, build_digital_twin_lineage_v1, build_digital_twin_model_v1
from backend.extensions.single_line_diagram_v2.electrical_core_v1 import (
    BillOfMaterial,
    CableEngine,
    ConsuelExport,
    ElectricalGraph,
    ElectricalProject,
    ElectricalTopology,
    ElectricalValidator,
    PrincipleRenderer,
    ProtectionEngine,
    SingleLineRenderer,
)
from backend.extensions.single_line_diagram_v2.engine_v2 import SingleLineDiagramEngineV2
from backend.extensions.single_line_diagram_v2.equipment_mapper_v2 import SingleLineDiagramEquipmentMapperV2
from backend.extensions.single_line_diagram_v2.export_v2 import SingleLineDiagramExportV2
from backend.extensions.single_line_diagram_v2.layout_engine_v2 import LayoutEngineV2
from backend.extensions.single_line_diagram_v2.renderer_v2 import SingleLineDiagramRendererV2
from backend.extensions.single_line_diagram_v2.rules_v2 import SingleLineDiagramRulesV2
from backend.extensions.single_line_diagram_v2.symbol_engine_v2 import SymbolEngineV2
from backend.extensions.single_line_diagram_v2.validator_v2 import SingleLineDiagramValidatorV2
from backend.extensions.single_line_diagram_v2.version_v2 import VersionEngineV2
from backend.orchestrator.project_orchestrator_v1 import apply_project_state_patch_v1, get_project_state_v1


def _edge_to_dict(edge: Any) -> dict[str, Any]:
    if isinstance(edge, dict):
        return {
            "source": edge.get("source"),
            "destination": edge.get("destination"),
            "relation": edge.get("relation"),
        }
    return {
        "source": getattr(edge, "source", None),
        "destination": getattr(edge, "destination", None),
        "relation": getattr(edge, "relation", None),
    }


def _build_stack() -> tuple[SingleLineDiagramEngineV2, SingleLineDiagramRendererV2, SingleLineDiagramExportV2, ConsistencyEngineV2, VersionEngineV2, SingleLineDiagramAiEngineV2]:
    rules = SingleLineDiagramRulesV2()
    mapper = SingleLineDiagramEquipmentMapperV2(rules)
    layout_engine = LayoutEngineV2(rules)
    cable_engine = CableEngineV2(rules)
    validator = SingleLineDiagramValidatorV2()
    engine = SingleLineDiagramEngineV2(
        rules=rules,
        mapper=mapper,
        layout_engine=layout_engine,
        cable_engine=cable_engine,
        validator=validator,
    )
    renderer = SingleLineDiagramRendererV2(symbol_engine=SymbolEngineV2())
    return engine, renderer, SingleLineDiagramExportV2(), ConsistencyEngineV2(), VersionEngineV2(), SingleLineDiagramAiEngineV2()


def build_digital_twin_electrical_v1(
    db: Session,
    *,
    project_id: str,
    actor: str,
    rebuild: bool,
) -> dict[str, Any]:
    payload = get_project_state_v1(db, project_id)
    context = build_single_line_context_v2(payload)
    state = payload.get("state") if isinstance(payload.get("state"), dict) else {}

    dossier_type = "technique"
    if isinstance(state.get("documentProfile"), dict):
        candidate = str((state.get("documentProfile") or {}).get("dossierType") or "").strip().lower()
        if candidate:
            dossier_type = candidate
    if isinstance(state.get("deliverable"), dict):
        candidate = str((state.get("deliverable") or {}).get("target") or "").strip().lower()
        if candidate:
            dossier_type = candidate
    if isinstance(state.get("singleLinePreferences"), dict):
        candidate = str((state.get("singleLinePreferences") or {}).get("schemaVariant") or "").strip().lower()
        if candidate:
            dossier_type = candidate

    engine, _, export_engine, consistency_engine, version_engine, _ = _build_stack()
    computed = engine.build(context)

    graph_nodes = computed["graph"]["nodes"] or []
    graph_edges = computed["graph"]["edges"] or []
    layout_rows = computed.get("layout") or []

    project = ElectricalProject(
        project_id=context.project_id,
        project_reference=context.project_reference,
        state_version=context.state_version,
        source_signature=context.source_signature(),
    )
    graph = ElectricalGraph(
        project=project,
        nodes=[type("Node", (), row)() for row in graph_nodes],
        edges=[type("Edge", (), row)() for row in graph_edges],
    )
    layout = [type("Layout", (), row)() for row in layout_rows]

    rules = SingleLineDiagramRulesV2()
    topology_engine = ElectricalTopology(rules)
    topology = topology_engine.build(graph)

    cable_engine = CableEngine(rules)
    cables = cable_engine.build(graph, layout)

    protection_engine = ProtectionEngine()
    protections = protection_engine.build(graph, cables)

    validator = ElectricalValidator()
    validation = validator.validate(graph, protections)

    single_renderer = SingleLineRenderer()
    principle_renderer = PrincipleRenderer()
    bom_engine = BillOfMaterial()
    consuel_engine = ConsuelExport()

    bom = bom_engine.build(graph, cables, protections)
    consuel = consuel_engine.export(
        graph=graph,
        topology=topology,
        validation=validation,
        bill_of_material=bom,
    )
    business_audit = build_digital_twin_business_audit_v1(
        context=context,
        state=state,
        graph_nodes=graph.nodes,
        graph_edges=graph.edges,
        cables=cables,
        protections=protections,
        validation=validation,
    )
    digital_twin_model = build_digital_twin_model_v1(
        context=context,
        state=state,
        graph_nodes=graph.nodes,
        graph_edges=graph.edges,
        cables=cables,
        protections=protections,
        validation=validation,
    )
    render_model = {
        "meta": {
            "status": "A VERIFIER" if str(state.get("digitalTwinElectricalV1", {}).get("review", {}).get("status") or "").strip().upper() != "VALIDATED_SCTD" else "VALIDE PAR SCTD",
            "architecture": "AUTOCONSOMMATION AVEC BATTERIE" if bool((validation.get("stats") or {}).get("batteries")) else "AUTOCONSOMMATION SANS BATTERIE",
            "phaseType": "Triphase" if any("tri" in str((node.technical or {}).get("phaseType") or "").lower() for node in graph.nodes if node.category == "inverter") else "Monophase",
            "battery": "Presente" if bool((validation.get("stats") or {}).get("batteries")) else "Absente",
            "backup": "A confirmer",
            "installedPower": f"{round(sum(float(node.power or 0.0) for node in graph.nodes if node.category == 'panel') / 1000.0, 2)} kWc",
            "quoteReference": context.project_reference,
            "date": datetime.now(timezone.utc).strftime("%d/%m/%Y"),
            "version": f"V{int((validation.get('stats') or {}).get('nodes') or 1)}",
            "index": "A",
            "client": context.client_name if hasattr(context, "client_name") else "A confirmer",
            "siteAddress": context.site_address if hasattr(context, "site_address") else "A confirmer",
            "mode": "Autoconsommation avec injection",
            "gridMode": "Reseau public",
            "injectionMode": "Injection possible",
            "dossierType": dossier_type,
            "schemaVariant": "client" if dossier_type in {"client", "commercial", "devis"} else "technique",
            "author": "SCTD",
            "revision": "A",
            "digitalTwinVersion": f"V{int(context.state_version or 1)}",
            "rendererVersion": "single_line_diagram_v2",
            "schemaVersion": "schema_v3",
        },
        "technical": digital_twin_model,
        "audit": business_audit,
        "traceability": [
            {
                "element": "Panneaux",
                "devis": context.project_reference,
                "produit": (business_audit.get("exactPanelProduct") or {}).get("model") if isinstance(business_audit.get("exactPanelProduct"), dict) else "A confirmer",
                "calepinage": len(digital_twin_model.get("modules") or []),
                "digitalTwin": len(digital_twin_model.get("modules") or []),
                "value": len(digital_twin_model.get("modules") or []),
                "status": "A VERIFIER",
            },
            {
                "element": "Onduleur",
                "devis": context.project_reference,
                "produit": (business_audit.get("exactInverterProduct") or {}).get("model") if isinstance(business_audit.get("exactInverterProduct"), dict) else "A confirmer",
                "calepinage": (business_audit.get("derivedElectricalDesign") or {}).get("mpptCount") if isinstance(business_audit.get("derivedElectricalDesign"), dict) else "A confirmer",
                "digitalTwin": (business_audit.get("derivedElectricalDesign") or {}).get("mpptCount") if isinstance(business_audit.get("derivedElectricalDesign"), dict) else "A confirmer",
                "value": (business_audit.get("exactInverterProduct") or {}).get("model") if isinstance(business_audit.get("exactInverterProduct"), dict) else "A confirmer",
                "status": "A VERIFIER",
            },
        ],
    }

    review_status = ""
    if isinstance(state.get("digitalTwinElectricalV1"), dict):
        review = state.get("digitalTwinElectricalV1", {}).get("review")
        if isinstance(review, dict):
            review_status = str(review.get("status") or "").strip().upper()

    if review_status == "VALIDATED_SCTD":
        schema_status = "VALIDE PAR SCTD"
    elif review_status == "LOCKED":
        schema_status = "VERROUILLE"
    else:
        schema_status = "A VERIFIER"

    svg_markup = single_renderer.render(
        project_reference=context.project_reference,
        graph=graph,
        layout=layout,
        cables=cables,
        model=render_model,
        metadata={
            "status": schema_status,
            "dossierType": dossier_type,
            "schemaVariant": "client" if dossier_type in {"client", "commercial", "devis"} else "technique",
            "author": "SCTD",
            "revision": "A",
            "digitalTwinVersion": f"V{int(context.state_version or 1)}",
            "rendererVersion": "single_line_diagram_v2",
            "schemaVersion": "schema_v3",
        },
    )
    principle_svg = principle_renderer.render(project_reference=context.project_reference, graph=graph)
    exports = export_engine.export_all(
        svg_markup,
        principle_svg=principle_svg,
        consuel=consuel,
        bill_of_material=bom,
    )

    consistency = consistency_engine.compare(
        context,
        graph.nodes,
    )
    lineage = build_digital_twin_lineage_v1()
    schema_blocked = bool(business_audit.get("blockingErrors"))

    existing = version_engine.extract_existing(payload.get("state", {}))
    patch, changed = version_engine.build_patch(
        existing,
        source_signature=context.source_signature(),
        snapshot={
            "graph": {
                "nodes": graph_nodes,
                "edges": [_edge_to_dict(edge) for edge in graph.edges],
            },
            "validation": validation,
            "topology": topology,
            "protections": [item.__dict__ for item in protections],
            "billOfMaterial": bom,
            "consuel": consuel.get("data") if isinstance(consuel, dict) else {},
            "consistency": consistency,
            "digitalTwinModelV1": digital_twin_model,
            "businessAuditV1": business_audit,
            "lineage": lineage,
        },
        actor=actor,
    )

    if rebuild or changed:
        apply_project_state_patch_v1(
            db,
            project_id=project_id,
            source_module="single_line_diagram_v2",
            event_type="single-line-v2.rebuilt",
            actor=actor,
            changes=patch,
            payload={"rebuild": rebuild, "changed": changed},
        )

    twin_state = patch.get(version_engine.storage_key, {})
    active_version = int(twin_state.get("activeVersion") or 0)

    conformity = {
        "missingEquipments": consistency.get("missingInGraph", []),
        "unknownEquipments": consistency.get("unknownInGraph", []),
        "compatibilityWarnings": validation.get("warnings", []),
        "alerts": validation.get("errors", []),
        "version": active_version,
    }

    if schema_blocked:
        return {
            "projectId": payload.get("projectId"),
            "projectReference": payload.get("projectReference"),
            "stateVersion": payload.get("version"),
            "digitalTwinVersion": active_version,
            "sourceSignature": context.source_signature(),
            "graph": {
                "nodes": graph_nodes,
                "edges": [_edge_to_dict(edge) for edge in graph.edges],
            },
            "topology": topology,
            "layout": layout_rows,
            "cables": [item.__dict__ for item in cables],
            "protections": [item.__dict__ for item in protections],
            "validation": validation,
            "billOfMaterial": bom,
            "consuel": consuel,
            "consistency": consistency,
            "diagnostics": computed.get("diagnostics") or {},
            "digitalTwinModel": digital_twin_model,
            "businessAudit": business_audit,
            "dataLineage": lineage,
            "conformityReport": conformity,
            "schemaBlocked": True,
            "schemaStatus": "BLOQUE",
            "schemaBlockReasons": business_audit.get("blockingErrors") or [],
            "svg": "",
            "principleSvg": "",
            "exports": {},
        }

    return {
        "projectId": payload.get("projectId"),
        "projectReference": payload.get("projectReference"),
        "stateVersion": payload.get("version"),
        "digitalTwinVersion": active_version,
        "sourceSignature": context.source_signature(),
        "graph": {
            "nodes": graph_nodes,
            "edges": [_edge_to_dict(edge) for edge in graph.edges],
        },
        "topology": topology,
        "layout": layout_rows,
        "cables": [item.__dict__ for item in cables],
        "protections": [item.__dict__ for item in protections],
        "validation": validation,
        "billOfMaterial": bom,
        "consuel": consuel,
        "consistency": consistency,
        "diagnostics": computed.get("diagnostics") or {},
        "digitalTwinModel": digital_twin_model,
        "businessAudit": business_audit,
        "dataLineage": lineage,
        "conformityReport": conformity,
        "schemaBlocked": False,
        "schemaStatus": "OK",
        "svg": svg_markup,
        "principleSvg": principle_svg,
        "exports": exports,
    }


def get_digital_twin_equipment_v1(db: Session, *, project_id: str, equipment_id: str, actor: str) -> dict[str, Any]:
    twin = build_digital_twin_electrical_v1(db, project_id=project_id, actor=actor, rebuild=False)
    for node in twin.get("graph", {}).get("nodes", []):
        if str(node.get("uuid")) == str(equipment_id):
            return {
                "projectId": project_id,
                "equipment": node,
                "links": {
                    "quote": node.get("quoteLink"),
                    "wattuneed": node.get("wattuneedLink"),
                    "installer": node.get("installerLink"),
                    "documentation": node.get("documentation") or [],
                    "history": node.get("history") or [],
                    "photos": node.get("photos") or [],
                },
            }
    raise LookupError("Equipement introuvable dans le graphe.")


def explain_digital_twin_v1(
    db: Session,
    *,
    project_id: str,
    equipment_id: str,
    question: str,
    actor: str,
) -> dict[str, Any]:
    twin = build_digital_twin_electrical_v1(db, project_id=project_id, actor=actor, rebuild=False)
    node = None
    for item in twin.get("graph", {}).get("nodes", []):
        if str(item.get("uuid")) == str(equipment_id):
            node = type("Node", (), item)()
            break

    _, _, _, _, _, ai_engine = _build_stack()
    explanation = ai_engine.explain(question=question, node=node, validation=twin.get("validation", {}))
    return {
        "projectId": project_id,
        "equipmentId": equipment_id,
        "question": question,
        **explanation,
    }


def patch_digital_twin_overrides_v1(
    db: Session,
    *,
    project_id: str,
    actor: str,
    overrides: dict[str, Any],
) -> dict[str, Any]:
    state = get_project_state_v1(db, project_id).get("state", {})
    version_engine = VersionEngineV2()
    existing = version_engine.extract_existing(state)
    existing["manualOverrides"] = overrides if isinstance(overrides, dict) else {}

    patch = {version_engine.storage_key: existing}
    result = apply_project_state_patch_v1(
        db,
        project_id=project_id,
        source_module="single_line_diagram_v2",
        event_type="single-line-v2.overrides.updated",
        actor=actor,
        changes=patch,
        payload={"overrideKeys": list(existing["manualOverrides"].keys())},
    )
    return {
        "projectId": result["projectId"],
        "version": result["version"],
        "overrideKeys": list(existing["manualOverrides"].keys()),
    }
