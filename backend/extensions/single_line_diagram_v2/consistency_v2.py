from __future__ import annotations

from collections import Counter

from backend.extensions.single_line_diagram_v2.context_v2 import SingleLineDiagramContextV2
from backend.extensions.single_line_diagram_v2.models_v2 import EquipmentNodeV2


class ConsistencyEngineV2:
    def compare(self, context: SingleLineDiagramContextV2, nodes: list[EquipmentNodeV2]) -> dict:
        def key_from_row(row: dict) -> str:
            return str(row.get("sku") or row.get("supplierReference") or row.get("productReference") or row.get("model") or "").strip().lower()

        quote_keys = [key_from_row(row) for row in context.quote_lines if key_from_row(row)]
        wattuneed_keys = [key_from_row(row) for row in context.wattuneed_lines if key_from_row(row)]
        installer_keys = [key_from_row(row) for row in context.installer_lines if key_from_row(row)]
        graph_keys = [str(node.sku or node.reference or node.model).strip().lower() for node in nodes if (node.sku or node.reference or node.model)]

        quote_counter = Counter(quote_keys)
        watt_counter = Counter(wattuneed_keys)
        installer_counter = Counter(installer_keys)
        graph_counter = Counter(graph_keys)

        missing_in_graph = sorted(set(quote_counter) - set(graph_counter))
        unknown_in_graph = sorted(set(graph_counter) - set(quote_counter) - set(watt_counter))

        mismatches: list[dict] = []
        for key in sorted(set(quote_counter) | set(watt_counter) | set(installer_counter) | set(graph_counter)):
            counts = {
                "quote": int(quote_counter.get(key, 0)),
                "wattuneed": int(watt_counter.get(key, 0)),
                "installer": int(installer_counter.get(key, 0)),
                "graph": int(graph_counter.get(key, 0)),
            }
            if len({value for value in counts.values() if value > 0}) > 1:
                mismatches.append({"key": key, "counts": counts})

        return {
            "missingInGraph": missing_in_graph,
            "unknownInGraph": unknown_in_graph,
            "mismatches": mismatches,
            "status": "OK" if not missing_in_graph and not unknown_in_graph and not mismatches else "ALERT",
        }
