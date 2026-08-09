from __future__ import annotations

import base64
import io
import os
import re
import tempfile
from pathlib import Path
from typing import Any
from xml.etree import ElementTree as ET

from PIL import Image, ImageDraw


def _to_float(value: Any, fallback: float = 0.0) -> float:
    try:
        token = str(value or "").replace("px", "").strip()
        return float(token)
    except Exception:
        return float(fallback)


def _parse_path_points(path_data: str) -> list[tuple[float, float]]:
    numbers = [float(token) for token in re.findall(r"-?\d+(?:\.\d+)?", str(path_data or ""))]
    points: list[tuple[float, float]] = []
    for index in range(0, len(numbers) - 1, 2):
        points.append((numbers[index], numbers[index + 1]))
    return points


def _parse_points_attr(value: str) -> list[tuple[float, float]]:
    tokens = [float(token) for token in re.findall(r"-?\d+(?:\.\d+)?", str(value or ""))]
    points: list[tuple[float, float]] = []
    for index in range(0, len(tokens) - 1, 2):
        points.append((tokens[index], tokens[index + 1]))
    return points


def _render_svg_to_bitmap(svg_markup: str) -> tuple[bytes, bytes]:
    root = ET.fromstring(svg_markup)
    width = int(max(1.0, _to_float(root.attrib.get("width"), 1600.0)))
    height = int(max(1.0, _to_float(root.attrib.get("height"), 980.0)))
    max_dim = 4096
    if width > max_dim or height > max_dim:
        scale = min(max_dim / float(width), max_dim / float(height))
        width = max(1, int(width * scale))
        height = max(1, int(height * scale))

    image = Image.new("RGB", (width, height), "white")
    draw = ImageDraw.Draw(image)

    blocked_ids: set[int] = set()
    symbol_by_id: dict[str, ET.Element] = {}
    for element in root.iter():
        tag = element.tag.split("}")[-1].lower()
        if tag == "symbol":
            symbol_id = str(element.attrib.get("id") or "").strip()
            if symbol_id:
                symbol_by_id[symbol_id] = element
        if tag in {"defs", "symbol"}:
            for sub in element.iter():
                blocked_ids.add(id(sub))

    def _draw_element(element: ET.Element, tx: float = 0.0, ty: float = 0.0, sx: float = 1.0, sy: float = 1.0) -> None:
        tag = element.tag.split("}")[-1].lower()
        attrs = element.attrib
        fill_value = attrs.get("fill")
        if fill_value in {None, "none"}:
            fill_value = None
        stroke_value = attrs.get("stroke")
        if stroke_value in {None, "none"}:
            stroke_value = None
        stroke_width = max(1, int(_to_float(attrs.get("stroke-width"), 1.0) * max(0.2, (sx + sy) / 2.0)))

        if tag == "rect":
            x = tx + (_to_float(attrs.get("x"), 0.0) * sx)
            y = ty + (_to_float(attrs.get("y"), 0.0) * sy)
            w = _to_float(attrs.get("width"), 0.0) * sx
            h = _to_float(attrs.get("height"), 0.0) * sy
            if w > 0 and h > 0:
                draw.rectangle([(x, y), (x + w, y + h)], fill=fill_value, outline=stroke_value, width=stroke_width)
        elif tag == "line":
            x1 = tx + (_to_float(attrs.get("x1"), 0.0) * sx)
            y1 = ty + (_to_float(attrs.get("y1"), 0.0) * sy)
            x2 = tx + (_to_float(attrs.get("x2"), 0.0) * sx)
            y2 = ty + (_to_float(attrs.get("y2"), 0.0) * sy)
            draw.line([(x1, y1), (x2, y2)], fill=stroke_value or "#111111", width=stroke_width)
        elif tag == "circle":
            cx = tx + (_to_float(attrs.get("cx"), 0.0) * sx)
            cy = ty + (_to_float(attrs.get("cy"), 0.0) * sy)
            r = _to_float(attrs.get("r"), 0.0) * min(sx, sy)
            if r > 0:
                outline = stroke_value or "#111111"
                draw.ellipse(
                    [(cx - r, cy - r), (cx + r, cy + r)],
                    fill=fill_value,
                    outline=outline,
                    width=stroke_width,
                )
        elif tag == "path":
            points = _parse_path_points(attrs.get("d", ""))
            if len(points) >= 2:
                transformed = [(tx + (px * sx), ty + (py * sy)) for px, py in points]
                draw.line(transformed, fill=stroke_value or "#111111", width=stroke_width)
        elif tag == "polygon":
            points = _parse_points_attr(attrs.get("points", ""))
            if len(points) >= 3:
                transformed = [(tx + (px * sx), ty + (py * sy)) for px, py in points]
                draw.polygon(transformed, fill=fill_value, outline=stroke_value or "#111111")
        elif tag == "polyline":
            points = _parse_points_attr(attrs.get("points", ""))
            if len(points) >= 2:
                transformed = [(tx + (px * sx), ty + (py * sy)) for px, py in points]
                draw.line(transformed, fill=stroke_value or "#111111", width=stroke_width)
        elif tag == "text":
            x = tx + (_to_float(attrs.get("x"), 0.0) * sx)
            y = ty + (_to_float(attrs.get("y"), 0.0) * sy)
            value = "".join(element.itertext()).strip()
            if value:
                draw.text((x, y), value, fill=fill_value or "#111111")

        for child in list(element):
            _draw_element(child, tx=tx, ty=ty, sx=sx, sy=sy)

    for element in root.iter():
        if id(element) in blocked_ids:
            continue
        tag = element.tag.split("}")[-1].lower()
        if tag == "use":
            href = str(element.attrib.get("href") or element.attrib.get("{http://www.w3.org/1999/xlink}href") or "").strip()
            if not href.startswith("#"):
                continue
            symbol = symbol_by_id.get(href[1:])
            if symbol is None:
                continue
            x = _to_float(element.attrib.get("x"), 0.0)
            y = _to_float(element.attrib.get("y"), 0.0)
            w = _to_float(element.attrib.get("width"), 100.0)
            h = _to_float(element.attrib.get("height"), 100.0)
            view_box = str(symbol.attrib.get("viewBox") or "0 0 100 100").split()
            if len(view_box) == 4:
                vb_x, vb_y, vb_w, vb_h = [float(item) for item in view_box]
            else:
                vb_x, vb_y, vb_w, vb_h = 0.0, 0.0, 100.0, 100.0
            scale_x = w / vb_w if vb_w else 1.0
            scale_y = h / vb_h if vb_h else 1.0
            tx = x - (vb_x * scale_x)
            ty = y - (vb_y * scale_y)
            for child in list(symbol):
                _draw_element(child, tx=tx, ty=ty, sx=scale_x, sy=scale_y)
            continue

        if tag in {"svg", "g"}:
            continue
        _draw_element(element)

    png_buffer = io.BytesIO()
    image.save(png_buffer, format="PNG")
    png_bytes = png_buffer.getvalue()

    pdf_path = ""
    try:
        with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as tmp_pdf:
            pdf_path = tmp_pdf.name
        image.save(pdf_path, format="PDF", resolution=150.0)
        pdf_bytes = Path(pdf_path).read_bytes()
    finally:
        if pdf_path and os.path.exists(pdf_path):
            try:
                os.remove(pdf_path)
            except Exception:
                pass

    return png_bytes, pdf_bytes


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

        png_bytes, pdf_bytes = _render_svg_to_bitmap(svg_markup)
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
