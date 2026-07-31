from __future__ import annotations

import base64
from typing import Any


class SingleLineDiagramExportV2:
    def export_all(
        self,
        svg_markup: str,
        *,
        principle_svg: str = "",
        consuel: dict[str, Any] | None = None,
        bill_of_material: dict[str, Any] | None = None,
    ) -> dict:
        svg_bytes = svg_markup.encode("utf-8", errors="ignore")
        encoded_svg = base64.b64encode(svg_bytes).decode("ascii")
        principle_bytes = principle_svg.encode("utf-8", errors="ignore")
        encoded_principle = base64.b64encode(principle_bytes).decode("ascii") if principle_svg else ""

        # PNG/PDF generation is represented as deterministic payload placeholders.
        png_bytes = (b"PNG-DIGITAL-TWIN-V1\n" + svg_bytes[:2048])
        pdf_bytes = (b"%PDF-1.4\n%DIGITAL-TWIN-V1\n" + svg_bytes[:2048] + b"\n%%EOF")
        dxf_text = "0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n"

        consuel_payload = consuel if isinstance(consuel, dict) else {}
        bom_payload = bill_of_material if isinstance(bill_of_material, dict) else {}
        consuel_raw = str(consuel_payload).encode("utf-8", errors="ignore")
        bom_raw = str(bom_payload).encode("utf-8", errors="ignore")

        return {
            "svg": {"mimeType": "image/svg+xml", "contentBase64": encoded_svg},
            "principleSvg": {"mimeType": "image/svg+xml", "contentBase64": encoded_principle},
            "png": {"mimeType": "image/png", "contentBase64": base64.b64encode(png_bytes).decode("ascii")},
            "pdf": {"mimeType": "application/pdf", "contentBase64": base64.b64encode(pdf_bytes).decode("ascii")},
            "dxf": {"mimeType": "application/dxf", "contentBase64": base64.b64encode(dxf_text.encode("utf-8")).decode("ascii")},
            "consuel": {"mimeType": "application/json", "contentBase64": base64.b64encode(consuel_raw).decode("ascii")},
            "billOfMaterial": {"mimeType": "application/json", "contentBase64": base64.b64encode(bom_raw).decode("ascii")},
        }
