from __future__ import annotations

from backend.extensions.single_line_diagram_v2.models_v2 import CableV2, EquipmentEdgeV2, EquipmentNodeV2, LayoutNodeV2
from backend.extensions.single_line_diagram_v2.symbol_engine_v2 import SymbolEngineV2


class SingleLineDiagramRendererV2:
    def __init__(self, symbol_engine: SymbolEngineV2) -> None:
        self.symbol_engine = symbol_engine

    def render(
        self,
        *,
        project_reference: str,
        nodes: list[EquipmentNodeV2],
        edges: list[EquipmentEdgeV2],
        layout: list[LayoutNodeV2],
        cables: list[CableV2],
    ) -> str:
        positions = {item.uuid: item for item in layout}

        width = max([1400.0] + [item.x + item.width + 120 for item in layout])
        height = max([900.0] + [item.y + item.height + 160 for item in layout])

        content: list[str] = [
            f"<svg xmlns='http://www.w3.org/2000/svg' width='{int(width)}' height='{int(height)}' viewBox='0 0 {int(width)} {int(height)}'>",
            "<rect x='0' y='0' width='100%' height='100%' fill='#f8f9fa'/>",
            f"<text x='40' y='46' font-size='24' font-weight='700' fill='#0b3d2e'>Digital Twin Electrique - {project_reference or 'Projet'}</text>",
            "<text x='40' y='70' font-size='12' fill='#3c4043'>Schéma généré automatiquement depuis ProjectState</text>",
        ]

        for edge in edges:
            source = positions.get(edge.source)
            target = positions.get(edge.destination)
            if not source or not target:
                continue
            x1 = source.x + source.width
            y1 = source.y + source.height / 2
            x2 = target.x
            y2 = target.y + target.height / 2
            content.append(
                f"<line x1='{x1}' y1='{y1}' x2='{x2}' y2='{y2}' stroke='#1f2937' stroke-width='2'/>"
            )

        cable_by_link = {(item.origin, item.destination): item for item in cables}
        for edge in edges:
            cable = cable_by_link.get((edge.source, edge.destination))
            source = positions.get(edge.source)
            target = positions.get(edge.destination)
            if not source or not target or not cable:
                continue
            cx = (source.x + source.width + target.x) / 2
            cy = (source.y + target.y) / 2
            label = f"{cable.marker} | {cable.sectionMm2} mm2 | {cable.estimatedLengthM} m"
            content.append(f"<text x='{cx}' y='{cy - 6}' font-size='10' fill='#374151'>{label}</text>")

        node_by_id = {item.uuid: item for item in nodes}
        for item in layout:
            node = node_by_id.get(item.uuid)
            if not node:
                continue
            content.append(self.symbol_engine.render_symbol(node, item.x, item.y, item.width, item.height))

        content.append("</svg>")
        return "".join(content)
