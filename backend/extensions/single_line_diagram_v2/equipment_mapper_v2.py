from __future__ import annotations

from uuid import NAMESPACE_URL, uuid5

from backend.extensions.single_line_diagram_v2.context_v2 import SingleLineDiagramContextV2
from backend.extensions.single_line_diagram_v2.models_v2 import EquipmentNodeV2
from backend.extensions.single_line_diagram_v2.rules_v2 import SingleLineDiagramRulesV2


class SingleLineDiagramEquipmentMapperV2:
    def __init__(self, rules: SingleLineDiagramRulesV2) -> None:
        self.rules = rules

    def _node_id(self, project_id: str, source: str, ref: str, sku: str, model: str) -> str:
        seed = f"{project_id}|{source}|{ref}|{sku}|{model}"
        return str(uuid5(NAMESPACE_URL, seed))

    def _extract_power(self, row: dict) -> float | None:
        for key in ("powerWp", "powerW", "puissance", "nominalPowerW", "unitPowerWp"):
            value = row.get(key)
            try:
                if value is None:
                    continue
                number = float(value)
                if number > 0:
                    return number
            except Exception:
                continue
        return None

    def _to_node(self, project_id: str, source: str, row: dict) -> EquipmentNodeV2:
        reference = str(row.get("reference") or row.get("productReference") or row.get("supplierReference") or "").strip()
        sku = str(row.get("sku") or row.get("supplierSku") or row.get("ean") or "").strip()
        brand = str(row.get("brand") or row.get("manufacturer") or "").strip()
        model = str(
            row.get("model")
            or row.get("productName")
            or row.get("designation")
            or row.get("description")
            or row.get("label")
            or ""
        ).strip()
        category_hint = str(row.get("category") or row.get("productFamily") or row.get("type") or "").strip()
        category_text = " ".join([
            reference,
            sku,
            brand,
            model,
            str(row.get("designation") or "").strip(),
            str(row.get("description") or "").strip(),
            category_hint,
        ])
        category = self.rules.detect_category(category_text, hinted_category=category_hint)

        technical = row.get("technical") if isinstance(row.get("technical"), dict) else {}
        for candidate in ("mpptCount", "voc", "vmp", "isc", "imp", "phaseType", "supportsBattery", "stringCount"):
            if candidate in row and candidate not in technical:
                technical[candidate] = row.get(candidate)

        quote_link = None
        wattuneed_link = None
        installer_link = None
        if source == "quote":
            quote_link = {"lineId": row.get("id"), "lineReference": reference or model}
        elif source == "wattuneed":
            wattuneed_link = {
                "orderReference": row.get("orderReference"),
                "lineReference": reference or sku or model,
            }
        elif source == "installer":
            installer_link = {"lineId": row.get("id"), "lineReference": reference or model}

        return EquipmentNodeV2(
            uuid=self._node_id(project_id, source, reference, sku, model),
            reference=reference,
            sku=sku,
            brand=brand,
            model=model,
            category=category,
            power=self._extract_power(row),
            source=source,
            label=(model or str(row.get("designation") or "").strip() or reference or category),
            technical=technical,
            quoteLink=quote_link,
            wattuneedLink=wattuneed_link,
            installerLink=installer_link,
        )

    def map_nodes(self, context: SingleLineDiagramContextV2) -> list[EquipmentNodeV2]:
        nodes: list[EquipmentNodeV2] = []
        for row in context.quote_lines:
            nodes.append(self._to_node(context.project_id, "quote", row))
        for row in context.wattuneed_lines:
            nodes.append(self._to_node(context.project_id, "wattuneed", row))
        for row in context.installer_lines:
            nodes.append(self._to_node(context.project_id, "installer", row))

        # Deduplicate by UUID to keep a single equipment identity in the graph.
        by_id = {node.uuid: node for node in nodes if self.rules.is_supported_category(node.category)}
        return list(by_id.values())
