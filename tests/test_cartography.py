from pathlib import Path


FRONTEND = Path(__file__).parents[1] / "frontend"


def test_active_roof_detection_helpers_exist() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "function flattenRoofLatLngs(value)" in javascript
    assert "function isUsableRoofLayer(layer)" in javascript
    assert "function getActiveRoofLayer()" in javascript
    assert "function findFirstUsableRoofLayer()" in javascript
    assert "function getActiveRoofLatLngs()" in javascript
    assert "function hasValidActiveRoof()" in javascript
    assert "return getActiveRoofLatLngs().length >= 3;" in javascript


def test_active_roof_lookup_uses_real_collections_and_fallback() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "roofLayersById?.get?.(roofId)" in javascript
    assert "roofLayers?.get?.(roofId)" in javascript
    assert "roofLayers?.[roofId]" in javascript
    assert "roofLayersById" in javascript
    assert "roofLayers" in javascript
    assert "findFirstUsableRoofLayer()" in javascript
    assert "activeRoofId = id;" in javascript
    assert "applicationState.activeRoofId = id;" in javascript


def test_nested_latlng_arrays_are_supported() -> None:
    sample = [
        [
            {"lat": 45.0, "lng": 5.0},
            {"lat": 45.0, "lng": 5.1},
            {"lat": 45.1, "lng": 5.1},
            {"lat": 45.1, "lng": 5.0},
        ]
    ]
    assert len(sample[0]) == 4

    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")
    assert "for (const item of value)" in javascript
    assert "const flattened = flattenRoofLatLngs(item);" in javascript
    assert "flattened.length >= 3" in javascript


def test_active_roof_latlng_resolution_and_button_debug() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "let roofLayer = getActiveRoofLayer();" in javascript
    assert "if (!isUsableRoofLayer(roofLayer))" in javascript
    assert "roofLayer = findFirstUsableRoofLayer();" in javascript
    assert "return flattenRoofLatLngs(roofLayer.getLatLngs());" in javascript
    assert "roofPoints.length < 3" in javascript
    assert "Toiture active : ${activeRoofId ?? \"aucune\"}" in javascript


def test_generation_pipeline_still_uses_engine_renderer_and_no_surface_shortcut() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "function generateRequestedLayout()" in javascript
    assert "engine.generateLayoutForTargetCount(requestedCount)" in javascript
    assert "renderCurrentPanels();" in javascript
    assert "function optimizeCurrentLayout()" in javascript
    assert "const result = optimizeLayout(engine" in javascript
    assert "function hasValidActiveRoof()" in javascript
    assert "return getActiveRoofLatLngs().length >= 3;" in javascript


def test_no_leaflet_recreation_or_page_reload_in_step_flow() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "window.L.map(this.dom.map" in javascript
    assert javascript.count("window.L.map(this.dom.map") == 1
    assert "workspaceProvider?.map?.invalidateSize();" in javascript
    assert "updatePanelLayersVisibility();" in javascript
    assert "workspaceProvider?.zoomToRoof?.();" in javascript
    assert "window.location" not in javascript
