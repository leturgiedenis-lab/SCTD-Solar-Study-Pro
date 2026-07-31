from __future__ import annotations

from backend.extensions.single_line_diagram_v2.models_v2 import EquipmentNodeV2


class SymbolEngineV2:
    """Central SVG symbol library used by the renderer."""

    COLOR_BY_CATEGORY = {
        "panel": "#f4b400",
        "string": "#f9ab00",
        "dc_protection": "#d93025",
        "inverter": "#188038",
        "battery": "#1a73e8",
        "ac_protection": "#c26401",
        "meter": "#5f6368",
        "grid": "#174ea6",
    }

    def render_symbol(self, node: EquipmentNodeV2, x: float, y: float, width: float, height: float) -> str:
        color = self.COLOR_BY_CATEGORY.get(node.category, "#3c4043")
        label = (node.model or node.reference or node.category).replace("&", "&amp;").replace("<", "&lt;")
        subtitle = (node.sku or node.reference or "-").replace("&", "&amp;").replace("<", "&lt;")
        return (
            f"<g class='eq-node' data-equipment-id='{node.uuid}' data-category='{node.category}'>"
            f"<rect x='{x}' y='{y}' width='{width}' height='{height}' rx='10' ry='10' fill='white' stroke='{color}' stroke-width='2'/>"
            f"<text x='{x + 8}' y='{y + 22}' font-size='12' font-weight='700' fill='{color}'>{node.category.upper()}</text>"
            f"<text x='{x + 8}' y='{y + 42}' font-size='11' fill='#202124'>{label}</text>"
            f"<text x='{x + 8}' y='{y + 60}' font-size='10' fill='#5f6368'>{subtitle}</text>"
            "</g>"
        )
