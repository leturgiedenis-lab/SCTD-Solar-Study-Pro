from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "frontend" / "js" / "app.js"


def test_layout_capture_anchor_prefers_project_site_gps() -> None:
    content = APP.read_text(encoding="utf-8")
    marker = "function resolvePanelLayoutCaptureCenter(layoutState)"
    assert marker in content

    roofs_index = content.index('source: validatedRoofs.length > 1 ? "validated_roofs_bounds_center" : "validated_roofs_centroid"')
    active_roof_index = content.index('source: "active_validated_roof_centroid"', roofs_index)
    panel_layout_index = content.index('source: "validated_panel_layout_centroid"', active_roof_index)
    site_gps_index = content.index('source: "site_gps"', panel_layout_index)
    initial_fallback_index = content.index('source: "initial_satellite_fallback"', site_gps_index)

    assert roofs_index < active_roof_index < panel_layout_index < site_gps_index < initial_fallback_index


def test_layout_capture_anchor_uses_project_mode_by_default() -> None:
    content = APP.read_text(encoding="utf-8")
    assert 'const captureMode = String(layoutState.captureMode || PANEL_LAYOUT_CAPTURE_MODE_V1.PROJECT)' in content
    assert 'const captureTarget = getLayoutCaptureTarget(captureMode);' in content
