from pathlib import Path
import re


FRONTEND = Path(__file__).parents[1] / "frontend"


def test_layout_controls_and_status_are_present_once() -> None:
    markup = (FRONTEND / "index.html").read_text(encoding="utf-8")

    assert markup.count('id="client-step-button"') == 1
    assert markup.count('id="layout-step-button"') == 1
    assert markup.count('id="production-step-button"') == 1
    assert markup.count('id="financial-step-button"') == 1
    assert "1. Coordonnées client" in markup
    assert "2. Localisation &amp; calepinage" in markup
    assert "3. Étude de production" in markup
    assert "4. Données financières" in markup
    assert markup.count('id="client-page"') == 1
    assert markup.count('id="layout-page-v11"') == 1
    assert markup.count('id="production-study-page"') == 1
    assert markup.count('id="financial-data-page"') == 1
    assert markup.count('id="quote-page"') == 1
    assert markup.count('id="report-page"') == 1
    assert markup.count('id="requested-panel-count"') == 1
    assert markup.count('id="desired-panel-count"') == 1
    assert markup.count('id="panel-orientation"') == 1
    assert markup.count('id="panel-orientation-portrait"') == 1
    assert markup.count('id="panel-orientation-landscape"') == 1
    assert markup.count('id="active-roof-slope-percent"') == 1
    assert markup.count('id="panel-layout-angle"') == 1
    assert markup.count('id="panel-layout-angle-value"') == 1
    assert markup.count('id="generate-layout-button"') == 1
    assert markup.count('id="optimize-layout-button"') == 1
    assert markup.count('id="manual-panel-section"') == 1
    assert markup.count('id="manual-panel-orientation"') == 1
    assert markup.count('id="manual-panel-count"') == 1
    assert markup.count('id="add-manual-panels-button"') == 1
    assert markup.count('id="delete-selected-panels-button"') == 1
    assert markup.count('id="cancel-manual-panel-placement-button"') == 1
    assert markup.count('id="manual-panel-placement-status"') == 1
    assert markup.count('id="roof-energy-section"') == 1
    assert markup.count('id="active-roof-azimuth-mode"') == 1
    assert markup.count('id="active-roof-azimuth"') == 1
    assert markup.count('id="reverse-active-roof-azimuth-button"') == 1
    assert markup.count('id="active-roof-tilt"') == 1
    assert markup.count('id="active-roof-tilt-label"') == 1
    assert markup.count('id="production-study-section"') == 1
    assert markup.count('id="calculate-project-production-button"') == 1
    assert markup.count('id="calculate-project-production-button-page"') == 1
    assert markup.count('id="production-by-roof-body"') == 1
    assert markup.count('id="production-by-roof-body-page"') == 1
    assert markup.count('id="production-total-panel-count"') == 1
    assert markup.count('id="production-total-installed-power"') == 1
    assert markup.count('id="production-total-annual"') == 1
    assert markup.count('id="production-total-monthly"') == 1
    assert markup.count('id="production-summary-total-panels"') == 1
    assert markup.count('id="production-summary-installed-power"') == 1
    assert markup.count('id="production-summary-annual"') == 1
    assert markup.count('id="production-summary-savings"') == 1
    assert markup.count('id="production-summary-roi"') == 1
    assert markup.count('id="production-monthly-chart"') == 1
    assert markup.count('id="production-layout-image"') == 1
    assert markup.count('id="production-layout-image-placeholder"') == 1
    assert markup.count('id="hero-project-name"') == 1
    assert markup.count('id="hero-client-name"') == 1
    assert markup.count('id="hero-project-address"') == 1
    assert markup.count('id="hero-project-reference"') == 1
    assert markup.count('id="production-project-name"') == 1
    assert markup.count('id="production-client-name"') == 1
    assert markup.count('id="production-project-address"') == 1
    assert markup.count('id="production-project-reference"') == 1
    assert markup.count('id="app-footer-reference"') == 1
    assert markup.count('id="financial-annual-consumption-kwh"') == 1
    assert markup.count('id="financial-client-consumption-kwh"') == 1
    assert markup.count('id="financial-edit-client-consumption-button"') == 1
    assert markup.count('id="electricity-price-euro-per-kwh"') == 1
    assert markup.count('id="financial-annual-electricity-cost-euro"') == 1
    assert markup.count('id="battery-capacity-kwh"') == 1
    assert markup.count('id="financial-quote-reference"') == 1
    assert markup.count('id="financial-installation-cost-ttc"') == 1
    assert markup.count('id="refresh-installation-cost-from-quote-button"') == 1
    assert markup.count('id="financial-projection-years"') == 1
    assert markup.count('id="calculate-profitability-button"') == 1
    assert markup.count('id="financial-yearly-body"') == 1
    assert 'id="financial-annual-bill-euro"' not in markup
    assert 'id="financial-average-price-euro-kwh"' not in markup
    assert 'id="financial-annual-subscription-euro"' not in markup
    assert 'id="financial-tariff-type"' not in markup
    assert 'id="financial-reference-period"' not in markup
    assert 'id="financial-photovoltaic-cost-ttc"' not in markup
    assert 'id="financial-total-project-cost-ttc"' not in markup
    assert 'id="financial-down-payment-euro"' not in markup
    assert 'id="financial-financed-amount-euro"' not in markup
    assert 'id="financial-monthly-payment-euro"' not in markup
    assert "TRI" not in markup
    assert markup.count('id="layout-status"') == 1
    assert markup.count('id="layout-map-v11"') == 1
    assert markup.count('id="google-map"') == 1
    assert markup.count('id="layout-map-loading"') == 1
    assert markup.count('id="toggle-layout-map-height-button"') == 1


def test_generate_layout_button_is_type_button() -> None:
    markup = (FRONTEND / "index.html").read_text(encoding="utf-8")

    assert '<button id="generate-layout-button" type="button"' in markup
    assert 'id="generate-layout-button" type="submit"' not in markup
    assert markup.count('id="generate-layout-button"') == 1
    assert 'id="use-maximum-panel-count-button"' not in markup
    assert "Utiliser le maximum" not in markup


def test_desired_panel_count_is_required_and_explicit() -> None:
    markup = (FRONTEND / "index.html").read_text(encoding="utf-8")

    assert 'id="desired-panel-count"' in markup
    assert 'id="desired-panel-count" type="number"' in markup
    assert 'id="desired-panel-count" type="number" min="1" max="500" step="1" required' in markup
    assert 'id="requested-panel-count" type="number" min="1" step="1"' in markup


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
    assert 'id="manual-panel-section"' in markup
    assert 'Configuration des panneaux' in markup
    assert 'Placement des panneaux' in markup
    assert 'Modification' in markup
    assert 'Production' in markup
    assert 'Orientation géographique' in markup
    assert 'Pente de la toiture (%)' in markup
    assert 'id="active-roof-slope-percent"' in markup
    assert 'Calculer la production' in markup
    assert 'aria-live="polite"' in markup
    assert 'id="find-client-home-button"' not in markup
    assert 'id="confirm-client-location-button"' not in markup
    assert 'id="client-address-results"' not in markup
    assert "Confirmer cette maison" not in markup
    assert "Trouver la maison" not in markup
    assert 'id="automatic-location-status"' in markup
    assert 'id="draw-roof-button"' in markup
    assert 'id="edit-roof-button"' in markup
    assert 'id="draw-delete-polygon"' in markup
    assert 'id="roof-zoom-button"' in markup
    assert 'id="validate-roof-button"' in markup
    assert 'id="unlock-roof-button"' in markup
    assert 'id="move-map-mode-button"' in markup
    assert 'id="delete-selected-panels-button"' in markup
    assert 'id="layout-delete-panel"' not in markup
    assert 'id="layout-clear-grid"' not in markup
    assert 'id="move-panels-mode-button"' not in markup
    assert 'id="select-all-panels-button"' not in markup
    assert 'id="move-all-panels-button"' not in markup
    assert 'Déplacer les panneaux' not in markup
    assert 'Tout sélectionner' not in markup
    assert 'Déplacer l’ensemble' not in markup


def test_layout_status_pipeline_exists_in_app() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")
    render_js = (FRONTEND / "js" / "layout" / "render.js").read_text(encoding="utf-8")

    assert "function setLayoutStatus(message, type = \"info\")" in javascript
    assert "function updateLayoutStatistics()" in javascript
    assert "function updateText(id, value)" in javascript
    assert "function startManualPanelPlacement()" in javascript
    assert "function updateManualPanelPreview(event)" in javascript
    assert "function placeManualPanel(event)" in javascript
    assert "function cancelManualPanelPlacement()" in javascript
    assert "function ensureRoofEnergyState(roof" in javascript
    assert "function normalizeAzimuthDeg(value)" in javascript
    assert "function azimuthToCardinalLabel(azimuthDeg)" in javascript
    assert "function syncRoofEnergyInputsFromActiveRoof()" in javascript
    assert "function saveRoofEnergyInputsToActiveRoof()" in javascript
    assert "function calculateProjectProduction()" in javascript
    assert "solar-panel--dragging" in render_js
    assert "solar-panel--selected" in render_js


def test_continue_button_activation_uses_valid_roof_points_threshold() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "function hasValidActiveRoof()" in javascript
    assert "return getActiveRoofPoints().length >= 3;" in javascript


def test_simplified_financial_page_contract() -> None:
    markup = (FRONTEND / "index.html").read_text(encoding="utf-8")
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert 'id="electricity-price-euro-per-kwh"' in markup
    assert 'id="electricity-price-euro-per-kwh" type="number" min="0" step="0.001" value="0.24"' in markup
    assert 'id="financial-annual-electricity-cost-euro"' in markup
    assert 'id="battery-capacity-kwh"' in markup
    assert '<option value="">Sans batterie</option>' in markup
    assert '<option value="5.12">Batterie 5,12 kWh</option>' in markup
    assert '<option value="15.36">Batterie 15,36 kWh</option>' in markup
    assert 'id="financial-installation-cost-ttc"' in markup
    assert 'id="refresh-installation-cost-from-quote-button"' in markup

    assert 'id="financial-annual-subscription-euro"' not in markup
    assert 'id="financial-tariff-type"' not in markup
    assert 'id="financial-photovoltaic-cost-ttc"' not in markup
    assert 'id="financial-battery-cost-ttc"' not in markup
    assert 'id="financial-option-costs-ttc"' not in markup
    assert 'id="financial-other-costs-ttc"' not in markup
    assert 'id="financial-total-project-cost-ttc"' not in markup
    assert "function canOpenLocationAndLayoutStep()" in javascript
    assert "return validateClientContactData().valid;" in javascript


def test_client_fields_and_project_summary_targets_exist() -> None:
    markup = (FRONTEND / "index.html").read_text(encoding="utf-8")

    assert 'id="client-first-name-input"' in markup
    assert 'id="client-last-name-input"' in markup
    assert 'id="client-phone-input"' in markup
    assert 'id="client-email-input"' in markup
    assert 'id="project-reference-display"' in markup
    assert 'id="project-client-name-display"' in markup
    assert 'id="project-address-display"' in markup
    assert 'id="project-phone-display"' in markup
    assert 'id="project-email-display"' in markup
    assert 'id="project-location-status-display"' in markup
    assert 'id="client-next-button"' in markup
    assert 'id="save-client-and-continue-button"' not in markup
    assert 'id="client-name-input"' not in markup


def test_leaflet_map_is_inside_layout_step_only() -> None:
    markup = (FRONTEND / "index.html").read_text(encoding="utf-8")

    layout_block = markup.split('id="layout-page-v11"', 1)[1]
    assert 'id="layout-map-v11"' in layout_block
    client_block = markup.split('id="client-page"', 1)[1].split('id="layout-page-v11"', 1)[0]
    assert 'id="layout-map-v11"' not in client_block
    assert "Cartographie" not in markup
    assert "moveLeafletMapToStep" not in markup


def test_roof_toolbar_places_draw_before_edit_button() -> None:
    markup = (FRONTEND / "index.html").read_text(encoding="utf-8")

    assert markup.index('id="draw-roof-button"') < markup.index('id="edit-roof-button"')


def test_roof_toolbar_order_matches_expected_actions() -> None:
    markup = (FRONTEND / "index.html").read_text(encoding="utf-8")

    expected_order = [
        'id="draw-roof-button"',
        'id="validate-roof-button"',
        'id="edit-roof-button"',
        'id="draw-delete-polygon"',
        'id="unlock-roof-button"',
        'id="roof-zoom-button"'
    ]

    positions = [markup.index(token) for token in expected_order]
    assert positions == sorted(positions)


def test_markup_has_no_duplicate_ids() -> None:
    markup = (FRONTEND / "index.html").read_text(encoding="utf-8")

    ids = re.findall(r'id="([^"]+)"', markup)
    assert len(ids) == len(set(ids))


def test_layout_map_exposes_active_site_banner_and_recenter_button() -> None:
    markup = (FRONTEND / "index.html").read_text(encoding="utf-8")

    assert 'class="layout-map-toolbar-v11"' in markup
    assert 'id="map-site-address"' in markup
    assert 'id="recenter-layout-map-button"' in markup
    assert 'Recentrer sur le site' in markup


def test_layout_v11_sidebar_and_main_are_single_columns_without_duplicate_controls() -> None:
    markup = (FRONTEND / "index.html").read_text(encoding="utf-8")

    assert 'class="layout-sidebar-v11"' in markup
    assert 'class="layout-main-v11"' in markup
    assert markup.count('id="recenter-layout-map-button"') == 1
    assert markup.count('id="toggle-layout-map-height-button"') == 1
    assert markup.count('id="draw-roof-button"') == 1
    assert markup.count('id="validate-roof-button"') == 1
    assert markup.count('id="edit-roof-button"') == 1
    assert markup.count('id="draw-delete-polygon"') == 1
    assert markup.count('id="requested-panel-count"') == 1
    assert markup.count('id="panel-orientation"') == 1


def test_page2_navigation_uses_single_client_button_binding() -> None:
    markup = (FRONTEND / "index.html").read_text(encoding="utf-8")
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert 'id="client-next-button" type="button"' in markup
    assert "function bindClientNextButtonV41()" in javascript
    assert "clientNextButton.dataset.page2Bound = \"1\";" in javascript
    assert "function initializeLayoutPageV11Once()" in javascript
    assert "[PAGE2_NAV] click entered" in javascript
    assert "installLayoutStepButtonNavigationRewrite" not in javascript
    assert "handleLayoutStepButtonClickRewrite" not in javascript


def test_study_capture_uses_single_leaflet_container_and_projection_checks() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "async function captureLayoutForStudyV41()" in javascript
    assert "await waitForStableLeafletFrameV41(map);" in javascript
    assert "window.html2canvas(mapContainer" in javascript
    assert "function projectLatLngToStudyCanvasV41({" in javascript
    assert "function runStudyCaptureProjectionChecksV41({ map, target, sourceWidth, sourceHeight, canvasWidth, canvasHeight })" in javascript
    assert "captureVersion: \"study-capture-v41-single-leaflet-1\"" in javascript
    assert "const fallbackCapture = generatedCapture || captureCleanLayoutForReport();" not in javascript
