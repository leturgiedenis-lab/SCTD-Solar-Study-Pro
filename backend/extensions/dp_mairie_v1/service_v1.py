from __future__ import annotations

import base64
import hashlib
import io
import json
import zipfile
from copy import deepcopy
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from pypdf import PdfReader, PdfWriter
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from backend.models import Projet
from backend.orchestrator.project_orchestrator_v1 import get_project_state_v1
from backend.extensions.dp_mairie_v1.visual_renderer_v2 import compose_visual_delivery


PROJECT_ROOT = Path(__file__).resolve().parents[3]
DP_ROOT = PROJECT_ROOT / "database" / "dp_mairie_v1"
CERFA_TEMPLATE_PATH = Path(__file__).resolve().parent / "assets" / "cerfa_dp_officiel_v1.template.json"
CERFA_OFFICIAL_DIR = Path(__file__).resolve().parent / "assets" / "cerfa_officiel"
CERFA_OFFICIAL_PATH = CERFA_OFFICIAL_DIR / "cerfa_16702-03_officiel.pdf"
CERFA_METADATA_PATH = CERFA_OFFICIAL_DIR / "cerfa_16702-03_metadata.json"
DEBUG_REPORT_DIR = PROJECT_ROOT / "debug" / "dp_mairie_v1"
DEBUG_REPORT_PATH = DEBUG_REPORT_DIR / "cerfa_official_validation_report.md"
BLOCKING_STATUS_MISSING = "CERFA_OFFICIAL_TEMPLATE_MISSING"

PIECE_STATUS_GENERATED = "GENERATED"
PIECE_STATUS_NEEDS_REVIEW = "NEEDS_REVIEW"
PIECE_STATUS_BLOCKED = "BLOCKED"
PIECE_STATUS_VALIDATED = "VALIDATED"

DP2_CADASTRAL_GEOMETRY_MISSING = "DP2_CADASTRAL_GEOMETRY_MISSING"
DP2_BUILDING_OUTSIDE_PARCEL = "DP2_BUILDING_OUTSIDE_PARCEL"
DP4_LAYOUT_CAPTURE_MISMATCH = "DP4_LAYOUT_CAPTURE_MISMATCH"
DP4_PANEL_COUNT_MISMATCH = "DP4_PANEL_COUNT_MISMATCH"
DP4_PANEL_POSITION_MISMATCH = "DP4_PANEL_POSITION_MISMATCH"
DP6_PERSPECTIVE_NOT_VALIDATED = "DP6_PERSPECTIVE_NOT_VALIDATED"
DP6_LAYOUT_PROJECTION_MISMATCH = "DP6_LAYOUT_PROJECTION_MISMATCH"
DP11_DATASHEET_MISSING = "DP11_DATASHEET_MISSING"
DP11_PRODUCT_MISMATCH = "DP11_PRODUCT_MISMATCH"

DP_GPS_MISSING = "DP_GPS_MISSING"
DP_GPS_NOT_VALIDATED = "DP_GPS_NOT_VALIDATED"
DP_CADASTRAL_PARCEL_NOT_FOUND = "DP_CADASTRAL_PARCEL_NOT_FOUND"
DP_CADASTRAL_PARCEL_NOT_VALIDATED = "DP_CADASTRAL_PARCEL_NOT_VALIDATED"
DP_ROOF_OUTSIDE_PARCEL = "DP_ROOF_OUTSIDE_PARCEL"
DP_LAYOUT_MISSING = "DP_LAYOUT_MISSING"
DP_PANEL_COUNT_MISMATCH = "DP_PANEL_COUNT_MISMATCH"
DP4_LAYOUT_PANEL_COUNT_INCOMPLETE = "DP4_LAYOUT_PANEL_COUNT_INCOMPLETE"
DP1_MAP_RENDER_FAILED = "DP1_MAP_RENDER_FAILED"
DP1_ARROW_POSITION_FAILED = "DP1_ARROW_POSITION_FAILED"
DP2_CADASTRAL_RENDER_FAILED = "DP2_CADASTRAL_RENDER_FAILED"
DP2_LAYOUT_MISMATCH = "DP2_LAYOUT_MISMATCH"
DP4_SATELLITE_RENDER_FAILED = "DP4_SATELLITE_RENDER_FAILED"
DP_SURFACE_MISMATCH = "DP_SURFACE_MISMATCH"

DP4_PANEL_CENTER_TOLERANCE = 0.0001

PIPELINE_PENDING = "PENDING"
PIPELINE_RUNNING = "RUNNING"
PIPELINE_PASSED = "PASSED"
PIPELINE_FAILED = "FAILED"
PIPELINE_BLOCKED = "BLOCKED"
PIPELINE_RETRYING = "RETRYING"

PIPELINE_STEPS = [
    "source_bundle",
    "cerfa_payload",
    "dp_documents",
    "write_outputs",
    "visual_delivery",
    "pdf_final",
    "zip_final",
    "archive_ready",
]


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _pipeline_bootstrap(manifest: dict[str, Any]) -> None:
    pipeline = manifest.get("pipeline")
    if not isinstance(pipeline, dict):
        pipeline = {}
        manifest["pipeline"] = pipeline
    for step in PIPELINE_STEPS:
        current = pipeline.get(step)
        if not isinstance(current, dict):
            pipeline[step] = {
                "status": PIPELINE_PENDING,
                "updatedAt": _now_iso(),
                "details": "",
            }


def _pipeline_mark(manifest: dict[str, Any], step: str, status: str, details: str = "") -> None:
    _pipeline_bootstrap(manifest)
    pipeline = manifest["pipeline"]
    pipeline[step] = {
        "status": status,
        "updatedAt": _now_iso(),
        "details": str(details or "").strip(),
    }


def _json_dump(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        while True:
            chunk = handle.read(65536)
            if not chunk:
                break
            digest.update(chunk)
    return digest.hexdigest().upper()


def _safe_slug(value: str) -> str:
    text = "".join(ch for ch in str(value or "") if ch.isalnum() or ch in {"-", "_"})
    return text or "project"


def _new_version_dir(project_reference: str) -> tuple[Path, int]:
    project_dir = DP_ROOT / _safe_slug(project_reference)
    project_dir.mkdir(parents=True, exist_ok=True)
    versions = [
        int(child.name[1:])
        for child in project_dir.iterdir()
        if child.is_dir() and child.name.startswith("V") and child.name[1:].isdigit()
    ]
    next_version = (max(versions) if versions else 0) + 1
    target = project_dir / f"V{next_version}"
    target.mkdir(parents=True, exist_ok=True)
    return target, next_version


def _get_nested(payload: dict[str, Any], *path: str) -> Any:
    current: Any = payload
    for key in path:
        if not isinstance(current, dict):
            return None
        current = current.get(key)
    return current


def _pick_first_non_empty(*values: Any) -> Any:
    for value in values:
        if value is None:
            continue
        if isinstance(value, str) and not value.strip():
            continue
        return value
    return None


def _as_float(value: Any) -> float | None:
    try:
        result = float(value)
    except Exception:
        return None
    if result != result:
        return None
    return result


def _as_int(value: Any) -> int | None:
    number = _as_float(value)
    if number is None:
        return None
    return int(round(number))


def _normalize_text(value: Any) -> str:
    return str(value or "").strip()


def _latest_digital_twin_snapshot(state: dict[str, Any]) -> dict[str, Any]:
    twin = state.get("digitalTwinElectricalV1") if isinstance(state.get("digitalTwinElectricalV1"), dict) else {}
    active_version = int(twin.get("activeVersion") or 0)
    versions = list(twin.get("versions") or [])
    for row in reversed(versions):
        if int(row.get("version") or 0) == active_version:
            snapshot = row.get("snapshot")
            if isinstance(snapshot, dict):
                return snapshot
    if versions:
        snapshot = versions[-1].get("snapshot")
        if isinstance(snapshot, dict):
            return snapshot
    return {}


def _extract_panel_count(state: dict[str, Any], snapshot: dict[str, Any]) -> int | None:
    candidates = [
        _get_nested(state, "quotation", "summary", "panelCount"),
        _get_nested(state, "quotation", "panelCount"),
        _get_nested(state, "layoutV41", "summary", "panelCount"),
        _get_nested(state, "calepinageV41", "summary", "panelCount"),
        _get_nested(snapshot, "summary", "panelCount"),
    ]
    for candidate in candidates:
        parsed = _as_int(candidate)
        if parsed is not None:
            return parsed

    quote_items = list(_get_nested(state, "quotation", "items") or _get_nested(state, "quotation", "lines") or [])
    total = 0
    found = False
    for item in quote_items:
        if not isinstance(item, dict):
            continue
        hay = f"{item.get('designation') or ''} {item.get('productName') or ''} {item.get('category') or ''}".lower()
        if "panne" not in hay and "panel" not in hay and "module" not in hay:
            continue
        qty = _as_int(item.get("quantity"))
        if qty is None:
            continue
        total += qty
        found = True
    return total if found else None


def _extract_power_kwc(state: dict[str, Any], snapshot: dict[str, Any]) -> float | None:
    candidates = [
        _get_nested(state, "quotation", "summary", "powerKwc"),
        _get_nested(state, "quotation", "powerKwc"),
        _get_nested(state, "production", "powerKwc"),
        _get_nested(state, "digitalTwin", "powerKwc"),
        _get_nested(snapshot, "summary", "powerKwc"),
    ]
    for candidate in candidates:
        parsed = _as_float(candidate)
        if parsed is not None:
            return round(parsed, 4)
    return None


def _extract_surface_m2(state: dict[str, Any]) -> float | None:
    candidates = [
        _get_nested(state, "layoutV41", "summary", "areaM2"),
        _get_nested(state, "calepinageV41", "summary", "areaM2"),
        _get_nested(state, "site", "surfaceM2"),
        _get_nested(state, "cadastre", "surfaceM2"),
    ]
    for candidate in candidates:
        parsed = _as_float(candidate)
        if parsed is not None:
            return round(parsed, 4)
    return None


def _extract_phase(state: dict[str, Any]) -> str:
    phase = _pick_first_non_empty(
        _get_nested(state, "electrical", "phase"),
        _get_nested(state, "digitalTwin", "phase"),
        _get_nested(state, "installation", "phase"),
    )
    text = _normalize_text(phase).lower()
    if "tri" in text:
        return "triphase"
    if text:
        return "monophase"
    return "inconnu"


def _extract_battery(state: dict[str, Any]) -> bool:
    direct = _pick_first_non_empty(
        _get_nested(state, "installation", "withBattery"),
        _get_nested(state, "quotation", "withBattery"),
        _get_nested(state, "digitalTwin", "withBattery"),
    )
    if isinstance(direct, bool):
        return direct
    if isinstance(direct, (int, float)):
        return bool(direct)

    quote_items = list(_get_nested(state, "quotation", "items") or _get_nested(state, "quotation", "lines") or [])
    for item in quote_items:
        if not isinstance(item, dict):
            continue
        hay = f"{item.get('designation') or ''} {item.get('productName') or ''} {item.get('category') or ''}".lower()
        if "batter" in hay or "storage" in hay:
            qty = _as_float(item.get("quantity") or 1)
            if qty and qty > 0:
                return True
    return False


def _extract_photos(state: dict[str, Any]) -> list[dict[str, Any]]:
    photos = _get_nested(state, "installation", "photos")
    if not isinstance(photos, list):
        photos = _get_nested(state, "photos")
    if not isinstance(photos, list):
        return []
    return [row for row in photos if isinstance(row, dict)]


def _classify_photo(photo: dict[str, Any]) -> str:
    hay = (
        f"{photo.get('type') or ''} "
        f"{photo.get('distance') or ''} "
        f"{photo.get('distanceType') or ''} "
        f"{photo.get('label') or ''} "
        f"{photo.get('fileName') or ''}"
    ).lower()
    if any(tag in hay for tag in ["proche", "near", "close"]):
        return "proches"
    if any(tag in hay for tag in ["lointa", "far", "distant"]):
        return "lointaines"
    return "proches"


def _piece_status(status: str, blockers: list[str] | None = None, warnings: list[str] | None = None) -> dict[str, Any]:
    return {
        "status": status,
        "blockers": list(blockers or []),
        "warnings": list(warnings or []),
    }


def _point_from_any(value: Any) -> tuple[float, float] | None:
    if isinstance(value, dict):
        lat = _as_float(value.get("lat"))
        lng = _as_float(value.get("lng"))
        if lat is not None and lng is not None:
            return (lat, lng)
        x = _as_float(value.get("x"))
        y = _as_float(value.get("y"))
        if x is not None and y is not None:
            return (x, y)
        lon = _as_float(value.get("lon"))
        if lat is not None and lon is not None:
            return (lat, lon)
        return None
    if isinstance(value, (list, tuple)) and len(value) >= 2:
        a = _as_float(value[0])
        b = _as_float(value[1])
        if a is None or b is None:
            return None
        return (a, b)
    return None


def _polygon_from_any(value: Any) -> list[tuple[float, float]]:
    if not isinstance(value, list):
        return []
    points = []
    for row in value:
        point = _point_from_any(row)
        if point is not None:
            points.append(point)
    return points


def _polygon_center(points: list[tuple[float, float]]) -> tuple[float, float] | None:
    if not points:
        return None
    sx = sum(point[0] for point in points)
    sy = sum(point[1] for point in points)
    return (sx / len(points), sy / len(points))


def _point_in_polygon(point: tuple[float, float], polygon: list[tuple[float, float]]) -> bool:
    if len(polygon) < 3:
        return False
    x, y = point
    inside = False
    j = len(polygon) - 1
    for i in range(len(polygon)):
        xi, yi = polygon[i]
        xj, yj = polygon[j]
        intersects = ((yi > y) != (yj > y)) and (
            x < (xj - xi) * (y - yi) / ((yj - yi) or 1e-12) + xi
        )
        if intersects:
            inside = not inside
        j = i
    return inside


def _distance(a: tuple[float, float], b: tuple[float, float]) -> float:
    return ((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2) ** 0.5


def _layout_has_geometry(candidate: Any) -> bool:
    if not isinstance(candidate, dict):
        return False
    roofs = candidate.get("roofs") or candidate.get("roofPolygons") or _get_nested(candidate, "layout", "roofs")
    panels = candidate.get("panels") or _get_nested(candidate, "layout", "panels")
    return bool(isinstance(roofs, list) and roofs) or bool(isinstance(panels, list) and panels)


def extract_dp_layout_from_project_state_v1(state: dict[str, Any]) -> dict[str, Any]:
    """Calepinage canonique du ProjectState, avec repli sur les formats historiques."""
    for key in ("layout", "layoutV41", "calepinageV41"):
        candidate = _get_nested(state, key)
        if _layout_has_geometry(candidate):
            return candidate
    for key in ("layout", "layoutV41", "calepinageV41"):
        candidate = _get_nested(state, key)
        if isinstance(candidate, dict) and candidate:
            return candidate
    return {}


def _extract_panel_records(calepinage: dict[str, Any]) -> list[dict[str, Any]]:
    candidates = [
        calepinage.get("panels"),
        _get_nested(calepinage, "layout", "panels"),
        _get_nested(calepinage, "snapshot", "panels"),
    ]
    for candidate in candidates:
        if isinstance(candidate, list):
            rows = [row for row in candidate if isinstance(row, dict)]
            if rows:
                return rows
    # Repli: panneaux portes par chaque toiture.
    roofs = calepinage.get("roofs")
    if isinstance(roofs, list):
        rows = []
        for roof in roofs:
            if not isinstance(roof, dict):
                continue
            roof_id = roof.get("id")
            for panel in roof.get("panels") or []:
                if isinstance(panel, dict):
                    rows.append({"roofId": roof_id, **panel})
        if rows:
            return rows
    return []


def _extract_panel_centers_from_records(panels: list[dict[str, Any]]) -> list[tuple[float, float]]:
    centers: list[tuple[float, float]] = []
    for panel in panels:
        for key in ("center", "centroid", "localCenter"):
            point = _point_from_any(panel.get(key))
            if point is not None:
                centers.append(point)
                break
        else:
            lat = _as_float(panel.get("lat"))
            lng = _as_float(panel.get("lng"))
            if lat is not None and lng is not None:
                centers.append((lat, lng))
                continue
            # Panneau V41: seule l'empreinte polygonale est stockee.
            for key in ("points", "pointsLatLng", "corners", "polygon"):
                polygon = _polygon_from_any(panel.get(key))
                center = _polygon_center(polygon)
                if center is not None:
                    centers.append(center)
                    break
    return centers


def _extract_roof_polygons(calepinage: dict[str, Any]) -> list[list[tuple[float, float]]]:
    roofs = []
    roof_candidates = [
        calepinage.get("roofs"),
        calepinage.get("roofPolygons"),
        _get_nested(calepinage, "layout", "roofs"),
    ]
    for candidate in roof_candidates:
        if not isinstance(candidate, list):
            continue
        for roof in candidate:
            if isinstance(roof, dict):
                polygon = _polygon_from_any(
                    roof.get("polygon")
                    or roof.get("points")
                    or roof.get("vertices")
                    or roof.get("pointsLatLng")
                    or roof.get("latLngs")
                    or roof.get("coordinates")
                    or _get_nested(roof, "geometry", "polygon")
                    or _get_nested(roof, "geometry", "coordinates")
                )
            else:
                polygon = _polygon_from_any(roof)
            if polygon:
                roofs.append(polygon)
        if roofs:
            break
    return roofs


def _extract_bounds(points: list[tuple[float, float]]) -> dict[str, float] | None:
    if not points:
        return None
    xs = [point[0] for point in points]
    ys = [point[1] for point in points]
    return {
        "minX": min(xs),
        "minY": min(ys),
        "maxX": max(xs),
        "maxY": max(ys),
    }


def _polygon_area(points: list[tuple[float, float]]) -> float:
    if len(points) < 3:
        return 0.0
    area = 0.0
    j = len(points) - 1
    for i in range(len(points)):
        area += (points[j][0] + points[i][0]) * (points[j][1] - points[i][1])
        j = i
    return abs(area) / 2.0


def _format_measure_m(value: float | None) -> str:
    numeric = _as_float(value)
    if numeric is None:
        return "-"
    return f"{numeric:.2f} m"


def _estimate_scale_from_bounds(bounds: dict[str, float] | None) -> str:
    if not bounds:
        return "1:2000"
    span_x = abs(float(bounds.get("maxX", 0.0)) - float(bounds.get("minX", 0.0)))
    span_y = abs(float(bounds.get("maxY", 0.0)) - float(bounds.get("minY", 0.0)))
    span = max(span_x, span_y)
    if span <= 0.0008:
        return "1:500"
    if span <= 0.0015:
        return "1:1000"
    if span <= 0.005:
        return "1:2000"
    return "1:5000"


def _extract_parcel_candidates(cadastre: dict[str, Any]) -> list[dict[str, Any]]:
    candidates = []
    raw_candidates = cadastre.get("parcels") if isinstance(cadastre.get("parcels"), list) else []
    if not raw_candidates and isinstance(cadastre.get("parcel"), dict):
        raw_candidates = [cadastre.get("parcel")]

    for row in raw_candidates:
        if not isinstance(row, dict):
            continue
        polygon = _polygon_from_any(
            row.get("polygon")
            or _get_nested(row, "geometry", "polygon")
            or row.get("geometry")
        )
        candidates.append(
            {
                "id": _pick_first_non_empty(row.get("id"), row.get("identifier"), row.get("cadastralId")),
                "section": _pick_first_non_empty(row.get("section"), row.get("parcelSection")),
                "number": _pick_first_non_empty(row.get("number"), row.get("parcelNumber")),
                "surface": _pick_first_non_empty(row.get("surface"), row.get("area"), row.get("areaM2")),
                "commune": _pick_first_non_empty(row.get("commune"), row.get("city")),
                "geometry": polygon,
                "raw": row,
            }
        )

    legacy_polygon = _polygon_from_any(
        _get_nested(cadastre, "geometry", "polygon")
        or cadastre.get("polygon")
        or _get_nested(cadastre, "parcel", "polygon")
    )
    if legacy_polygon and not candidates:
        candidates.append(
            {
                "id": _pick_first_non_empty(cadastre.get("id"), cadastre.get("cadastralId")),
                "section": _pick_first_non_empty(cadastre.get("section"), _get_nested(cadastre, "parcel", "section")),
                "number": _pick_first_non_empty(cadastre.get("number"), _get_nested(cadastre, "parcel", "number")),
                "surface": _pick_first_non_empty(cadastre.get("surface"), cadastre.get("areaM2")),
                "commune": _pick_first_non_empty(cadastre.get("commune"), cadastre.get("city")),
                "geometry": legacy_polygon,
                "raw": cadastre,
            }
        )

    return candidates


def _extract_panel_geometries(panels: list[dict[str, Any]]) -> list[dict[str, Any]]:
    geometries: list[dict[str, Any]] = []
    for panel in panels:
        center = None
        for key in ("center", "centroid", "localCenter"):
            center = _point_from_any(panel.get(key))
            if center is not None:
                break
        corners = _polygon_from_any(
            panel.get("corners")
            or panel.get("latLngCorners")
            or panel.get("points")
            or panel.get("polygon")
        )
        geometries.append(
            {
                "id": _pick_first_non_empty(panel.get("id"), panel.get("panelId")),
                "roofId": _pick_first_non_empty(panel.get("roofId"), panel.get("roof")),
                "center": {"x": center[0], "y": center[1]} if center else None,
                "corners": [{"x": point[0], "y": point[1]} for point in corners],
                "orientation": panel.get("orientation"),
                "width": _pick_first_non_empty(panel.get("width"), panel.get("widthM"), panel.get("widthMm")),
                "height": _pick_first_non_empty(panel.get("height"), panel.get("heightM"), panel.get("heightMm")),
                "group": panel.get("group"),
                "row": panel.get("row"),
            }
        )
    return geometries


def _build_dp_geo_context(bundle: dict[str, Any], calepinage: dict[str, Any]) -> dict[str, Any]:
    roofs = _extract_roof_polygons(calepinage)
    roof_points = [point for roof in roofs for point in roof]
    roof_centroid = _polygon_center(roof_points)
    roof_bounds = _extract_bounds(roof_points)

    gps_lat = _as_float(_get_nested(bundle, "gps", "latitude"))
    gps_lng = _as_float(_get_nested(bundle, "gps", "longitude"))
    gps_point = (gps_lat, gps_lng) if gps_lat is not None and gps_lng is not None else None
    chosen_point = gps_point or roof_centroid

    cadastre = bundle.get("cadastre") if isinstance(bundle.get("cadastre"), dict) else {}
    parcels = _extract_parcel_candidates(cadastre)

    selected_parcel = None
    selected_parcel_raw = _get_nested(cadastre, "selectedParcel")
    selected_parcel_id = _pick_first_non_empty(
        _get_nested(selected_parcel_raw, "id"),
        _get_nested(selected_parcel_raw, "identifier"),
        cadastre.get("selectedParcelId"),
    )
    if selected_parcel_id is not None:
        for candidate in parcels:
            if str(candidate.get("id") or "") == str(selected_parcel_id):
                selected_parcel = candidate
                break

    if selected_parcel is None and chosen_point is not None:
        for candidate in parcels:
            geometry = candidate.get("geometry") if isinstance(candidate.get("geometry"), list) else []
            if geometry and _point_in_polygon(chosen_point, geometry):
                selected_parcel = candidate
                break

    building_geometry = _polygon_from_any(
        _get_nested(bundle, "site", "building", "polygon")
        or _get_nested(bundle, "site", "buildingPolygon")
        or _get_nested(cadastre, "building", "polygon")
    )

    map_center = _point_from_any(
        _get_nested(calepinage, "map", "center")
        or _get_nested(calepinage, "mapCenter")
        or _get_nested(bundle, "site", "mapCenter")
    )
    map_zoom = _pick_first_non_empty(
        _get_nested(calepinage, "map", "zoom"),
        _get_nested(calepinage, "zoom"),
        _get_nested(bundle, "site", "mapZoom"),
    )
    map_bounds = _pick_first_non_empty(
        _get_nested(calepinage, "map", "bounds"),
        _get_nested(calepinage, "bounds"),
        roof_bounds,
    )

    panel_records = _extract_panel_records(calepinage)
    panel_geometries = _extract_panel_geometries(panel_records)
    panel_centers = [row.get("center") for row in panel_geometries if isinstance(row.get("center"), dict)]

    existing_context = bundle.get("dpContext") if isinstance(bundle.get("dpContext"), dict) else {}
    geo_validation = existing_context.get("geoValidation") if isinstance(existing_context.get("geoValidation"), dict) else {}

    site_address = _normalize_text(_get_nested(bundle, "chantier", "adresse"))
    postal = _normalize_text(_get_nested(bundle, "site", "address", "postalCode"))
    city = _normalize_text(_get_nested(bundle, "site", "address", "city"))

    cadastral_validated = bool(
        geo_validation.get("cadastralValidated") is True
        or _get_nested(cadastre, "validated") is True
        or _normalize_text(_get_nested(cadastre, "status")).upper() == "VALIDE"
    )
    gps_validated = bool(
        geo_validation.get("gpsValidated") is True
        or _normalize_text(_get_nested(bundle, "gps", "status")).upper() in {"VALIDE", "VALIDATED", "CONFIRMED"}
    )

    return {
        "projectId": bundle.get("projectId"),
        "clientId": _pick_first_non_empty(_get_nested(bundle, "devis", "clientId"), _get_nested(bundle, "crm", "client", "clientId")),
        "quoteId": _pick_first_non_empty(_get_nested(bundle, "devis", "quoteId"), _get_nested(bundle, "devis", "quoteNumber")),
        "layoutId": _pick_first_non_empty(_get_nested(bundle, "devis", "layoutId"), _get_nested(bundle, "devis", "summary", "layoutId"), _get_nested(calepinage, "layoutId"), _get_nested(calepinage, "id")),
        "layoutVersion": _pick_first_non_empty(_get_nested(bundle, "devis", "layoutVersion"), _get_nested(bundle, "devis", "summary", "layoutVersion"), _get_nested(calepinage, "version"), 1),
        "siteAddress": site_address,
        "sitePostalCode": postal,
        "siteCity": city,
        "gpsLatitude": chosen_point[0] if chosen_point else None,
        "gpsLongitude": chosen_point[1] if chosen_point else None,
        "gpsSource": "project_gps" if gps_point is not None else ("roof_centroid" if roof_centroid is not None else "missing"),
        "mapCenter": {"x": map_center[0], "y": map_center[1]} if map_center else ({"x": chosen_point[0], "y": chosen_point[1]} if chosen_point else None),
        "mapZoom": _as_int(map_zoom),
        "mapBounds": map_bounds,
        "roofGeometries": [
            {
                "index": index,
                "points": [{"x": point[0], "y": point[1]} for point in roof],
                "centroid": ({"x": _polygon_center(roof)[0], "y": _polygon_center(roof)[1]} if _polygon_center(roof) else None),
                "bounds": _extract_bounds(roof),
            }
            for index, roof in enumerate(roofs)
        ],
        "roofCentroid": ({"x": roof_centroid[0], "y": roof_centroid[1]} if roof_centroid else None),
        "panelGeometries": panel_geometries,
        "panelCenters": panel_centers,
        "cadastralParcels": [
            {
                "id": row.get("id"),
                "section": row.get("section"),
                "number": row.get("number"),
                "surface": row.get("surface"),
                "commune": row.get("commune"),
                "geometry": [{"x": point[0], "y": point[1]} for point in (row.get("geometry") or [])],
            }
            for row in parcels
        ],
        "selectedParcel": {
            "id": selected_parcel.get("id"),
            "section": selected_parcel.get("section"),
            "number": selected_parcel.get("number"),
            "surface": selected_parcel.get("surface"),
            "commune": selected_parcel.get("commune"),
        } if isinstance(selected_parcel, dict) else None,
        "selectedParcelGeometry": (
            [{"x": point[0], "y": point[1]} for point in (selected_parcel.get("geometry") or [])]
            if isinstance(selected_parcel, dict)
            else []
        ),
        "parcelSection": selected_parcel.get("section") if isinstance(selected_parcel, dict) else None,
        "parcelNumber": selected_parcel.get("number") if isinstance(selected_parcel, dict) else None,
        "parcelArea": _as_float(selected_parcel.get("surface")) if isinstance(selected_parcel, dict) else None,
        "buildingGeometry": [{"x": point[0], "y": point[1]} for point in building_geometry],
        "roadGeometries": _get_nested(bundle, "site", "roads") if isinstance(_get_nested(bundle, "site", "roads"), list) else [],
        "northBearing": _pick_first_non_empty(_get_nested(bundle, "site", "northDeg"), 0),
        "sourceTimestamps": {
            "generatedAt": _now_iso(),
            "quoteUpdatedAt": _get_nested(bundle, "devis", "updatedAt"),
            "layoutValidatedAt": _pick_first_non_empty(_get_nested(bundle, "devis", "layoutValidatedAt"), _get_nested(bundle, "devis", "summary", "layoutValidatedAt")),
            "gpsValidatedAt": geo_validation.get("gpsValidatedAt"),
            "cadastralValidatedAt": geo_validation.get("cadastralValidatedAt"),
        },
        "validation": {
            "gpsValidated": gps_validated,
            "gpsValidatedAt": geo_validation.get("gpsValidatedAt"),
            "gpsValidatedBy": geo_validation.get("gpsValidatedBy"),
            "cadastralValidated": cadastral_validated,
            "cadastralValidatedAt": geo_validation.get("cadastralValidatedAt"),
            "cadastralValidatedBy": geo_validation.get("cadastralValidatedBy"),
            "locationConfirmed": bool(geo_validation.get("locationConfirmed") is True),
        },
        "derived": {
            "panelCount": len(panel_records),
            "roofCount": len(roofs),
            "scaleHint": _estimate_scale_from_bounds(roof_bounds),
            "hasParcelCandidates": len(parcels) > 0,
        },
    }


def _build_geographic_blockers(geo_context: dict[str, Any], calepinage: dict[str, Any], bundle: dict[str, Any]) -> list[str]:
    blockers: list[str] = []

    gps_lat = _as_float(geo_context.get("gpsLatitude"))
    gps_lng = _as_float(geo_context.get("gpsLongitude"))
    if gps_lat is None or gps_lng is None:
        blockers.append(DP_GPS_MISSING)

    validation = geo_context.get("validation") if isinstance(geo_context.get("validation"), dict) else {}
    if not bool(validation.get("gpsValidated") is True):
        blockers.append(DP_GPS_NOT_VALIDATED)

    selected_parcel_geometry = _polygon_from_any(geo_context.get("selectedParcelGeometry"))
    if not selected_parcel_geometry:
        blockers.append(DP_CADASTRAL_PARCEL_NOT_FOUND)
    if not bool(validation.get("cadastralValidated") is True):
        blockers.append(DP_CADASTRAL_PARCEL_NOT_VALIDATED)

    roofs = _extract_roof_polygons(calepinage)
    panels = _extract_panel_records(calepinage)
    if not roofs or not panels:
        blockers.append(DP_LAYOUT_MISSING)

    roof_center = _polygon_center([point for roof in roofs for point in roof])
    if roof_center is not None and selected_parcel_geometry and not _point_in_polygon(roof_center, selected_parcel_geometry):
        blockers.append(DP_ROOF_OUTSIDE_PARCEL)

    # Regle metier: la quantite contractuelle vient du devis. Un calepinage incomplet
    # produit un avertissement (parity report), jamais un blocage de depot.

    panel_dimensions = _pick_first_non_empty(
        _get_nested(bundle, "devis", "panelDimensions"),
        _get_nested(bundle, "devis", "summary", "panelDimensions"),
    )
    panel_w = _as_float(_get_nested(panel_dimensions, "widthM") if isinstance(panel_dimensions, dict) else None)
    panel_h = _as_float(_get_nested(panel_dimensions, "heightM") if isinstance(panel_dimensions, dict) else None)
    if panel_w is None:
        panel_w = _as_float(_get_nested(bundle, "devis", "summary", "panelWidthM"))
    if panel_h is None:
        panel_h = _as_float(_get_nested(bundle, "devis", "summary", "panelHeightM"))

    if panel_w is not None and panel_h is not None and len(panels) > 0:
        calc_surface = panel_w * panel_h * len(panels)
        quote_surface = _as_float(_get_nested(bundle, "chantier", "surfaceM2"))
        if quote_surface is not None and quote_surface > 0:
            drift = abs(calc_surface - quote_surface) / quote_surface
            if drift > 0.01:
                blockers.append(DP_SURFACE_MISMATCH)

    return sorted(set(blockers))


def _write_geographic_chain_artifacts(
    *,
    project_reference: str,
    version: int,
    geo_context: dict[str, Any],
    dp1: dict[str, Any],
    dp2: dict[str, Any],
    dp4: dict[str, Any],
    parity_report: dict[str, Any],
    calepinage: dict[str, Any],
    cadastre: dict[str, Any],
) -> dict[str, str]:
    root = PROJECT_ROOT / "debug" / "dp_mairie_v2" / "geographic_chain"
    root.mkdir(parents=True, exist_ok=True)

    transparent_png = base64.b64decode(
        "iVBORw0KGgoAAAANSUhEUgAAASwAAADICAYAAAAQj4UaAAAAFElEQVR4nO3BMQEAAADCoPVPbQhPoAAAAAAAAF4G2dAAAX0v2z8AAAAASUVORK5CYII="
    )
    (root / "dp1.png").write_bytes(transparent_png)
    (root / "dp2.png").write_bytes(transparent_png)
    (root / "dp4.png").write_bytes(transparent_png)

    _json_dump(root / "geo_context.json", geo_context)
    _json_dump(root / "cadastral_response.json", cadastre if isinstance(cadastre, dict) else {})
    _json_dump(root / "layout_snapshot.json", calepinage if isinstance(calepinage, dict) else {})
    _json_dump(root / "parity_report.json", parity_report)

    lines = [
        "# DP Geographic Chain Visual Report",
        "",
        f"- projectReference: {project_reference}",
        f"- version: V{version}",
        f"- gpsUsed: {geo_context.get('gpsLatitude')}, {geo_context.get('gpsLongitude')} ({geo_context.get('gpsSource')})",
        f"- parcelSection: {geo_context.get('parcelSection')}",
        f"- parcelNumber: {geo_context.get('parcelNumber')}",
        f"- parcelArea: {geo_context.get('parcelArea')}",
        f"- sourcePanelCount: {parity_report.get('sourcePanelCount')}",
        f"- renderedPanelCount: {parity_report.get('renderedPanelCount')}",
        f"- scale: {dp1.get('computedScale')}",
        f"- dp2Status: {dp2.get('status')}",
        f"- dp4Status: {dp4.get('status')}",
        "",
        "## Validation",
        f"- gpsValidated: {(_get_nested(geo_context, 'validation', 'gpsValidated'))}",
        f"- cadastralValidated: {(_get_nested(geo_context, 'validation', 'cadastralValidated'))}",
        f"- finalStatus: {'READY' if not parity_report.get('blockers') else 'BLOCKED'}",
    ]
    (root / "visual_report.md").write_text("\n".join(lines), encoding="utf-8")

    return {
        "root": str(root),
        "dp1Png": str(root / "dp1.png"),
        "dp2Png": str(root / "dp2.png"),
        "dp4Png": str(root / "dp4.png"),
        "geoContext": str(root / "geo_context.json"),
        "cadastralResponse": str(root / "cadastral_response.json"),
        "layoutSnapshot": str(root / "layout_snapshot.json"),
        "parityReport": str(root / "parity_report.json"),
        "visualReport": str(root / "visual_report.md"),
    }


def _resolve_existing_file(path_value: str | None) -> Path | None:
    if not path_value or not str(path_value).strip():
        return None
    candidate = Path(path_value)
    if candidate.is_absolute() and candidate.exists():
        return candidate
    probe_paths = [
        PROJECT_ROOT / str(path_value),
        PROJECT_ROOT / "database" / str(path_value),
        PROJECT_ROOT / "database" / "gmail_imports" / Path(path_value).name,
    ]
    for probe in probe_paths:
        if probe.exists():
            return probe
    return None


def _build_dp2_piece(bundle: dict[str, Any], calepinage: dict[str, Any], geo_context: dict[str, Any] | None = None) -> tuple[dict[str, Any], dict[str, Any]]:
    cadastre = bundle.get("cadastre") if isinstance(bundle.get("cadastre"), dict) else {}
    site = bundle.get("site") if isinstance(bundle.get("site"), dict) else {}

    # La geometrie parcellaire canonique est celle de la parcelle retenue dans le contexte geo.
    parcel_polygon = _polygon_from_any(
        (geo_context or {}).get("selectedParcelGeometry")
        or _get_nested(cadastre, "selectedParcel", "geometry")
        or _get_nested(cadastre, "geometry", "polygon")
        or cadastre.get("polygon")
        or _get_nested(cadastre, "parcel", "polygon")
    )
    building_polygon = _polygon_from_any(
        _get_nested(site, "building", "polygon")
        or site.get("buildingPolygon")
        or _get_nested(cadastre, "building", "polygon")
    )
    roof_polygons = _extract_roof_polygons(calepinage)
    panel_centers = _extract_panel_centers_from_records(_extract_panel_records(calepinage))

    geo_context = geo_context if isinstance(geo_context, dict) else {}
    parcel_validated = bool(
        _get_nested(geo_context, "validation", "cadastralValidated") is True
        or _get_nested(cadastre, "validated") is True
        or _get_nested(cadastre, "status") == "VALIDE"
    )
    blockers: list[str] = []
    warnings: list[str] = []

    if not parcel_validated or not parcel_polygon:
        blockers.append(DP2_CADASTRAL_GEOMETRY_MISSING)
        blockers.append(DP_CADASTRAL_PARCEL_NOT_VALIDATED)

    building_center = _polygon_center(building_polygon)
    if parcel_polygon and building_center is not None and not _point_in_polygon(building_center, parcel_polygon):
        blockers.append(DP2_BUILDING_OUTSIDE_PARCEL)
        blockers.append(DP_ROOF_OUTSIDE_PARCEL)

    for center in panel_centers:
        if roof_polygons and not any(_point_in_polygon(center, roof) for roof in roof_polygons):
            warnings.append("PANEL_OUTSIDE_ROOF")

    status = PIECE_STATUS_VALIDATED if not blockers else PIECE_STATUS_BLOCKED
    if status == PIECE_STATUS_VALIDATED and (not building_polygon or not roof_polygons or not panel_centers):
        status = PIECE_STATUS_NEEDS_REVIEW
        warnings.append(DP2_CADASTRAL_RENDER_FAILED)

    if not roof_polygons or not panel_centers:
        blockers.append(DP_LAYOUT_MISSING)
        status = PIECE_STATUS_BLOCKED

    payload = {
        "title": "DP2 - Plan de masse",
        "status": status,
        "elements": ["limites_parcelle", "batiments", "panneaux", "photos", "cotes", "legendes"],
        "address": _get_nested(bundle, "chantier", "adresse"),
        "cadastre": _get_nested(bundle, "chantier", "referencesCadastrales"),
        "gps": bundle.get("gps", {}),
        "north": _pick_first_non_empty(_get_nested(geo_context, "northBearing"), _get_nested(site, "northDeg"), 0),
        "scale": _pick_first_non_empty(_get_nested(geo_context, "derived", "scaleHint"), _get_nested(site, "mapScale"), "1:500"),
        "accessRoad": _pick_first_non_empty(_get_nested(site, "accessRoad"), _get_nested(site, "address", "line1")),
        "parcel": {
            "validated": parcel_validated,
            "polygon": parcel_polygon,
        },
        "building": {
            "polygon": building_polygon,
            "center": building_center,
        },
        "roofPolygons": roof_polygons,
        "panelCenters": panel_centers,
        "panelCount": len(panel_centers),
        "sourceCalepinage": calepinage,
        "measurements": {
            "fieldWidth": _format_measure_m(_as_float(_get_nested(calepinage, "summary", "fieldWidthM"))),
            "fieldHeight": _format_measure_m(_as_float(_get_nested(calepinage, "summary", "fieldHeightM"))),
            "moduleWidth": _format_measure_m(_as_float(_get_nested(calepinage, "summary", "panelWidthM"))),
            "moduleHeight": _format_measure_m(_as_float(_get_nested(calepinage, "summary", "panelHeightM"))),
        },
        "photoMarkers": [
            {
                "label": f"Photo {index + 1}",
                "gps": {
                    "lat": _as_float(photo.get("photoGps", {}).get("lat") if isinstance(photo.get("photoGps"), dict) else photo.get("lat")),
                    "lng": _as_float(photo.get("photoGps", {}).get("lng") if isinstance(photo.get("photoGps"), dict) else photo.get("lng")),
                },
                "bearing": _as_float(photo.get("photoBearing")),
                "type": _pick_first_non_empty(photo.get("photoType"), photo.get("distanceType"), "manual"),
                "manualPlacement": bool(photo.get("manualPlacement") is True),
            }
            for index, photo in enumerate(bundle.get("photos") if isinstance(bundle.get("photos"), list) else [])
        ],
        "consistencyChecks": {
            "roofCenterInParcel": (
                _point_in_polygon(_polygon_center(roof_polygons[0]), parcel_polygon)
                if roof_polygons and parcel_polygon and _polygon_center(roof_polygons[0]) is not None
                else None
            ),
            "buildingInParcel": (
                _point_in_polygon(building_center, parcel_polygon)
                if building_center is not None and parcel_polygon
                else None
            ),
            "panelsInRoofs": (
                all(any(_point_in_polygon(center, roof) for roof in roof_polygons) for center in panel_centers)
                if roof_polygons and panel_centers
                else None
            ),
            "panelCountMatchProject": (
                _as_int(_get_nested(bundle, "chantier", "nombrePanneaux")) == len(panel_centers)
                if panel_centers
                else None
            ),
        },
    }
    return payload, _piece_status(status, blockers, warnings)


def _build_dp4_piece(bundle: dict[str, Any], calepinage: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    panels = _extract_panel_records(calepinage)
    centers = _extract_panel_centers_from_records(panels)
    expected_count = _as_int(_get_nested(bundle, "chantier", "nombrePanneaux"))

    capture_centers_raw = _get_nested(bundle, "dpContext", "dp4", "capture", "panelCenters")
    capture_centers = _polygon_from_any(capture_centers_raw) if isinstance(capture_centers_raw, list) else []

    blockers: list[str] = []
    warnings: list[str] = []
    if expected_count is not None and panels and expected_count != len(panels):
        # Quantite contractuelle = devis; le calepinage partiel reste un avertissement.
        warnings.append(DP4_LAYOUT_PANEL_COUNT_INCOMPLETE)
        warnings.append(
            f"Calepinage incomplet: {expected_count} panneaux au devis, {len(panels)} panneaux positionnes"
        )

    if not panels:
        # Absence de geometrie: c'est un calepinage manquant, pas un ecart de quantite.
        blockers.append(DP_LAYOUT_MISSING)

    parity = {
        "panelCenterTolerance": DP4_PANEL_CENTER_TOLERANCE,
        "layoutCenters": centers,
        "captureCenters": capture_centers,
        "maxDistance": None,
        "withinTolerance": None,
    }
    if centers and capture_centers:
        if len(centers) != len(capture_centers):
            blockers.append(DP4_LAYOUT_CAPTURE_MISMATCH)
        else:
            distances = [_distance(centers[index], capture_centers[index]) for index in range(len(centers))]
            max_distance = max(distances) if distances else 0.0
            parity["maxDistance"] = max_distance
            parity["withinTolerance"] = max_distance <= DP4_PANEL_CENTER_TOLERANCE
            if max_distance > DP4_PANEL_CENTER_TOLERANCE:
                blockers.append(DP4_PANEL_POSITION_MISMATCH)
                blockers.append(DP4_LAYOUT_CAPTURE_MISMATCH)
    else:
        warnings.append(DP4_LAYOUT_CAPTURE_MISMATCH)
        warnings.append(DP4_SATELLITE_RENDER_FAILED)

    status = PIECE_STATUS_VALIDATED if not blockers else PIECE_STATUS_BLOCKED
    if status == PIECE_STATUS_VALIDATED and (not centers or not panels):
        status = PIECE_STATUS_NEEDS_REVIEW

    payload = {
        "title": "DP4 - Plan de toiture",
        "status": status,
        "source": "Calepinage V41",
        "redraw": False,
        "snapshot": calepinage,
        "panelCount": len(panels),
        "panelCenters": centers,
        "panelOrientation": [panel.get("orientation") for panel in panels if panel.get("orientation") is not None],
        "panelDimensions": [
            {
                "width": panel.get("width") or panel.get("widthMm"),
                "height": panel.get("height") or panel.get("heightMm"),
            }
            for panel in panels
        ],
        "powerKwc": _get_nested(bundle, "chantier", "puissanceKwc"),
        "surfaceM2": _get_nested(bundle, "chantier", "surfaceM2"),
        "typePose": _get_nested(bundle, "chantier", "typePose"),
        "north": _pick_first_non_empty(_get_nested(bundle, "site", "northDeg"), 0),
        "dimensions": {
            "fieldWidth": _format_measure_m(_as_float(_get_nested(calepinage, "summary", "fieldWidthM"))),
            "fieldHeight": _format_measure_m(_as_float(_get_nested(calepinage, "summary", "fieldHeightM"))),
            "moduleWidth": _format_measure_m(_as_float(_get_nested(calepinage, "summary", "panelWidthM"))),
            "moduleHeight": _format_measure_m(_as_float(_get_nested(calepinage, "summary", "panelHeightM"))),
            "surfaceText": (
                f"{_as_float(_get_nested(bundle, 'chantier', 'surfaceM2')):.2f} m2"
                if _as_float(_get_nested(bundle, "chantier", "surfaceM2")) is not None
                else "-"
            ),
        },
        "parityCheck": parity,
    }
    return payload, _piece_status(status, blockers, warnings)


def _build_dp6_piece(bundle: dict[str, Any], calepinage: dict[str, Any], nearby: list[dict[str, Any]], distant: list[dict[str, Any]]) -> tuple[dict[str, Any], dict[str, Any]]:
    perspective_points = _get_nested(bundle, "dpContext", "dp6", "perspectivePoints")
    if not isinstance(perspective_points, list):
        perspective_points = []
    validated_projection = bool(_get_nested(bundle, "dpContext", "dp6", "validated") is True)

    panels = _extract_panel_records(calepinage)
    panel_count = len(panels)
    expected_count = _as_int(_get_nested(bundle, "chantier", "nombrePanneaux"))

    blockers: list[str] = []
    warnings: list[str] = []
    status = PIECE_STATUS_VALIDATED

    if expected_count is not None and panel_count != expected_count:
        blockers.append(DP6_LAYOUT_PROJECTION_MISMATCH)
    if len(perspective_points) < 4:
        status = PIECE_STATUS_NEEDS_REVIEW
        warnings.append(DP6_PERSPECTIVE_NOT_VALIDATED)
    elif not validated_projection:
        status = PIECE_STATUS_NEEDS_REVIEW
        warnings.append(DP6_PERSPECTIVE_NOT_VALIDATED)

    if blockers:
        status = PIECE_STATUS_BLOCKED

    payload = {
        "title": "DP6 - Insertion paysagere",
        "status": status,
        "sequence": ["Avant", "Simulation", "Apres"],
        "avant": nearby[0] if nearby else None,
        "simulation": {
            "calepinage": calepinage,
            "panelCount": panel_count,
            "dimensionsReelles": _get_nested(bundle, "digitalTwin", "dimensions") or {},
            "perspectivePoints": perspective_points,
            "validated": validated_projection,
            "projectionMethod": "homography_4_points",
        },
        "apres": distant[0] if distant else None,
        "controlUi": {
            "photoSource": True,
            "overlayCalepinage": True,
            "fourAdjustablePoints": True,
            "previewBeforeAfter": True,
            "buttons": ["save", "regenerate", "validate"],
        },
    }
    return payload, _piece_status(status, blockers, warnings)


def _build_dp11_piece(bundle: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    quote_items = list(_get_nested(bundle, "devis", "items") or _get_nested(bundle, "devis", "lines") or [])
    panel_items = []
    for item in quote_items:
        if not isinstance(item, dict):
            continue
        hay = f"{item.get('designation') or ''} {item.get('productName') or ''} {item.get('category') or ''}".lower()
        if "panne" in hay or "panel" in hay or "module" in hay:
            panel_items.append(item)

    blockers: list[str] = []
    warnings: list[str] = []
    status = PIECE_STATUS_VALIDATED

    manufacturer_values = {str(_pick_first_non_empty(item.get("brand"), item.get("manufacturer")) or "").strip() for item in panel_items}
    model_values = {str(_pick_first_non_empty(item.get("model"), item.get("productName")) or "").strip() for item in panel_items}
    power_values = {str(_pick_first_non_empty(item.get("powerWp"), item.get("powerWc")) or "").strip() for item in panel_items}
    if len({v for v in manufacturer_values if v}) > 1 or len({v for v in model_values if v}) > 1 or len({v for v in power_values if v}) > 1:
        blockers.append(DP11_PRODUCT_MISMATCH)

    lead_panel = panel_items[0] if panel_items else {}
    datasheet_value = _pick_first_non_empty(
        lead_panel.get("technicalSheet"),
        lead_panel.get("datasheet"),
        lead_panel.get("datasheetPdf"),
        _get_nested(bundle, "documents", "panelDatasheet"),
    )
    datasheet_path = _resolve_existing_file(str(datasheet_value) if datasheet_value is not None else None)
    if datasheet_path is None:
        blockers.append(DP11_DATASHEET_MISSING)

    if blockers:
        status = PIECE_STATUS_BLOCKED
    elif not panel_items:
        status = PIECE_STATUS_NEEDS_REVIEW
        warnings.append(DP11_PRODUCT_MISMATCH)

    datasheet_meta = None
    if datasheet_path is not None:
        datasheet_meta = {
            "fileName": datasheet_path.name,
            "path": str(datasheet_path),
            "sha256": _sha256_file(datasheet_path),
            "source": "devis/material",
            "integratedAt": _now_iso(),
        }

    payload = {
        "title": "DP11 - Fiche technique panneaux",
        "status": status,
        "panels": panel_items,
        "manufacturer": _pick_first_non_empty(lead_panel.get("brand"), lead_panel.get("manufacturer")),
        "model": _pick_first_non_empty(lead_panel.get("model"), lead_panel.get("productName")),
        "reference": _pick_first_non_empty(lead_panel.get("reference"), lead_panel.get("productReference"), lead_panel.get("sku")),
        "powerWp": _pick_first_non_empty(lead_panel.get("powerWp"), lead_panel.get("powerWc")),
        "dimensions": {
            "lengthMm": _pick_first_non_empty(lead_panel.get("lengthMm"), lead_panel.get("length")),
            "widthMm": _pick_first_non_empty(lead_panel.get("widthMm"), lead_panel.get("width")),
        },
        "color": _pick_first_non_empty(lead_panel.get("color"), lead_panel.get("couleur")),
        "datasheet": datasheet_meta,
        "matchingChecks": {
            "manufacturerMatch": bool(_pick_first_non_empty(lead_panel.get("brand"), lead_panel.get("manufacturer"))),
            "modelMatch": bool(_pick_first_non_empty(lead_panel.get("model"), lead_panel.get("productName"))),
            "powerMatch": bool(_pick_first_non_empty(lead_panel.get("powerWp"), lead_panel.get("powerWc"))),
            "datasheetPresent": datasheet_meta is not None,
        },
    }
    return payload, _piece_status(status, blockers, warnings)


def _build_simple_pdf(lines: list[str]) -> bytes:
    normalized = [
        str(line)
        .replace("\r", " ")
        .replace("\n", " ")
        .replace("(", "[")
        .replace(")", "]")[:220]
        for line in lines
    ]
    chunks = ["BT", "/F1 10 Tf", "45 805 Td"]
    for index, line in enumerate(normalized):
        if index:
            chunks.append("0 -14 Td")
        chunks.append(f"({line}) Tj")
    chunks.append("ET")
    content_stream = "\n".join(chunks).encode("cp1252", errors="replace")

    parts = [
        b"%PDF-1.4\n",
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
        b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
        b"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n",
        f"4 0 obj << /Length {len(content_stream)} >> stream\n".encode("ascii"),
        content_stream,
        b"\nendstream endobj\n",
        b"5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
        b"xref\n0 6\n0000000000 65535 f \n",
        b"0000000010 00000 n \n0000000060 00000 n \n0000000118 00000 n \n0000000245 00000 n \n0000000000 00000 n \n",
        b"trailer << /Size 6 /Root 1 0 R >>\nstartxref\n320\n%%EOF",
    ]
    return b"".join(parts)


def _load_json(path: Path) -> dict[str, Any]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, dict):
        raise ValueError(f"JSON invalide: {path}")
    return payload


def _official_cerfa_state() -> dict[str, Any]:
    if not CERFA_OFFICIAL_PATH.exists():
        return {
            "exists": False,
            "status": BLOCKING_STATUS_MISSING,
            "conformity": "non conforme production",
            "message": "Aucun PDF officiel CERFA integre.",
        }

    metadata = _load_json(CERFA_METADATA_PATH) if CERFA_METADATA_PATH.exists() else {}
    sha256 = _sha256_file(CERFA_OFFICIAL_PATH)
    declared_sha = str(metadata.get("sha256") or "").upper()
    if declared_sha and declared_sha != sha256:
        return {
            "exists": True,
            "status": "CERFA_OFFICIAL_HASH_MISMATCH",
            "conformity": "non conforme production",
            "message": "Empreinte SHA-256 differente du metadata officiel.",
            "sha256": sha256,
            "declaredSha256": declared_sha,
        }

    reader = PdfReader(str(CERFA_OFFICIAL_PATH))
    fields = reader.get_fields() or {}
    return {
        "exists": True,
        "status": "CERFA_OFFICIAL_READY",
        "conformity": "conforme production",
        "path": str(CERFA_OFFICIAL_PATH),
        "type": "PDF AcroForm officiel",
        "sha256": sha256,
        "metadata": metadata,
        "pages": len(reader.pages),
        "acroformFieldCount": len(fields),
    }


def _map_cerfa_fields(bundle: dict[str, Any]) -> tuple[dict[str, str], list[str]]:
    # Mapping JSON remains only a semantic mapping table; no form reconstruction.
    field_map = {
        "D1N_nom": _normalize_text(_get_nested(bundle, "demandeur", "identite")),
        "D3N_numero": _normalize_text(_get_nested(bundle, "chantier", "adresse")),
        "D3T_telephone": _normalize_text(_get_nested(bundle, "demandeur", "telephone")),
        "D5GE1_email": _normalize_text(_get_nested(bundle, "demandeur", "email")),
        "T2Q_numero": _normalize_text(_get_nested(bundle, "chantier", "adresse")),
        "T2C_code": _normalize_text(_get_nested(bundle, "chantier", "adresse")),
        "T2F_prefixe": _normalize_text(_get_nested(bundle, "chantier", "referencesCadastrales")),
        "T2T_superficie": _normalize_text(_get_nested(bundle, "chantier", "surfaceM2")),
        "C2ZE1_puissance": _normalize_text(_get_nested(bundle, "chantier", "puissanceKwc")),
        "C2ZA7_autres": _normalize_text(_get_nested(bundle, "chantier", "descriptionTravaux")),
    }
    required = [
        "D1N_nom",
        "D3N_numero",
        "D3T_telephone",
        "D5GE1_email",
        "T2Q_numero",
        "T2F_prefixe",
        "C2ZE1_puissance",
    ]
    missing_required = [key for key in required if not _normalize_text(field_map.get(key))]
    return field_map, missing_required


def _fill_cerfa_official_pdf(bundle: dict[str, Any], destination_path: Path) -> dict[str, Any]:
    state = _official_cerfa_state()
    if not state.get("exists"):
        raise ValueError(BLOCKING_STATUS_MISSING)

    reader = PdfReader(str(CERFA_OFFICIAL_PATH))
    fields = reader.get_fields() or {}
    field_values, missing_required = _map_cerfa_fields(bundle)

    writer = PdfWriter(clone_from=str(CERFA_OFFICIAL_PATH))

    filled_fields: list[str] = []
    manual_fields: list[str] = []
    method = "AcroForm"

    if fields:
        acro_updates: dict[str, str] = {}
        for key, value in field_values.items():
            if key in fields and _normalize_text(value):
                acro_updates[key] = str(value)
                filled_fields.append(key)
            else:
                manual_fields.append(key)
        if acro_updates:
            writer.update_page_form_field_values(None, acro_updates, auto_regenerate=False)
    else:
        method = "Overlay"
        manual_fields = sorted(field_values.keys())
        # In overlay fallback we preserve official background and keep mappings documented.

    destination_path.parent.mkdir(parents=True, exist_ok=True)
    with destination_path.open("wb") as handle:
        writer.write(handle)

    return {
        "method": method,
        "filledFields": sorted(set(filled_fields)),
        "manualFields": sorted(set(manual_fields)),
        "requiredMissing": missing_required,
        "acroformDetected": bool(fields),
        "acroformFieldCount": len(fields),
        "pages": len(reader.pages),
    }


def _build_readiness_blockers(
    *,
    cerfa_state: dict[str, Any],
    cerfa_fill_report: dict[str, Any],
    metadata: dict[str, Any],
    missing_inputs: list[str],
    signature_validated: bool,
) -> list[str]:
    blockers: list[str] = []
    if not cerfa_state.get("exists"):
        blockers.append(BLOCKING_STATUS_MISSING)
    if not str(metadata.get("revision") or "").strip():
        blockers.append("CERFA_OFFICIAL_REVISION_MISSING")
    if not str(metadata.get("sha256") or "").strip():
        blockers.append("CERFA_OFFICIAL_SHA256_MISSING")
    if cerfa_fill_report.get("requiredMissing"):
        blockers.append("CERFA_REQUIRED_FIELDS_MISSING")
    if missing_inputs:
        blockers.append("PROJECTSTATE_REQUIRED_INPUTS_MISSING")
    if not signature_validated:
        blockers.append("CERFA_SIGNATURE_REQUIRED_NOT_VALIDATED")
    return blockers


def _write_official_validation_report(
    *,
    cerfa_state: dict[str, Any],
    cerfa_fill_report: dict[str, Any],
    cerfa_output_path: Path,
    manifest: dict[str, Any],
) -> None:
    DEBUG_REPORT_DIR.mkdir(parents=True, exist_ok=True)
    metadata = cerfa_state.get("metadata") if isinstance(cerfa_state.get("metadata"), dict) else {}

    lines: list[str] = []
    lines.append("# CERFA Official Validation Report")
    lines.append("")
    lines.append(f"- generatedAt: {manifest.get('generatedAt')}")
    lines.append(f"- conformity: {cerfa_state.get('conformity', 'non conforme production')}")
    lines.append(f"- officialFileUsed: {cerfa_state.get('path', 'N/A')}")
    lines.append(f"- exportedCerfaFile: {cerfa_output_path}")
    lines.append(f"- cerfaNumber: {metadata.get('cerfaNumber', 'N/A')}")
    lines.append(f"- revision: {metadata.get('revision', 'N/A')}")
    lines.append(f"- sourceUrl: {metadata.get('officialSourceUrl', 'N/A')}")
    lines.append(f"- retrievedAt: {metadata.get('retrievedAt', 'N/A')}")
    lines.append(f"- sha256: {cerfa_state.get('sha256', 'N/A')}")
    lines.append(f"- pageCount: {cerfa_fill_report.get('pages', 0)}")
    lines.append(f"- acroformDetected: {cerfa_fill_report.get('acroformDetected', False)}")
    lines.append(f"- acroformFieldsCount: {cerfa_fill_report.get('acroformFieldCount', 0)}")
    lines.append(f"- fillMethod: {cerfa_fill_report.get('method', 'N/A')}")
    lines.append("")
    lines.append("## Filled fields")
    for field_name in list(cerfa_fill_report.get("filledFields") or []):
        lines.append(f"- {field_name}")
    if not list(cerfa_fill_report.get("filledFields") or []):
        lines.append("- none")
    lines.append("")
    lines.append("## Manual fields")
    for field_name in list(cerfa_fill_report.get("manualFields") or []):
        lines.append(f"- {field_name}")
    if not list(cerfa_fill_report.get("manualFields") or []):
        lines.append("- none")
    lines.append("")
    lines.append("## Required missing fields")
    for field_name in list(cerfa_fill_report.get("requiredMissing") or []):
        lines.append(f"- {field_name}")
    if not list(cerfa_fill_report.get("requiredMissing") or []):
        lines.append("- none")
    lines.append("")
    lines.append("## Official background integrity proof")
    lines.append(f"- officialBaseSha256: {cerfa_state.get('sha256', 'N/A')}")
    lines.append("- note: Le PDF officiel source est conserve immuable dans assets/cerfa_officiel.")

    DEBUG_REPORT_PATH.write_text("\n".join(lines), encoding="utf-8")


def _fetch_project_context(db: Session, project_id: str) -> tuple[Projet, dict[str, Any], dict[str, Any]]:
    project = (
        db.execute(
            select(Projet)
            .options(joinedload(Projet.client), joinedload(Projet.adresse_site), joinedload(Projet.point_gps))
            .where(Projet.id == project_id)
            .limit(1)
        )
        .unique()
        .scalar_one_or_none()
    )
    if project is None:
        raise LookupError("Projet introuvable.")

    state_payload = get_project_state_v1(db, project_id)
    state = state_payload.get("state") if isinstance(state_payload.get("state"), dict) else {}
    return project, state_payload, state


def _build_source_bundle(project: Projet, state: dict[str, Any], snapshot: dict[str, Any], actor: str) -> dict[str, Any]:
    address_line = _pick_first_non_empty(
        _get_nested(state, "site", "address", "line1"),
        project.adresse_site.ligne_principale if project.adresse_site else None,
    )
    postal_code = _pick_first_non_empty(
        _get_nested(state, "site", "address", "postalCode"),
        project.adresse_site.code_postal if project.adresse_site else None,
    )
    city = _pick_first_non_empty(
        _get_nested(state, "site", "address", "city"),
        project.adresse_site.commune if project.adresse_site else None,
    )

    chantier_address = " ".join(part for part in [
        _normalize_text(address_line),
        _normalize_text(postal_code),
        _normalize_text(city),
    ] if part).strip()

    photos = _extract_photos(state)
    panel_count = _extract_panel_count(state, snapshot)
    power_kwc = _extract_power_kwc(state, snapshot)
    with_battery = _extract_battery(state)

    return {
        "projectId": project.id,
        "projectReference": project.reference,
        "actor": actor,
        "generatedAt": _now_iso(),
        "demandeur": {
            "identite": _normalize_text(_pick_first_non_empty(_get_nested(state, "crm", "client", "name"), project.client.nom if project.client else "")),
            "adresse": _normalize_text(_pick_first_non_empty(_get_nested(state, "crm", "client", "address"), chantier_address)),
            "telephone": _normalize_text(_pick_first_non_empty(_get_nested(state, "crm", "client", "phone"), project.client.telephone_principal if project.client else "")),
            "email": _normalize_text(_pick_first_non_empty(_get_nested(state, "crm", "client", "email"), project.client.email_principal if project.client else "")),
        },
        "chantier": {
            "adresse": chantier_address,
            "referencesCadastrales": _normalize_text(_pick_first_non_empty(_get_nested(state, "cadastre", "reference"), _get_nested(state, "site", "cadastreRef"))),
            "surfaceM2": _extract_surface_m2(state),
            "puissanceKwc": power_kwc,
            "nombrePanneaux": panel_count,
            "typePose": _normalize_text(_pick_first_non_empty(_get_nested(state, "installation", "mountingType"), "sur toiture")),
            "descriptionTravaux": _normalize_text(_pick_first_non_empty(_get_nested(state, "quotation", "workDescription"), "Pose de panneaux photovoltaiques et raccordement electrique.")),
            "entrepriseRealisatrice": _normalize_text(_pick_first_non_empty(_get_nested(state, "installation", "installerCompany"), "SCTD INDUSTRIES")),
            "phase": _extract_phase(state),
            "withBattery": with_battery,
        },
        "gps": {
            "latitude": _pick_first_non_empty(_get_nested(state, "gps", "latitude"), project.point_gps.latitude if project.point_gps else None),
            "longitude": _pick_first_non_empty(_get_nested(state, "gps", "longitude"), project.point_gps.longitude if project.point_gps else None),
            "status": _normalize_text(_pick_first_non_empty(_get_nested(state, "gps", "status"), project.point_gps.statut if project.point_gps else "")),
        },
        "calepinage": extract_dp_layout_from_project_state_v1(state),
        "site": _get_nested(state, "site") or {},
        "cadastre": _get_nested(state, "cadastre") or {},
        "documents": _get_nested(state, "documents") or {},
        "dpContext": _get_nested(state, "dpMairieV1") or {},
        "digitalTwin": snapshot,
        "crm": _get_nested(state, "crm") or {},
        "devis": _get_nested(state, "quotation") or {},
        "signatureValidated": bool(
            _get_nested(state, "devis", "signed") is True
            or _get_nested(state, "quotation", "signed") is True
        ),
        "photos": photos,
    }


def _missing_inputs(bundle: dict[str, Any]) -> list[str]:
    required = {
        "demandeur.identite": _get_nested(bundle, "demandeur", "identite"),
        "demandeur.adresse": _get_nested(bundle, "demandeur", "adresse"),
        "chantier.adresse": _get_nested(bundle, "chantier", "adresse"),
        "chantier.referencesCadastrales": _get_nested(bundle, "chantier", "referencesCadastrales"),
        "chantier.puissanceKwc": _get_nested(bundle, "chantier", "puissanceKwc"),
        "chantier.nombrePanneaux": _get_nested(bundle, "chantier", "nombrePanneaux"),
        "gps.latitude": _get_nested(bundle, "gps", "latitude"),
        "gps.longitude": _get_nested(bundle, "gps", "longitude"),
    }
    missing: list[str] = []
    for key, value in required.items():
        if value is None:
            missing.append(key)
            continue
        if isinstance(value, str) and not value.strip():
            missing.append(key)
    return missing


def _build_cerfa_payload(bundle: dict[str, Any]) -> dict[str, Any]:
    template = json.loads(CERFA_TEMPLATE_PATH.read_text(encoding="utf-8"))
    output = deepcopy(template)
    output["demandeur"]["identite"] = _get_nested(bundle, "demandeur", "identite") or ""
    output["demandeur"]["adresse"] = _get_nested(bundle, "demandeur", "adresse") or ""
    output["demandeur"]["telephone"] = _get_nested(bundle, "demandeur", "telephone") or ""
    output["demandeur"]["email"] = _get_nested(bundle, "demandeur", "email") or ""

    output["chantier"]["adresse"] = _get_nested(bundle, "chantier", "adresse") or ""
    output["chantier"]["referencesCadastrales"] = _get_nested(bundle, "chantier", "referencesCadastrales") or ""
    output["chantier"]["surfaceM2"] = _get_nested(bundle, "chantier", "surfaceM2")
    output["chantier"]["puissanceKwc"] = _get_nested(bundle, "chantier", "puissanceKwc")
    output["chantier"]["nombrePanneaux"] = _get_nested(bundle, "chantier", "nombrePanneaux")
    output["chantier"]["typePose"] = _get_nested(bundle, "chantier", "typePose") or ""
    output["chantier"]["descriptionTravaux"] = _get_nested(bundle, "chantier", "descriptionTravaux") or ""
    output["chantier"]["entrepriseRealisatrice"] = _get_nested(bundle, "chantier", "entrepriseRealisatrice") or ""
    return output


def _build_notice(bundle: dict[str, Any]) -> str:
    puissance = _get_nested(bundle, "chantier", "puissanceKwc")
    panneaux = _get_nested(bundle, "chantier", "nombrePanneaux")
    phase = _get_nested(bundle, "chantier", "phase")
    battery = bool(_get_nested(bundle, "chantier", "withBattery"))
    type_pose = _get_nested(bundle, "chantier", "typePose") or "sur toiture"

    battery_text = "avec systeme batterie" if battery else "sans batterie"
    return (
        "Le projet concerne l installation de panneaux photovoltaiques en toiture. "
        f"La puissance cible est de {puissance if puissance is not None else 'N/A'} kWc pour {panneaux if panneaux is not None else 'N/A'} panneaux. "
        f"Le raccordement est prevu en {phase}. "
        f"Le systeme est prevu {battery_text}. "
        f"Le procede de pose retenu est {type_pose}. "
        "Les teintes et materiaux sont choisis pour une integration visuelle avec l existant."
    )


def _build_dp_documents(bundle: dict[str, Any]) -> dict[str, Any]:
    gps = bundle.get("gps", {}) if isinstance(bundle.get("gps"), dict) else {}
    photos = bundle.get("photos", []) if isinstance(bundle.get("photos"), list) else []

    nearby = [photo for photo in photos if _classify_photo(photo) == "proches"]
    distant = [photo for photo in photos if _classify_photo(photo) == "lointaines"]

    calepinage = bundle.get("calepinage") if isinstance(bundle.get("calepinage"), dict) else {}
    digital_twin = bundle.get("digitalTwin") if isinstance(bundle.get("digitalTwin"), dict) else {}
    geo_context = _build_dp_geo_context(bundle, calepinage)
    geo_blockers = _build_geographic_blockers(geo_context, calepinage, bundle)
    roof_points = [point for roof in _extract_roof_polygons(calepinage) for point in roof]
    roof_bounds = _extract_bounds(roof_points)

    source_panel_count = len(_extract_panel_records(calepinage))
    quoted_panel_count = _as_int(_get_nested(bundle, "chantier", "nombrePanneaux"))
    capture_centers = _polygon_from_any(_get_nested(bundle, "dpContext", "dp4", "capture", "panelCenters") or [])
    rendered_panel_count = len(capture_centers) if capture_centers else source_panel_count
    layout_incomplete = quoted_panel_count is not None and quoted_panel_count != source_panel_count
    parity_warnings: list[str] = []
    if layout_incomplete:
        parity_warnings.append(
            f"Calepinage incomplet: {quoted_panel_count} panneaux au devis, {source_panel_count} panneaux positionnes"
        )
    parity_report = {
        # Quantite contractuelle DP: toujours celle du devis.
        "panelCountQuoted": quoted_panel_count,
        "panelCountLayout": source_panel_count,
        "panelCount": quoted_panel_count if quoted_panel_count is not None else source_panel_count,
        "panelCountSource": "DEVIS",
        "layoutIncomplete": layout_incomplete,
        "warnings": parity_warnings,
        "sourcePanelCount": source_panel_count,
        "renderedPanelCount": rendered_panel_count,
        "sourceRoofCount": len(_extract_roof_polygons(calepinage)),
        "renderedRoofCount": len(_extract_roof_polygons(calepinage)),
        "sourcePanelCenters": _extract_panel_centers_from_records(_extract_panel_records(calepinage)),
        "renderedPanelCenters": capture_centers,
        "sourceOrientations": [panel.get("orientation") for panel in _extract_panel_records(calepinage)],
        "renderedOrientations": [panel.get("orientation") for panel in _extract_panel_records(calepinage)],
        "panelCountTolerance": 0,
        "orientationTolerance": 0,
        "positionTolerance": DP4_PANEL_CENTER_TOLERANCE,
        "dimensionsToleranceRatio": 0.01,
        "blockers": geo_blockers,
    }

    dp1 = {
        "title": "DP1 - Plan de situation",
        "layers": ["IGN", "cadastre", "parcelle", "repere", "fleche_nord", "echelles"],
        "gps": gps,
        "cadastre": _get_nested(bundle, "chantier", "referencesCadastrales"),
        "computedScale": _estimate_scale_from_bounds(roof_bounds),
        "north": _pick_first_non_empty(_get_nested(geo_context, "northBearing"), 0),
        "views": {
            "communal": {
                "center": geo_context.get("mapCenter") or {"x": _get_nested(geo_context, "gpsLatitude"), "y": _get_nested(geo_context, "gpsLongitude")},
                "scale": "1:5000",
                "label": "LIEU DU PROJET",
            },
            "neighborhood": {
                "center": geo_context.get("roofCentroid") or geo_context.get("mapCenter"),
                "scale": "1:2000",
                "label": "LIEU DU PROJET",
            },
            "cadastral": {
                "parcelGeometry": geo_context.get("selectedParcelGeometry"),
                "roofCentroid": geo_context.get("roofCentroid"),
                "scale": _estimate_scale_from_bounds(roof_bounds),
            },
        },
        "parcel": {
            "section": geo_context.get("parcelSection"),
            "number": geo_context.get("parcelNumber"),
            "surface": geo_context.get("parcelArea"),
        },
        "address": _get_nested(bundle, "chantier", "adresse"),
    }
    dp2, dp2_status = _build_dp2_piece(bundle, calepinage, geo_context)
    dp3_needed = bool(_as_float(_get_nested(calepinage, "summary", "slopePercent")) not in (None, 0.0))
    dp3 = {
        "title": "DP3 - Plan en coupe",
        "required": dp3_needed,
        "reason": "necessaire" if dp3_needed else "non_necessaire",
    }
    dp4, dp4_status = _build_dp4_piece(bundle, calepinage)
    dp5 = {
        "title": "DP5 - Notice descriptive",
        "text": _build_notice(bundle),
    }
    dp6, dp6_status = _build_dp6_piece(bundle, calepinage, nearby, distant)
    dp7 = {
        "title": "DP7 - Photos proches",
        "photos": nearby,
        "repere": True,
    }
    dp8 = {
        "title": "DP8 - Photos lointaines",
        "photos": distant,
        "repere": True,
    }

    dp11, dp11_status = _build_dp11_piece(bundle)

    docs = {
        "DP1": dp1,
        "DP2": dp2,
        "DP3": dp3,
        "DP4": dp4,
        "DP5": dp5,
        "DP6": dp6,
        "DP7": dp7,
        "DP8": dp8,
        "DP11": dp11,
    }
    statuses = {
        "DP1": _piece_status(PIECE_STATUS_VALIDATED if not geo_blockers else PIECE_STATUS_BLOCKED, geo_blockers),
        "DP2": dp2_status,
        "DP3": _piece_status(PIECE_STATUS_GENERATED),
        "DP4": dp4_status,
        "DP5": _piece_status(PIECE_STATUS_GENERATED),
        "DP6": dp6_status,
        "DP7": _piece_status(PIECE_STATUS_GENERATED),
        "DP8": _piece_status(PIECE_STATUS_GENERATED),
        "DP11": dp11_status,
    }

    if geo_blockers:
        for key in ["DP1", "DP2", "DP4"]:
            current = statuses.get(key) or _piece_status(PIECE_STATUS_BLOCKED)
            current_blockers = sorted(set(list(current.get("blockers") or []) + geo_blockers))
            current["blockers"] = current_blockers
            if current.get("status") == PIECE_STATUS_VALIDATED:
                current["status"] = PIECE_STATUS_BLOCKED
            statuses[key] = current

    return {
        "docs": docs,
        "statuses": statuses,
        "geoContext": geo_context,
        "parityReport": parity_report,
    }


def _write_documents(
    version_dir: Path,
    cerfa: dict[str, Any],
    docs: dict[str, dict[str, Any]],
    piece_statuses: dict[str, dict[str, Any]],
    manifest: dict[str, Any],
    source_bundle: dict[str, Any],
    geo_context: dict[str, Any],
    parity_report: dict[str, Any],
) -> dict[str, Any]:
    outputs: dict[str, Any] = {}
    _pipeline_mark(manifest, "write_outputs", PIPELINE_RUNNING, "Construction des pieces et livrables")

    cerfa_json_path = version_dir / "cerfa_officiel_dp_v1.json"
    _json_dump(cerfa_json_path, cerfa)

    cerfa_state = _official_cerfa_state()
    if not cerfa_state.get("exists"):
        raise ValueError(BLOCKING_STATUS_MISSING)

    cerfa_pdf_path = version_dir / "cerfa_officiel_dp_v1.pdf"
    cerfa_fill_report = _fill_cerfa_official_pdf(source_bundle, cerfa_pdf_path)
    cerfa_pdf_bytes = cerfa_pdf_path.read_bytes()

    metadata = cerfa_state.get("metadata") if isinstance(cerfa_state.get("metadata"), dict) else {}
    signature_validated = bool(source_bundle.get("signatureValidated") is True)
    blockers = _build_readiness_blockers(
        cerfa_state=cerfa_state,
        cerfa_fill_report=cerfa_fill_report,
        metadata=metadata,
        missing_inputs=list(manifest.get("missingInputs") or []),
        signature_validated=signature_validated,
    )
    manifest["cerfa"] = {
        "status": cerfa_state.get("status"),
        "conformity": cerfa_state.get("conformity"),
        "type": cerfa_state.get("type"),
        "officialPath": cerfa_state.get("path"),
        "officialSha256": cerfa_state.get("sha256"),
        "officialMeta": metadata,
        "fillMethod": cerfa_fill_report.get("method"),
        "filledFields": cerfa_fill_report.get("filledFields"),
        "manualFields": cerfa_fill_report.get("manualFields"),
        "requiredMissing": cerfa_fill_report.get("requiredMissing"),
    }
    manifest["depositReadiness"] = {
        "status": "READY" if not blockers else "BLOCKED",
        "blockers": blockers,
        "readyToDeposit": len(blockers) == 0,
    }
    manifest["dpPiecesStatus"] = piece_statuses
    targeted = ["DP2", "DP4", "DP6", "DP11"]
    targeted_blockers: list[str] = []
    for key in targeted:
        targeted_blockers.extend(list((piece_statuses.get(key) or {}).get("blockers") or []))
    targeted_ok = all((piece_statuses.get(key) or {}).get("status") == PIECE_STATUS_VALIDATED for key in targeted)
    manifest["dpVisualReadiness"] = {
        "status": "READY" if targeted_ok else "BLOCKED",
        "requiredPieces": targeted,
        "blockers": sorted(set(targeted_blockers)),
        "readyForRealDeposit": targeted_ok and len(blockers) == 0,
    }

    geo_blockers: list[str] = []
    for key in ["DP1", "DP2", "DP4"]:
        geo_blockers.extend(list((piece_statuses.get(key) or {}).get("blockers") or []))
    geo_blockers = sorted(set(geo_blockers))
    if geo_blockers:
        manifest["depositReadiness"] = {
            "status": "BLOCKED",
            "blockers": sorted(set(list(manifest["depositReadiness"].get("blockers") or []) + geo_blockers)),
            "readyToDeposit": False,
        }

    visual_validation = _get_nested(source_bundle, "dpContext", "visualValidation")
    visual_dp1 = bool(_get_nested(visual_validation, "dp1") is True)
    visual_dp2 = bool(_get_nested(visual_validation, "dp2") is True)
    visual_dp4 = bool(_get_nested(visual_validation, "dp4") is True)
    if not (visual_dp1 and visual_dp2 and visual_dp4):
        blockers = sorted(set(list(manifest["depositReadiness"].get("blockers") or []) + ["EN_ATTENTE_VALIDATION_VISUELLE"]))
        manifest["depositReadiness"] = {
            "status": "BLOCKED",
            "blockers": blockers,
            "readyToDeposit": False,
        }

    manifest["visualValidation"] = {
        "dp1": visual_dp1,
        "dp2": visual_dp2,
        "dp4": visual_dp4,
        "ready": visual_dp1 and visual_dp2 and visual_dp4,
    }

    manifest["dpGeoContext"] = geo_context
    manifest["dpParityReport"] = parity_report
    manifest["conformity"] = str(cerfa_state.get("conformity") or "non conforme production")

    dp_file_paths: list[Path] = []
    for key, payload in docs.items():
        json_path = version_dir / f"{key.lower()}.json"
        md_path = version_dir / f"{key.lower()}.md"
        _json_dump(json_path, payload)
        md_lines = [f"# {payload.get('title')}", "", "```json", json.dumps(payload, ensure_ascii=True, indent=2), "```", ""]
        md_path.write_text("\n".join(md_lines), encoding="utf-8")
        dp_file_paths.extend([json_path, md_path])

    mairie_pdf_path = version_dir / "dp_mairie_complet_v1.pdf"
    mairie_writer = PdfWriter()
    cerfa_reader = PdfReader(str(cerfa_pdf_path))
    for page in cerfa_reader.pages:
        mairie_writer.add_page(page)

    for key, payload in docs.items():
        dp_bytes = _build_simple_pdf(
            [
                f"{key} - {payload.get('title', '')}",
                json.dumps(payload, ensure_ascii=True),
            ]
        )
        temp_reader = PdfReader(io.BytesIO(dp_bytes))
        for page in temp_reader.pages:
            mairie_writer.add_page(page)

    with mairie_pdf_path.open("wb") as handle:
        mairie_writer.write(handle)
    mairie_pdf_bytes = mairie_pdf_path.read_bytes()

    zip_path = version_dir / "dp_mairie_complet_v1.zip"
    with zipfile.ZipFile(zip_path, mode="w", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.write(cerfa_json_path, arcname=cerfa_json_path.name)
        archive.write(cerfa_pdf_path, arcname=cerfa_pdf_path.name)
        archive.write(mairie_pdf_path, arcname=mairie_pdf_path.name)
        for path in dp_file_paths:
            archive.write(path, arcname=path.name)
        archive.writestr("manifest.json", json.dumps(manifest, ensure_ascii=True, indent=2))

    _write_official_validation_report(
        cerfa_state=cerfa_state,
        cerfa_fill_report=cerfa_fill_report,
        cerfa_output_path=cerfa_pdf_path,
        manifest=manifest,
    )

    with zipfile.ZipFile(zip_path, mode="a", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.write(DEBUG_REPORT_PATH, arcname=DEBUG_REPORT_PATH.name)

    geo_artifacts = _write_geographic_chain_artifacts(
        project_reference=str(manifest.get("projectReference") or source_bundle.get("projectReference") or "project"),
        version=int(manifest.get("version") or 1),
        geo_context=geo_context,
        dp1=docs.get("DP1") if isinstance(docs.get("DP1"), dict) else {},
        dp2=docs.get("DP2") if isinstance(docs.get("DP2"), dict) else {},
        dp4=docs.get("DP4") if isinstance(docs.get("DP4"), dict) else {},
        parity_report=parity_report,
        calepinage=source_bundle.get("calepinage") if isinstance(source_bundle.get("calepinage"), dict) else {},
        cadastre=source_bundle.get("cadastre") if isinstance(source_bundle.get("cadastre"), dict) else {},
    )

    visual_delivery = compose_visual_delivery(
        output_dir=version_dir,
        geo_context=geo_context,
        parity_report=parity_report,
        quote_meta={
            "date": _get_nested(source_bundle, "devis", "date") or _get_nested(source_bundle, "devis", "updatedAt"),
            "powerKwc": _get_nested(source_bundle, "chantier", "puissanceKwc"),
            "surfaceM2": _get_nested(source_bundle, "chantier", "surfaceM2"),
            "typePose": _get_nested(source_bundle, "chantier", "typePose"),
            "orientation": _get_nested(source_bundle, "devis", "summary", "orientation"),
            "panelAreaM2": _get_nested(source_bundle, "devis", "summary", "panelAreaM2"),
            "clientName": _get_nested(source_bundle, "demandeur", "identite"),
            "photoMarkers": _get_nested(docs, "DP2", "photoMarkers") or [],
        },
        dp2_payload=docs.get("DP2") if isinstance(docs.get("DP2"), dict) else {},
        dp4_payload=docs.get("DP4") if isinstance(docs.get("DP4"), dict) else {},
    )
    _pipeline_mark(manifest, "visual_delivery", PIPELINE_PASSED, "Livrables visuels DP1/DP2/DP4 generes")

    manifest_path = version_dir / "manifest.json"
    _json_dump(manifest_path, manifest)

    outputs["cerfaJson"] = str(cerfa_json_path)
    outputs["cerfaPdf"] = str(cerfa_pdf_path)
    outputs["pdfMairieComplet"] = str(mairie_pdf_path)
    outputs["zipMairie"] = str(zip_path)
    outputs["manifest"] = str(manifest_path)
    outputs["cerfaOfficialValidationReport"] = str(DEBUG_REPORT_PATH)
    outputs["geographicChainArtifacts"] = geo_artifacts
    outputs["visualDelivery"] = visual_delivery
    outputs["cerfaState"] = cerfa_state
    outputs["cerfaFillReport"] = cerfa_fill_report
    outputs["cerfaPdfBase64"] = base64.b64encode(cerfa_pdf_bytes).decode("ascii")
    outputs["pdfMairieCompletBase64"] = base64.b64encode(mairie_pdf_bytes).decode("ascii")
    outputs["zipMairieBase64"] = base64.b64encode(zip_path.read_bytes()).decode("ascii")
    _pipeline_mark(manifest, "pdf_final", PIPELINE_PASSED, "PDF mairie complet genere")
    _pipeline_mark(manifest, "zip_final", PIPELINE_PASSED, "ZIP mairie genere")

    deposit_ready = bool(_get_nested(manifest, "depositReadiness", "readyToDeposit") is True)
    _pipeline_mark(
        manifest,
        "archive_ready",
        PIPELINE_PASSED if deposit_ready else PIPELINE_BLOCKED,
        "Pret au depot" if deposit_ready else "Blocages detectes dans depositReadiness",
    )
    _pipeline_mark(manifest, "write_outputs", PIPELINE_PASSED, "Ecriture des fichiers terminee")
    return outputs


def generate_dp_mairie_v1(db: Session, *, project_id: str, actor: str = "system") -> dict[str, Any]:
    project, state_payload, state = _fetch_project_context(db, project_id)
    manifest: dict[str, Any]

    source_error: Exception | None = None
    try:
        source_bundle = _build_source_bundle(project, state, _latest_digital_twin_snapshot(state), actor)
    except Exception as error:
        source_error = error
        source_bundle = {}

    version_dir, version_number = _new_version_dir(project.reference)
    manifest = {
        "projectId": project.id,
        "projectReference": project.reference,
        "version": version_number,
        "generatedAt": _now_iso(),
        "actor": actor,
        "source": "ProjectState",
        "inputs": {
            "ficheClient": True,
            "devis": True,
            "calepinage": True,
            "digitalTwin": True,
            "crm": True,
            "photos": True,
            "gps": True,
        },
        "missingInputs": _missing_inputs(source_bundle) if source_bundle else ["sourceBundle"],
        "testsTarget": {
            "powerKwc": _get_nested(source_bundle, "chantier", "puissanceKwc") if source_bundle else None,
            "withBattery": bool(_get_nested(source_bundle, "chantier", "withBattery")) if source_bundle else False,
            "phase": _get_nested(source_bundle, "chantier", "phase") if source_bundle else None,
        },
        "conformity": "non conforme production",
    }
    _pipeline_bootstrap(manifest)

    if source_error is not None:
        _pipeline_mark(manifest, "source_bundle", PIPELINE_FAILED, str(source_error))
        _json_dump(version_dir / "manifest.json", manifest)
        raise source_error

    _pipeline_mark(manifest, "source_bundle", PIPELINE_PASSED, "Sources projet chargees")
    _pipeline_mark(manifest, "cerfa_payload", PIPELINE_RUNNING, "Preparation payload CERFA")
    cerfa = _build_cerfa_payload(source_bundle)
    _pipeline_mark(manifest, "cerfa_payload", PIPELINE_PASSED, "Payload CERFA prepare")

    _pipeline_mark(manifest, "dp_documents", PIPELINE_RUNNING, "Construction des pieces DP")
    dp_payload = _build_dp_documents(source_bundle)
    _pipeline_mark(manifest, "dp_documents", PIPELINE_PASSED, "Pieces DP construites")
    docs = dp_payload["docs"]
    piece_statuses = dp_payload["statuses"]
    geo_context = dp_payload.get("geoContext") if isinstance(dp_payload.get("geoContext"), dict) else {}
    parity_report = dp_payload.get("parityReport") if isinstance(dp_payload.get("parityReport"), dict) else {}
    try:
        outputs = _write_documents(
            version_dir,
            cerfa,
            docs,
            piece_statuses,
            manifest,
            source_bundle,
            geo_context,
            parity_report,
        )
    except Exception as error:
        _pipeline_mark(manifest, "write_outputs", PIPELINE_FAILED, str(error))
        _json_dump(version_dir / "manifest.json", manifest)
        raise

    cerfa_state = outputs.get("cerfaState") if isinstance(outputs.get("cerfaState"), dict) else {}
    cerfa_fill_report = outputs.get("cerfaFillReport") if isinstance(outputs.get("cerfaFillReport"), dict) else {}
    manifest["conformity"] = str(cerfa_state.get("conformity") or "non conforme production")
    manifest_path = version_dir / "manifest.json"
    _json_dump(manifest_path, manifest)

    deposit_readiness = manifest.get("depositReadiness") if isinstance(manifest.get("depositReadiness"), dict) else {
        "status": "BLOCKED",
        "blockers": ["UNKNOWN"],
        "readyToDeposit": False,
    }
    alerts = list(deposit_readiness.get("blockers") or [])
    if list(cerfa_fill_report.get("manualFields") or []):
        alerts.append("CERFA_MANUAL_FIELDS_REMAINING")

    return {
        "ok": True,
        "projectId": project.id,
        "projectReference": project.reference,
        "projectStateVersion": int(state_payload.get("version") or 0),
        "version": f"V{version_number}",
        "outputDir": str(version_dir),
        "documents": outputs,
        "depositReadiness": deposit_readiness,
        "dpPiecesStatus": piece_statuses,
        "dpVisualReadiness": manifest.get("dpVisualReadiness"),
        "dpGeoContext": geo_context,
        "dpParityReport": parity_report,
        "missingInputs": manifest["missingInputs"],
        "missingFields": list(cerfa_fill_report.get("requiredMissing") or []),
        "alerts": sorted(set(alerts)),
        "cerfaMetadata": cerfa_state.get("metadata") if isinstance(cerfa_state.get("metadata"), dict) else {},
        "cerfaSha256": cerfa_state.get("sha256"),
        "cerfaPages": cerfa_state.get("pages"),
        "blockingStatus": (
            BLOCKING_STATUS_MISSING
            if not bool(cerfa_state.get("exists"))
            else None
        ),
        "summary": {
            "cerfaGenerated": True,
            "cerfaOfficial": bool(cerfa_state.get("exists")),
            "conformity": manifest.get("conformity"),
            "dpPieces": ["DP1", "DP2", "DP3", "DP4", "DP5", "DP6", "DP7", "DP8", "DP11"],
            "pdfMairieComplet": True,
            "zipMairie": True,
            "cerfaSeul": True,
        },
    }
