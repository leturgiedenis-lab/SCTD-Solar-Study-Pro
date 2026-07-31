from __future__ import annotations

from backend.extensions.single_line_diagram_v2.cable_engine_v2 import CableEngineV2
from backend.extensions.single_line_diagram_v2.context_v2 import SingleLineDiagramContextV2
from backend.extensions.single_line_diagram_v2.equipment_mapper_v2 import SingleLineDiagramEquipmentMapperV2
from backend.extensions.single_line_diagram_v2.layout_engine_v2 import LayoutEngineV2
from backend.extensions.single_line_diagram_v2.models_v2 import ElectricalGraphV2, EquipmentEdgeV2
from backend.extensions.single_line_diagram_v2.rules_v2 import SingleLineDiagramRulesV2
from backend.extensions.single_line_diagram_v2.validator_v2 import SingleLineDiagramValidatorV2


class SingleLineDiagramEngineV2:
    def __init__(
        self,
        *,
        rules: SingleLineDiagramRulesV2,
        mapper: SingleLineDiagramEquipmentMapperV2,
        layout_engine: LayoutEngineV2,
        cable_engine: CableEngineV2,
        validator: SingleLineDiagramValidatorV2,
    ) -> None:
        self.rules = rules
        self.mapper = mapper
        self.layout_engine = layout_engine
        self.cable_engine = cable_engine
        self.validator = validator

    def _build_edges(self, graph: ElectricalGraphV2) -> list[EquipmentEdgeV2]:
        by_category: dict[str, list[str]] = {}
        for node in graph.nodes:
            by_category.setdefault(node.category, []).append(node.uuid)

        edges: list[EquipmentEdgeV2] = []
        order = self.rules.topology_order
        for left, right in zip(order, order[1:]):
            sources = by_category.get(left, [])
            targets = by_category.get(right, [])
            if not sources or not targets:
                continue
            for index, source in enumerate(sources):
                destination = targets[min(index, len(targets) - 1)]
                relation = "dc" if right in {"string", "dc_protection", "inverter"} else "ac"
                if "battery" in {left, right}:
                    relation = "battery"
                edges.append(EquipmentEdgeV2(source=source, destination=destination, relation=relation))

        return edges

    def build(self, context: SingleLineDiagramContextV2) -> dict:
        graph = ElectricalGraphV2(nodes=self.mapper.map_nodes(context), edges=[])
        graph.edges = self._build_edges(graph)

        layout = self.layout_engine.compute(graph.nodes)
        cables = self.cable_engine.build(graph.edges, layout)
        validation = self.validator.validate(graph.nodes, graph.edges)

        return {
            "graph": {
                "nodes": [node.__dict__ for node in graph.nodes],
                "edges": [edge.__dict__ for edge in graph.edges],
            },
            "layout": [item.__dict__ for item in layout],
            "cables": [item.__dict__ for item in cables],
            "validation": validation,
        }
