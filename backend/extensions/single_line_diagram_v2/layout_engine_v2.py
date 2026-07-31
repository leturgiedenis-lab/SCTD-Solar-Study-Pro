from __future__ import annotations

from collections import defaultdict

from backend.extensions.single_line_diagram_v2.models_v2 import EquipmentNodeV2, LayoutNodeV2
from backend.extensions.single_line_diagram_v2.rules_v2 import SingleLineDiagramRulesV2


class LayoutEngineV2:
    def __init__(self, rules: SingleLineDiagramRulesV2) -> None:
        self.rules = rules

    def compute(self, nodes: list[EquipmentNodeV2]) -> list[LayoutNodeV2]:
        order = {category: index for index, category in enumerate(self.rules.topology_order)}
        lane_map: dict[str, list[EquipmentNodeV2]] = defaultdict(list)
        for node in nodes:
            lane_map[node.category].append(node)

        result: list[LayoutNodeV2] = []
        for category, items in sorted(lane_map.items(), key=lambda entry: order.get(entry[0], 999)):
            lane_index = order.get(category, 999)
            x = 90 + lane_index * 220
            for index, item in enumerate(items):
                y = 110 + index * 150
                result.append(LayoutNodeV2(uuid=item.uuid, x=float(x), y=float(y), width=170.0, height=92.0))
        return result
