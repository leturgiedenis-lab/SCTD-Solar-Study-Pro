from __future__ import annotations

from uuid import NAMESPACE_URL, uuid5

from backend.extensions.single_line_diagram_v2.cable_engine_v2 import CableEngineV2
from backend.extensions.single_line_diagram_v2.context_v2 import SingleLineDiagramContextV2
from backend.extensions.single_line_diagram_v2.digital_twin_model_v1 import _derive_exact_electrical_design, _extract_inverter_specs, _extract_panel_specs
from backend.extensions.single_line_diagram_v2.equipment_mapper_v2 import SingleLineDiagramEquipmentMapperV2
from backend.extensions.single_line_diagram_v2.layout_engine_v2 import LayoutEngineV2
from backend.extensions.single_line_diagram_v2.models_v2 import ElectricalGraphV2, EquipmentEdgeV2, EquipmentNodeV2
from backend.extensions.single_line_diagram_v2.rules_v2 import SingleLineDiagramRulesV2
from backend.extensions.single_line_diagram_v2.validator_v2 import SingleLineDiagramValidatorV2
from backend.products.catalog_service_v1 import get_product_v1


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
        order = [category for category in self.rules.topology_order if by_category.get(category)]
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

    def _minimal_node(self, context: SingleLineDiagramContextV2, category: str, index: int, label: str, technical: dict | None = None) -> EquipmentNodeV2:
        node_uuid = str(uuid5(NAMESPACE_URL, f"{context.project_id}|minimal|{category}|{index}|{label}"))
        return EquipmentNodeV2(
            uuid=node_uuid,
            reference=label,
            sku="",
            brand="SCTD",
            model=label,
            category=category,
            power=None,
            source="minimal_fallback",
            label=label,
            technical=dict(technical or {}),
        )

    def _quote_line(self, context: SingleLineDiagramContextV2, predicate) -> dict | None:
        for row in context.quote_lines:
            if not isinstance(row, dict) or row.get("notice") is True:
                continue
            if predicate(row):
                return row
        return None

    def _confirmed_node(self, context: SingleLineDiagramContextV2, category: str, index: int, label: str, *, power: float | None = None, technical: dict | None = None) -> EquipmentNodeV2:
        node_uuid = str(uuid5(NAMESPACE_URL, f"{context.project_id}|confirmed|{category}|{index}|{label}"))
        return EquipmentNodeV2(
            uuid=node_uuid,
            reference=label,
            sku="",
            brand="SCTD",
            model=label,
            category=category,
            power=power,
            source="confirmed_quote_products",
            label=label,
            technical=dict(technical or {}),
        )

    def _build_confirmed_quote_graph(self, context: SingleLineDiagramContextV2) -> ElectricalGraphV2 | None:
        panel_line = self._quote_line(context, lambda row: str(row.get("productFamily") or "").lower() == "panel")
        inverter_line = self._quote_line(context, lambda row: str(row.get("productFamily") or "").lower() == "inverter")
        ac_line = self._quote_line(context, lambda row: int(row.get("code") or 0) == 4 or (str(row.get("productFamily") or "").lower() == "coffret" and "ac" in str(row.get("designation") or "").lower()))
        dc_line = self._quote_line(context, lambda row: int(row.get("code") or 0) == 5 or "dc" in str(row.get("designation") or "").lower())
        if not panel_line or not inverter_line:
            return None

        panel_product_id = str(panel_line.get("selectedProductId") or "").strip()
        inverter_product_id = str(inverter_line.get("selectedProductId") or "").strip()
        try:
            panel_product = get_product_v1(panel_product_id) if panel_product_id else {}
        except Exception:
            panel_product = {}
        try:
            inverter_product = get_product_v1(inverter_product_id) if inverter_product_id else {}
        except Exception:
            inverter_product = {}

        panel_specs = _extract_panel_specs(panel_product or {}) if panel_product else {}
        inverter_specs = _extract_inverter_specs(inverter_product or {}) if inverter_product else {}
        panel_count = max(0, int(float(panel_line.get("quantity") or 0)))
        design = _derive_exact_electrical_design(panel_count=panel_count, panel_specs=panel_specs, inverter_specs=inverter_specs)
        if not design or not list(design.get("strings") or []):
            return None

        total_power_wp = float(panel_count) * float(panel_specs.get("powerWp") or 0.0)
        panel_label = str(panel_line.get("designation") or panel_product.get("designation") or "Champ photovoltaïque")
        inverter_label = str(inverter_line.get("designation") or inverter_product.get("designation") or "Onduleur")
        dc_label = str((dc_line or {}).get("designation") or "Coffret DC Protection")
        ac_label = str((ac_line or {}).get("designation") or "Coffret parafoudre AC monophasé")

        panel_node = self._confirmed_node(
            context,
            "panel",
            1,
            panel_label,
            power=total_power_wp,
            technical={
                "panelCount": panel_count,
                "powerWp": panel_specs.get("powerWp"),
                "voc": panel_specs.get("voc"),
                "vmp": panel_specs.get("vmp"),
                "isc": panel_specs.get("isc"),
                "imp": panel_specs.get("imp"),
            },
        )
        string_nodes: list[EquipmentNodeV2] = []
        for index, row in enumerate(list(design.get("strings") or []), start=1):
            string_nodes.append(
                self._confirmed_node(
                    context,
                    "string",
                    index + 1,
                    f"STRING {index} - {int(row.get('modulesInSeries') or 0)} modules",
                    power=float(row.get("powerWp") or 0.0),
                    technical={
                        "mpptIndex": row.get("mpptIndex"),
                        "modulesInSeries": row.get("modulesInSeries"),
                        "voc": row.get("voc"),
                        "vmp": row.get("vmp"),
                        "isc": row.get("isc"),
                        "imp": row.get("imp"),
                    },
                )
            )
        dc_node = self._confirmed_node(
            context,
            "dc_protection",
            20,
            dc_label,
            power=total_power_wp,
            technical={
                "spdType": (design.get("dcProtection") or {}).get("spdType"),
                "stringFuseRequired": (design.get("dcProtection") or {}).get("stringFuseRequired"),
                "maxSeriesFuseA": (design.get("dcProtection") or {}).get("maxSeriesFuseA"),
            },
        )
        inverter_node = self._confirmed_node(
            context,
            "inverter",
            30,
            inverter_label,
            power=float(inverter_specs.get("powerAcW") or 0.0),
            technical={
                "phaseType": inverter_specs.get("phaseType"),
                "mpptCount": inverter_specs.get("mpptCount"),
                "stringsPerMppt": inverter_specs.get("stringsPerMppt"),
                "supportsBattery": inverter_specs.get("supportsBattery"),
                "maxPvInputVoltageV": inverter_specs.get("maxPvInputVoltageV"),
                "mpptVoltageMinV": inverter_specs.get("mpptVoltageMinV"),
                "mpptVoltageMaxV": inverter_specs.get("mpptVoltageMaxV"),
                "maxPvInputCurrentPerMpptA": inverter_specs.get("maxPvInputCurrentPerMpptA"),
            },
        )
        ac_node = self._confirmed_node(
            context,
            "ac_protection",
            40,
            ac_label,
            power=float(inverter_specs.get("powerAcW") or 0.0),
            technical={
                "breakerCaliberA": (design.get("acProtection") or {}).get("breakerCaliberA"),
                "spdType": (design.get("acProtection") or {}).get("spdType"),
            },
        )
        meter_node = self._confirmed_node(context, "meter", 50, "COMPTEUR", power=None)
        grid_node = self._confirmed_node(context, "grid", 60, "RESEAU", power=None)

        nodes = [panel_node, *string_nodes, dc_node, inverter_node, ac_node, meter_node, grid_node]
        edges: list[EquipmentEdgeV2] = []
        for node in string_nodes:
            edges.append(EquipmentEdgeV2(source=panel_node.uuid, destination=node.uuid, relation="dc"))
            edges.append(EquipmentEdgeV2(source=node.uuid, destination=dc_node.uuid, relation="dc"))
        edges.extend(
            [
                EquipmentEdgeV2(source=dc_node.uuid, destination=inverter_node.uuid, relation="dc"),
                EquipmentEdgeV2(source=inverter_node.uuid, destination=ac_node.uuid, relation="ac"),
                EquipmentEdgeV2(source=ac_node.uuid, destination=meter_node.uuid, relation="ac"),
                EquipmentEdgeV2(source=meter_node.uuid, destination=grid_node.uuid, relation="ac"),
            ]
        )
        return ElectricalGraphV2(nodes=nodes, edges=edges)

    def _build_minimal_graph(self, context: SingleLineDiagramContextV2) -> ElectricalGraphV2:
        nodes = [
            self._minimal_node(context, "panel", 1, "PV ARRAY"),
            self._minimal_node(context, "string", 2, "STRING 1", {"mppt": 1}),
            self._minimal_node(context, "string", 3, "MPPT 1", {"mppt": 1}),
            self._minimal_node(context, "inverter", 4, "ONDULEUR", {"phaseType": "monophase", "mpptCount": 1}),
            self._minimal_node(context, "ac_protection", 5, "DISJONCTEUR AC", {"ratingA": 32}),
            self._minimal_node(context, "ac_protection", 6, "TABLEAU PRINCIPAL", {"ratingA": 63}),
            self._minimal_node(context, "meter", 7, "COMPTEUR"),
            self._minimal_node(context, "grid", 8, "RESEAU"),
        ]
        edges = [
            EquipmentEdgeV2(source=nodes[0].uuid, destination=nodes[1].uuid, relation="dc"),
            EquipmentEdgeV2(source=nodes[1].uuid, destination=nodes[2].uuid, relation="dc"),
            EquipmentEdgeV2(source=nodes[2].uuid, destination=nodes[3].uuid, relation="dc"),
            EquipmentEdgeV2(source=nodes[3].uuid, destination=nodes[4].uuid, relation="ac"),
            EquipmentEdgeV2(source=nodes[4].uuid, destination=nodes[5].uuid, relation="ac"),
            EquipmentEdgeV2(source=nodes[5].uuid, destination=nodes[6].uuid, relation="ac"),
            EquipmentEdgeV2(source=nodes[6].uuid, destination=nodes[7].uuid, relation="ac"),
        ]
        return ElectricalGraphV2(nodes=nodes, edges=edges)

    def build(self, context: SingleLineDiagramContextV2) -> dict:
        mapped_nodes = self.mapper.map_nodes(context)
        fallback_used = False
        confirmed_graph = self._build_confirmed_quote_graph(context)

        if confirmed_graph:
            graph = confirmed_graph
        elif not mapped_nodes:
            graph = self._build_minimal_graph(context)
            fallback_used = True
        else:
            graph = ElectricalGraphV2(nodes=mapped_nodes, edges=[])
            graph.edges = self._build_edges(graph)
            if len(graph.nodes) < 8 or len(graph.edges) < 7:
                graph = self._build_minimal_graph(context)
                fallback_used = True

        if not graph.nodes:
            raise ValueError("SINGLE_LINE_GRAPH_EMPTY")
        supported = [node for node in graph.nodes if self.rules.is_supported_category(node.category)]
        if not supported:
            raise ValueError("SINGLE_LINE_NO_SUPPORTED_NODES")
        if not graph.edges:
            raise ValueError("SINGLE_LINE_NO_CONNECTIONS")

        layout = self.layout_engine.compute(graph.nodes)
        if not layout:
            raise ValueError("SINGLE_LINE_LAYOUT_EMPTY")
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
            "diagnostics": {
                "fallbackMinimalUsed": fallback_used,
                "inputMappedNodeCount": len(mapped_nodes),
                "normalizedNodeCount": len(graph.nodes),
                "normalizedEdgeCount": len(graph.edges),
            },
        }
