from __future__ import annotations

import base64
import math
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any
from uuid import NAMESPACE_URL, uuid5

from backend.extensions.single_line_diagram_v2.models_v2 import CableV2, EquipmentEdgeV2, EquipmentNodeV2, LayoutNodeV2
from backend.extensions.single_line_diagram_v2.renderer_v2 import SingleLineDiagramRendererV2
from backend.extensions.single_line_diagram_v2.rules_v2 import SingleLineDiagramRulesV2
from backend.extensions.single_line_diagram_v2.symbol_engine_v2 import SymbolEngineV2


@dataclass
class ElectricalProject:
    project_id: str
    project_reference: str
    state_version: int
    source_signature: str


@dataclass
class ElectricalGraph:
    project: ElectricalProject
    nodes: list[EquipmentNodeV2]
    edges: list[EquipmentEdgeV2] = field(default_factory=list)


class ElectricalTopology:
    def __init__(self, rules: SingleLineDiagramRulesV2) -> None:
        self.rules = rules

    def _relation(self, left: str, right: str) -> str:
        if "battery" in {left, right}:
            return "battery"
        if right in {"panel", "string", "dc_protection", "inverter"}:
            return "dc"
        return "ac"

    def build(self, graph: ElectricalGraph) -> dict[str, Any]:
        order = self.rules.topology_order
        by_category: dict[str, list[EquipmentNodeV2]] = defaultdict(list)
        for node in graph.nodes:
            by_category[node.category].append(node)

        if not graph.edges:
            present_order = [category for category in order if by_category.get(category)]
            for left, right in zip(present_order, present_order[1:]):
                sources = by_category.get(left, [])
                targets = by_category.get(right, [])
                if not sources or not targets:
                    continue
                for index, source in enumerate(sources):
                    destination = targets[min(index, len(targets) - 1)]
                    graph.edges.append(
                        EquipmentEdgeV2(
                            source=source.uuid,
                            destination=destination.uuid,
                            relation=self._relation(left, right),
                        )
                    )

        # Fallback for quote-only systems without explicit string or protections.
        if not graph.edges:
            panels = by_category.get("panel", [])
            inverters = by_category.get("inverter", [])
            for index, panel in enumerate(panels):
                if not inverters:
                    break
                target = inverters[min(index, len(inverters) - 1)]
                graph.edges.append(EquipmentEdgeV2(source=panel.uuid, destination=target.uuid, relation="dc"))

        return {
            "lanes": {key: [node.uuid for node in value] for key, value in by_category.items()},
            "edgeCount": len(graph.edges),
            "order": order,
        }


class CableEngine:
    _SECTION_STEPS = [
        (16.0, 2.5),
        (25.0, 4.0),
        (32.0, 6.0),
        (50.0, 10.0),
        (80.0, 16.0),
        (125.0, 25.0),
        (160.0, 35.0),
        (200.0, 50.0),
    ]

    def __init__(self, rules: SingleLineDiagramRulesV2) -> None:
        self.rules = rules

    def _distance(self, a: LayoutNodeV2, b: LayoutNodeV2) -> float:
        ax = a.x + a.width / 2
        ay = a.y + a.height / 2
        bx = b.x + b.width / 2
        by = b.y + b.height / 2
        return math.sqrt((bx - ax) ** 2 + (by - ay) ** 2)

    def _relation_defaults(self, relation: str) -> tuple[str, float]:
        sections = self.rules.default_sections
        rel = str(relation or "").lower()
        if "dc" in rel:
            return "dc", float(sections.get("dc", 6.0))
        if "battery" in rel:
            return "battery", float(sections.get("battery", 25.0))
        return "ac", float(sections.get("ac", 10.0))

    def _node_power(self, node: EquipmentNodeV2 | None) -> float:
        try:
            return float(node.power or 0.0) if node else 0.0
        except Exception:
            return 0.0

    def _phase_type(self, node: EquipmentNodeV2 | None) -> str:
        if not node:
            return ""
        return str(node.technical.get("phaseType") or "").strip().lower()

    def _nominal_current_a(self, relation: str, source: EquipmentNodeV2 | None, destination: EquipmentNodeV2 | None) -> float:
        power_w = max(self._node_power(source), self._node_power(destination))
        if power_w <= 0:
            return 10.0
        rel = str(relation or "").lower()
        if "battery" in rel:
            return max(5.0, power_w / 48.0)
        if "dc" in rel:
            return max(5.0, power_w / 600.0)
        phase = self._phase_type(source) or self._phase_type(destination)
        if "tri" in phase:
            return max(5.0, power_w / (math.sqrt(3.0) * 400.0))
        return max(5.0, power_w / 230.0)

    def _section_for_current(self, current_a: float, default_section: float) -> float:
        required = float(default_section)
        for limit_a, section in self._SECTION_STEPS:
            if current_a <= limit_a:
                required = max(required, section)
                break
        else:
            required = max(required, 70.0)
        return float(required)

    def build(self, graph: ElectricalGraph, layout: list[LayoutNodeV2]) -> list[CableV2]:
        positions = {item.uuid: item for item in layout}
        by_id = {node.uuid: node for node in graph.nodes}
        cables: list[CableV2] = []
        for index, edge in enumerate(graph.edges, start=1):
            src_pos = positions.get(edge.source)
            dst_pos = positions.get(edge.destination)
            if not src_pos or not dst_pos:
                continue
            cable_type, default_section = self._relation_defaults(edge.relation)
            current = self._nominal_current_a(edge.relation, by_id.get(edge.source), by_id.get(edge.destination))
            section = self._section_for_current(current, default_section)
            length = self._distance(src_pos, dst_pos) / 50.0
            cables.append(
                CableV2(
                    origin=edge.source,
                    destination=edge.destination,
                    sectionMm2=round(section, 2),
                    cableType=cable_type,
                    estimatedLengthM=round(max(length, 0.5), 2),
                    marker=f"C-{index:03d}",
                )
            )
        return cables


@dataclass
class ProtectionItem:
    uuid: str
    origin: str
    destination: str
    kind: str
    caliberA: int
    relation: str


class ProtectionEngine:
    _STANDARDS = [6, 10, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200]

    def _kind(self, relation: str) -> str:
        rel = str(relation or "").lower()
        if "dc" in rel:
            return "fuse_dc"
        if "battery" in rel:
            return "breaker_battery"
        return "breaker_ac"

    def _caliber(self, section_mm2: float) -> int:
        estimated_current = max(6.0, float(section_mm2) * 5.0)
        target = estimated_current * 1.25
        for value in self._STANDARDS:
            if value >= target:
                return int(value)
        return int(self._STANDARDS[-1])

    def build(self, graph: ElectricalGraph, cables: list[CableV2]) -> list[ProtectionItem]:
        protections: list[ProtectionItem] = []
        for cable in cables:
            relation = "ac"
            for edge in graph.edges:
                if edge.source == cable.origin and edge.destination == cable.destination:
                    relation = edge.relation
                    break
            token = f"{graph.project.project_id}|{cable.origin}|{cable.destination}|{relation}"
            protections.append(
                ProtectionItem(
                    uuid=str(uuid5(NAMESPACE_URL, token)),
                    origin=cable.origin,
                    destination=cable.destination,
                    kind=self._kind(relation),
                    caliberA=self._caliber(cable.sectionMm2),
                    relation=relation,
                )
            )
        return protections


class ElectricalValidator:
    def validate(self, graph: ElectricalGraph, protections: list[ProtectionItem]) -> dict[str, Any]:
        errors: list[str] = []
        warnings: list[str] = []

        by_category: dict[str, list[EquipmentNodeV2]] = defaultdict(list)
        for node in graph.nodes:
            by_category[node.category].append(node)

        inverters = by_category.get("inverter", [])
        strings = by_category.get("string", [])
        batteries = by_category.get("battery", [])

        if not inverters:
            errors.append("Aucun onduleur reconnu: schéma bloqué.")

        if strings and inverters:
            mppt_capacity = 0
            for inverter in inverters:
                try:
                    mppt_capacity += int(inverter.technical.get("mpptCount") or 0)
                except Exception:
                    continue
            if mppt_capacity > 0 and len(strings) > mppt_capacity:
                errors.append(f"Nombre de strings ({len(strings)}) supérieur au MPPT disponible ({mppt_capacity}).")

        if batteries and inverters:
            battery_ready = False
            for inverter in inverters:
                if bool(inverter.technical.get("supportsBattery") is True):
                    battery_ready = True
                    break
            if not battery_ready:
                warnings.append("Batterie présente mais compatibilité onduleur non prouvée.")

        has_dc_protection = any(item.kind == "fuse_dc" for item in protections)
        has_ac_protection = any(item.kind == "breaker_ac" for item in protections)

        if by_category.get("panel") and not has_dc_protection:
            warnings.append("Protection DC manquante dans les sources reconnues.")
        if inverters and not has_ac_protection:
            warnings.append("Protection AC manquante dans les sources reconnues.")

        phases = {str(node.technical.get("phaseType") or "").strip().lower() for node in inverters}
        normalized = {phase for phase in phases if phase}
        if len(normalized) > 1:
            warnings.append("Incohérence mono/triphasé détectée entre équipements.")

        return {
            "valid": len(errors) == 0,
            "errors": errors,
            "warnings": warnings,
            "stats": {
                "nodes": len(graph.nodes),
                "edges": len(graph.edges),
                "protections": len(protections),
                "panels": len(by_category.get("panel", [])),
                "strings": len(strings),
                "inverters": len(inverters),
                "batteries": len(batteries),
            },
        }


class SingleLineRenderer:
    def __init__(self) -> None:
        self._renderer = SingleLineDiagramRendererV2(symbol_engine=SymbolEngineV2())

    def render(
        self,
        *,
        project_reference: str,
        graph: ElectricalGraph,
        layout: list[LayoutNodeV2],
        cables: list[CableV2],
        model: dict[str, Any] | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> str:
        return self._renderer.render(
            project_reference=project_reference,
            nodes=graph.nodes,
            edges=graph.edges,
            layout=layout,
            cables=cables,
            model=model,
            metadata=metadata,
        )


class PrincipleRenderer:
    def render(self, *, project_reference: str, graph: ElectricalGraph) -> str:
        categories: dict[str, int] = defaultdict(int)
        for node in graph.nodes:
            categories[node.category] += 1

        width = 1180
        height = 560
        x = 70
        y = 150
        lane_gap = 115
        block_width = 175
        content: list[str] = [
            f"<svg xmlns='http://www.w3.org/2000/svg' width='{width}' height='{height}' viewBox='0 0 {width} {height}'>",
            "<rect x='0' y='0' width='100%' height='100%' fill='#ffffff'/>",
            f"<text x='50' y='44' font-size='24' font-weight='700' fill='#1f2937'>Schéma de Principe - {project_reference or 'Projet'}</text>",
            "<text x='50' y='70' font-size='12' fill='#4b5563'>Généré automatiquement depuis ElectricalGraph</text>",
        ]

        ordered = [category for category, count in categories.items() if count > 0]
        for index, category in enumerate(ordered):
            bx = x + index * (block_width + lane_gap)
            count = categories[category]
            content.append(f"<rect x='{bx}' y='{y}' width='{block_width}' height='110' rx='12' fill='#f3f4f6' stroke='#cbd5e1'/>")
            content.append(f"<text x='{bx + 12}' y='{y + 38}' font-size='16' font-weight='700' fill='#0f172a'>{category}</text>")
            content.append(f"<text x='{bx + 12}' y='{y + 66}' font-size='13' fill='#334155'>Quantité: {count}</text>")
            if index < len(ordered) - 1:
                x1 = bx + block_width
                x2 = bx + block_width + lane_gap
                content.append(f"<line x1='{x1}' y1='{y + 55}' x2='{x2}' y2='{y + 55}' stroke='#1f2937' stroke-width='2' marker-end='url(#arrow)'/>")

        content.insert(
            1,
            "<defs><marker id='arrow' markerWidth='10' markerHeight='10' refX='8' refY='3' orient='auto'><path d='M0,0 L0,6 L9,3 z' fill='#1f2937'/></marker></defs>",
        )
        content.append("</svg>")
        return "".join(content)


class BillOfMaterial:
    def build(self, graph: ElectricalGraph, cables: list[CableV2], protections: list[ProtectionItem]) -> dict[str, Any]:
        equipment_buckets: dict[str, dict[str, Any]] = {}
        for node in graph.nodes:
            key = node.sku or node.reference or node.model or node.uuid
            bucket = equipment_buckets.setdefault(
                key,
                {
                    "reference": node.reference,
                    "sku": node.sku,
                    "model": node.model,
                    "category": node.category,
                    "quantity": 0,
                },
            )
            bucket["quantity"] += 1

        cable_buckets: dict[tuple[str, float], dict[str, Any]] = {}
        for cable in cables:
            key = (cable.cableType, cable.sectionMm2)
            bucket = cable_buckets.setdefault(
                key,
                {
                    "cableType": cable.cableType,
                    "sectionMm2": cable.sectionMm2,
                    "quantity": 0,
                    "totalLengthM": 0.0,
                },
            )
            bucket["quantity"] += 1
            bucket["totalLengthM"] = round(bucket["totalLengthM"] + float(cable.estimatedLengthM), 2)

        protection_buckets: dict[tuple[str, int], dict[str, Any]] = {}
        for item in protections:
            key = (item.kind, item.caliberA)
            bucket = protection_buckets.setdefault(
                key,
                {
                    "kind": item.kind,
                    "caliberA": item.caliberA,
                    "quantity": 0,
                },
            )
            bucket["quantity"] += 1

        return {
            "equipments": list(equipment_buckets.values()),
            "cables": list(cable_buckets.values()),
            "protections": list(protection_buckets.values()),
        }


class ConsuelExport:
    def export(self, *, graph: ElectricalGraph, topology: dict[str, Any], validation: dict[str, Any], bill_of_material: dict[str, Any]) -> dict[str, Any]:
        payload = {
            "projectId": graph.project.project_id,
            "projectReference": graph.project.project_reference,
            "stateVersion": graph.project.state_version,
            "generatedAt": datetime.now(timezone.utc).isoformat(),
            "topology": topology,
            "validation": validation,
            "billOfMaterial": bill_of_material,
            "checklist": {
                "hasInverter": bool(validation.get("stats", {}).get("inverters")),
                "hasAcProtection": any(item.get("kind") == "breaker_ac" for item in bill_of_material.get("protections", [])),
                "hasDcProtection": any(item.get("kind") == "fuse_dc" for item in bill_of_material.get("protections", [])),
            },
        }
        encoded = base64.b64encode(str(payload).encode("utf-8", errors="ignore")).decode("ascii")
        return {
            "mimeType": "application/json",
            "contentBase64": encoded,
            "data": payload,
        }
