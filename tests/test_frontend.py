from pathlib import Path


FRONTEND = Path(__file__).parents[1] / "frontend"


def test_layout_controls_and_status_are_present_once() -> None:
    markup = (FRONTEND / "index.html").read_text(encoding="utf-8")

    assert markup.count('id="layout-step-view"') == 1
    assert markup.count('id="desired-panel-count"') == 1
    assert markup.count('id="panel-orientation-portrait"') == 1
    assert markup.count('id="panel-orientation-landscape"') == 1
    assert markup.count('id="panel-layout-angle"') == 1
    assert markup.count('id="panel-layout-angle-value"') == 1
    assert markup.count('id="generate-layout-button"') == 1
    assert markup.count('id="optimize-layout-button"') == 1
    assert markup.count('id="layout-status"') == 1
    assert markup.count('id="leaflet-map"') == 1


def test_generate_layout_button_is_type_button() -> None:
    markup = (FRONTEND / "index.html").read_text(encoding="utf-8")

    assert '<button id="generate-layout-button" type="button"' in markup
    assert 'id="generate-layout-button" type="submit"' not in markup


def test_layout_markup_exposes_orientation_angle_and_statistics() -> None:
    markup = (FRONTEND / "index.html").read_text(encoding="utf-8")

    assert 'name="layout-orientation" value="portrait"' in markup
    assert 'name="layout-orientation" value="landscape"' in markup
    assert 'id="panel-layout-angle"' in markup
    assert 'id="panel-layout-angle-value"' in markup
    assert 'id="installed-panel-count"' in markup
    assert 'id="installed-power"' in markup
    assert 'id="installed-panel-area"' in markup
    assert 'id="layout-status"' in markup
    assert 'aria-live="polite"' in markup


def test_layout_status_pipeline_exists_in_app() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "function setLayoutStatus(message, type = \"info\")" in javascript
    assert "function updateLayoutStatistics()" in javascript
    assert "function updateText(id, value)" in javascript
