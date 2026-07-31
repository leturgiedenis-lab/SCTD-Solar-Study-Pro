from __future__ import annotations

import math

from backend.extensions.single_line_diagram_v2.models_v2 import CableV2, EquipmentEdgeV2, LayoutNodeV2
from backend.extensions.single_line_diagram_v2.rules_v2 import SingleLineDiagramRulesV2


class CableEngineV2:
    def __init__(self, rules: SingleLineDiagramRulesV2) -> None:
        self.rules = rules

    def _distance(self, a: LayoutNodeV2, b: LayoutNodeV2) -> float:
        ax = a.x + a.width / 2
        ay = a.y + a.height / 2
        bx = b.x + b.width / 2
        by = b.y + b.height / 2
        return math.sqrt((bx - ax) ** 2 + (by - ay) ** 2)

    def _cable_meta(self, relation: str) -> tuple[str, float]:
        relation_lower = relation.lower()
        sections = self.rules.default_sections
        if "dc" in relation_lower:
            return "dc", float(sections.get("dc", 6))
        if "battery" in relation_lower:
            return "battery", float(sections.get("battery", 25))
        if "signal" in relation_lower:
            return "signal", float(sections.get("signal", 1.5))
        return "ac", float(sections.get("ac", 10))

    def build(self, edges: list[EquipmentEdgeV2], layout: list[LayoutNodeV2]) -> list[CableV2]:
        positions = {item.uuid: item for item in layout}
        cables: list[CableV2] = []
        for index, edge in enumerate(edges, start=1):
            src = positions.get(edge.source)
            dst = positions.get(edge.destination)
            if not src or not dst:
                continue
            cable_type, section = self._cable_meta(edge.relation)
            length = self._distance(src, dst) / 50.0
            cables.append(
                CableV2(
                    origin=edge.source,
                    destination=edge.destination,
                    sectionMm2=section,
                    cableType=cable_type,
                    estimatedLengthM=round(max(length, 0.5), 2),
                    marker=f"C-{index:03d}",
                )
            )
        return cables
