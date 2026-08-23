from pathlib import Path


FRONTEND = Path(__file__).parents[1] / "frontend"


def test_roof_state_helpers_exist_for_per_roof_storage() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "function ensureRoofLayoutState(roof)" in javascript
    assert "function getActiveRoofRecord()" in javascript
    assert "function savePanelsToActiveRoof()" in javascript
    assert "function loadActiveRoofPanels()" in javascript
    assert "function activateRoofForLayout(roofId)" in javascript
    assert "roof.panels = Array.isArray(panels) ? panels : [];" in javascript
    assert "roof.requestedPanelCount = getRequestedPanelCount();" in javascript


def test_generation_is_scoped_to_active_roof_and_preserves_manual_panels() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "function generatePanelsOnUserRequest()" in javascript
    assert "const roof = getActiveRoofRecord();" in javascript
    assert "roof.requestedPanelCount = requestedCount;" in javascript
    assert "const existingManualPanels = (roof.panels || []).filter((panel) => panel.manual === true);" in javascript
    assert "generatedPanels = generateLayoutForRoof(roof, requestedCount);" in javascript
    assert "panel.roofPolygonId = roof.id;" in javascript
    assert "panel.manual = false;" in javascript
    assert "roof.panels = [...generatedPanels, ...existingManualPanels];" in javascript
    assert "savePanelsToActiveRoof();" in javascript


def test_optimization_is_scoped_to_active_roof_and_preserves_manual_panels() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "function optimizeCurrentLayout()" in javascript
    assert "const roof = getActiveRoofRecord();" in javascript
    assert "roof.requestedPanelCount = targetPanelCount;" in javascript
    assert "const manualPanels = (roof.panels || []).filter((panel) => panel.manual === true);" in javascript
    assert "roof.panels = [...autoPanels, ...manualPanels];" in javascript
    assert "savePanelsToActiveRoof();" in javascript


def test_generation_no_longer_uses_global_backup_restore_paths() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "const previousPanels = Array.isArray(panels) ? panels.map((panel) => ({ ...panel })) : [];" not in javascript
    assert "workspaceProvider.state.drawing.panelLayouts = previousLayouts;" not in javascript
    assert "panels = normalizeGeneratedPanels(generatedPanels).slice(0, requestedCount);" not in javascript


def test_panel_rendering_reads_roof_panels_collections() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "this.state.drawing.roofPolygons.forEach((roofPolygon) => {" in javascript
    assert "const normalizedRoof = ensureRoofLayoutState(roofPolygon);" in javascript
    assert "normalizedRoof.panels.forEach((panel) => {" in javascript
    assert "const activeRoof = ensureRoofLayoutState(this.getSelectedRoofPolygon());" in javascript
    assert "panels = Array.isArray(activeRoof?.panels) ? activeRoof.panels : [];" in javascript


def test_roof_switch_uses_activate_roof_for_layout() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "activateRoofForLayout(roofPolygon.id);" in javascript
    assert "activateRoofForLayout(selectedRoofId);" in javascript


def test_manual_placement_flow_and_contract_exist() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "let manualPanelPlacementState = null;" in javascript
    assert "let manualPanelListenersBound = false;" in javascript
    assert "function updateManualPanelControlsState()" in javascript
    assert "function handleManualPanelPlacementClick(event)" in javascript
    assert "function startManualPanelPlacement()" in javascript
    assert "function updateManualPanelPreview(event)" in javascript
    assert "function placeManualPanel(event)" in javascript
    assert "function clonePanelData(panel)" in javascript
    assert "function removeManualPanelPreview()" in javascript
    assert "function finishManualPanelPlacement()" in javascript
    assert "function cancelManualPanelPlacement()" in javascript
    assert "originalEvent?.stopImmediatePropagation?.();" in javascript
    assert "window.L.DomEvent.preventDefault(originalEvent);" in javascript
    assert "window.L.DomEvent.stopPropagation(originalEvent);" in javascript
    assert "if (manualPanelPlacementState?.active) {" in javascript
    assert "manual: true" in javascript
    assert "roof.panels.push(panel);" in javascript
    assert "savePanelsToActiveRoof();" in javascript
    assert "renderCurrentPanels();" in javascript
    assert "updateLayoutStatistics();" in javascript


def test_same_roof_snapping_is_applied_during_move() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "const PANEL_SNAP_DISTANCE_METERS = 0.15;" in javascript
    assert "const PANEL_GAP_METERS = 0.02;" in javascript
    assert "function snapPanelToNeighbours(movingPanel, candidateCenter, neighbours)" in javascript
    assert "function snapPanelCandidate(candidateCenter, panel, roof)" in javascript
    assert "const neighbours = (roof.panels || []).filter((other) => String(other.id) !== String(panel.id));" in javascript
    assert "const snapped = snapPanelCandidate(targetLocal, panel, roof);" in javascript


def test_panel_mutations_persist_to_active_roof() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "function commitSelectedPanelPositions()" in javascript
    assert "function rotateSelectionBy(deltaAngle)" in javascript
    assert "savePanelsToActiveRoof();" in javascript


def test_project_save_payload_keeps_real_roof_and_panel_layout() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "buildLayoutPersistenceSnapshot()" in javascript
    assert "roofs: Array.isArray(layoutSnapshot.roofs) ? layoutSnapshot.roofs : (Array.isArray(applicationState.layoutState?.roofs) ? applicationState.layoutState.roofs : [])" in javascript
    assert "panels: Array.isArray(layoutSnapshot.panels) ? layoutSnapshot.panels : (Array.isArray(applicationState.layoutState?.panels) ? applicationState.layoutState.panels : [])" in javascript


def test_manual_panel_is_saved_before_render_and_uses_cloned_preview_data() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    block = javascript.split("function placeManualPanel(event)", 1)[1].split("function cancelManualPanelPlacement()", 1)[0]
    assert "...clonePanelData(candidate.panel)" in block
    assert "roof.panels.push(panel);" in block
    assert "panels = roof.panels;" in block
    assert block.index("savePanelsToActiveRoof();") < block.index("renderCurrentPanels();")
    assert "loadActiveRoofPanels();" not in block


def test_validated_roof_lock_helpers_and_guards_exist() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "function canEditRoof(roof)" in javascript
    assert "roof.validated !== true" in javascript
    assert "if (!canEditRoof(selectedRoof)) {" in javascript
    assert "if (!canEditRoof(roofPolygon)" in javascript
    assert "if (!canEditRoof(selected)) {" in javascript
    assert "Cette toiture est validée et verrouillée." in javascript


def test_validated_roof_selection_does_not_auto_enable_edit_mode() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "unlockActiveRoof();" in javascript
    assert "setActiveMapTool(\"hand\");" in javascript
    assert "setActiveMapTool(\"roof-edit\");" not in javascript.split("unlock-roof-button", 1)[1].split("mapToolListenersBound = true;", 1)[0]


def test_generate_button_state_uses_active_roof_requested_count() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "function updateGenerateLayoutButtonState()" in javascript
    assert "const roof = getActiveRoofRecord();" in javascript
    assert "const requestedCount = roof?.requestedPanelCount ?? getRequestedPanelCount();" in javascript
    assert "button.disabled = !(roof?.validated === true) || !hasRoof || requestedCount === null;" in javascript


def test_deleted_roof_cleanup_no_longer_relies_on_panel_layout_array() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    delete_block = javascript.split("deleteSelectedRoofPolygon()", 1)[1].split("pushDrawObject(payload)", 1)[0]
    assert "this.state.drawing.panelLayouts = this.state.drawing.panelLayouts.filter((layout) => layout.roofPolygonId !== selectedId);" not in delete_block


def test_activate_roof_for_layout_resets_interaction_state_and_forces_panels_mode() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    block = javascript.split("function activateRoofForLayout(roofId)", 1)[1].split("function getRequestedPanelCount()", 1)[0]
    assert "const previousRoofId = applicationState.activeRoofId ?? activeRoofId ?? null;" in block
    assert "saveVisiblePanelsToRoof?.(previousRoofId);" in block
    assert "cancelManualPanelPlacement?.();" in block
    assert "cancelActivePanelDrag?.();" in block
    assert "cancelBoxSelection?.();" in block
    assert "clearPanelSelection?.();" in block
    assert "loadPanelsForRoof(roofId);" in block
    assert "if (roof?.validated === true) {" in block
    assert "setLayoutInteractionMode(\"panels\");" in block
    assert "reinstallPanelInteractions?.();" in block


def test_load_and_render_paths_reinstall_panel_interactions() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "function loadPanelsForRoof(roofId)" in javascript
    assert "function reinstallPanelInteractions()" in javascript
    assert "reinstallPanelInteractions?.();" in javascript
    render_block = javascript.split("function renderCurrentPanels()", 1)[1].split("function updateLayoutStatistics()", 1)[0]
    assert "reinstallPanelInteractions();" in render_block


def test_panel_layers_expose_ids_and_roof_metadata_and_pointer_events() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")
    render_js = (FRONTEND / "js" / "layout" / "render.js").read_text(encoding="utf-8")

    assert "element.dataset.panelId = String(panel.id);" in javascript
    assert "element.dataset.roofId = String(panel.roofPolygonId);" in javascript
    assert "element.style.pointerEvents = \"auto\";" in javascript
    assert "layer.options.roofPolygonId = panel.roofPolygonId;" in render_js
    assert "element.dataset.roofId = String(panel.roofPolygonId);" in render_js


def test_active_roof_interactivity_toggle_exists_and_is_layer_scoped() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "function setActiveRoofPanelsInteractive(interactive)" in javascript
    assert "const isActive = Boolean(activeId) && panelRoofId === activeId;" in javascript
    assert "layer.options.interactive = layerInteractive;" in javascript
    assert "element.style.pointerEvents = layerInteractive ? \"all\" : \"none\";" in javascript


def test_box_selection_is_limited_to_active_roof_panels() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    block = javascript.split("function selectPanelsIntersectingBox(startPoint, endPoint)", 1)[1].split("function detachBoxSelectionDocumentListeners()", 1)[0]
    assert "const activeRoof = getActiveRoofRecord();" in block
    assert "if (String(panel.roofPolygonId) !== activeRoofKey) {" in block
    assert "workspaceProvider?.selectionManager?.select?.(normalizePanelId(panel.id), true);" in block


def test_drag_is_limited_to_active_roof_panels_in_panels_mode() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    block = javascript.split("function beginPanelDrag(originalEvent, startLatLng, panelId, panelLayer)", 1)[1].split("function handlePanelPointerDown", 1)[0]
    assert "const activeRoof = getActiveRoofRecord();" in block
    assert "manualPanelPlacementState?.active" in block
    assert "String(panel.roofPolygonId) !== String(activeRoof.id)" in block
    assert "panelId: normalizedPanelId," in block


def test_selection_ids_are_normalized_as_strings() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "const selectedPanelIds = new Set();" in javascript
    assert "function normalizePanelId(panelId)" in javascript
    assert "return String(panelId);" in javascript
    assert "selectedPanelIds.clear();" in javascript
    assert "selectedPanelIds.add(panelId)" in javascript


def test_apply_layout_interaction_mode_keeps_wheel_zoom_in_panels_mode() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    block = javascript.split("function applyLayoutInteractionMode()", 1)[1].split("function setLayoutInteractionMode(mode)", 1)[0]
    assert "if (layoutInteractionMode === \"panels\")" in block
    assert "disableMapPanningForLayout();" in block
    assert "map.scrollWheelZoom?.enable();" in block
    assert "setActiveRoofPanelsInteractive(true);" in block


def test_manual_finish_or_cancel_restores_panels_mode_and_interactions() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    finish_block = javascript.split("function finishManualPanelPlacement()", 1)[1].split("function placeManualPanel(event)", 1)[0]
    assert "manualPanelPlacementState = null;" in finish_block
    assert "setLayoutInteractionMode(\"panels\");" in finish_block
    assert "reinstallPanelInteractions();" in finish_block
    assert "updateLocationAndLayoutActionsState();" in finish_block


def test_selection_rotation_buttons_depend_on_selected_count_not_roof_number() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    block = javascript.split("function updateLocationAndLayoutActionsState()", 1)[1].split("function setApplicationStep(step)", 1)[0]
    assert "const selectedCount = getSelectedPanelIds().length;" in block
    assert "selection-rotate-left-button" in block
    assert "selection-rotate-right-button" in block
    assert "selectedCount === 0" in block


def test_roof_energy_state_is_stored_per_roof() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "orientationSource: \"auto\"" in javascript
    assert "azimuthDeg: null" in javascript
    assert "tiltDeg: 30" in javascript
    assert "function ensureRoofEnergyState(roof" in javascript
    assert "if (!Number.isFinite(roof.azimuthDeg))" in javascript
    assert "if (!Number.isFinite(roof.tiltDeg))" in javascript
    assert "if (!roof.orientationSource)" in javascript


def test_azimuth_normalization_and_cardinal_translation_exist() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "function normalizeAzimuthDeg(value)" in javascript
    assert "return ((azimuth % 360) + 360) % 360;" in javascript
    assert "function azimuthToCardinalLabel(azimuthDeg)" in javascript


def test_roof_creation_flow_uses_single_named_handlers() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "function handleCreateRoofButtonClick(event)" in javascript
    assert "function installCreateRoofButton()" in javascript
    assert "button.removeEventListener(\"click\", handleCreateRoofButtonClick);" in javascript
    assert "button.addEventListener(\"click\", handleCreateRoofButtonClick);" in javascript
    assert "function installRoofDrawEvents()" in javascript
    assert "let roofDrawEventsInstalled = false;" in javascript
    assert "map.off(\"dblclick\", handleRoofDrawCreated);" in javascript
    assert "map.on(\"dblclick\", handleRoofDrawCreated);" in javascript


def test_roof_created_processing_is_guarded_and_idempotent() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "let isProcessingCreatedRoof = false;" in javascript
    assert "const processedRoofLayerIds = new Set();" in javascript
    assert "function processSingleCreatedRoof(event)" in javascript
    assert "processedRoofLayerIds.has(layerId)" in javascript
    assert "processedRoofLayerIds.add(layerId);" in javascript
    assert "processedRoofLayerIds.delete(layerId);" in javascript
    assert "function handleRoofDrawCreated(event)" in javascript
    assert "if (isProcessingCreatedRoof)" in javascript
    assert "console.count(\"[ROOF CREATED EVENT]\");" in javascript
    assert "console.log(\"[ROOF CREATED]\"" in javascript


def test_roof_creation_uses_single_push_path_and_deduplicates() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "function createSingleRoofFromLayer(layerOrPoints)" in javascript
    assert "workspaceProvider?.pushRoofPolygon?.(points);" in javascript
    assert "function deduplicateRoofsById(roofs)" in javascript
    assert "function createRoofGeometrySignature(roof)" in javascript
    assert "function deduplicateRoofsByGeometry(roofs)" in javascript
    assert "this.state.drawing.roofPolygons = deduplicateRoofsByGeometry(deduplicateRoofsById(this.state.drawing.roofPolygons));" in javascript


def test_roof_validation_does_not_push_and_syncs_state() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    block = javascript.split("function validateActiveRoof()", 1)[1].split("function unlockActiveRoof()", 1)[0]
    assert "roofPolygons.push" not in block
    assert "pushRoofPolygon" not in block
    assert "syncRoofsToApplicationState();" in block
    assert "activeRoof.validated = true;" in block


def test_roof_sync_replaces_collection_without_concat() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "function syncRoofsToApplicationState()" in javascript
    assert "applicationState.roofs = deduplicateRoofsById(roofs).map((roof) => serializeRoof(roof));" in javascript
    assert "applicationState.roofs.push(" not in javascript
    assert "...applicationState.roofs" not in javascript


def test_roof_loading_replaces_and_deduplicates() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    block = javascript.split("function loadPersistedProjectState()", 1)[1].split("function latLngToPlanarMeters", 1)[0]
    assert "workspaceProvider.state.drawing.roofPolygons = deduplicateRoofsByGeometry(" in block
    assert "deduplicateRoofsById(roofPolygons.map((roof, index) => normalizeLoadedRoof(roof, index)))" in block
    assert "workspaceProvider.state.drawing.roofPolygons.push(" not in block


def test_roof_drawing_mode_single_session_guards_exist() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "let roofDrawingInProgress = false;" in javascript
    assert "let activeRoofDrawer = null;" in javascript
    assert "function startNewRoofDrawing()" in javascript
    assert "if (!map || roofDrawingInProgress)" in javascript
    assert "roofDrawingInProgress = true;" in javascript
    assert "setCreateRoofButtonDisabled(true);" in javascript
    assert "function finishRoofDrawingSession()" in javascript
    assert "setCreateRoofButtonDisabled(false);" in javascript
    assert "Nord-Est" in javascript
    assert "Sud-Ouest" in javascript


def test_roof_azimuth_is_derived_from_geometry_and_can_be_manual() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "function calculateRoofAzimuthFromGeometry(roof, map)" in javascript
    assert "const edgeAzimuth = normalizeAzimuthDeg" in javascript
    assert "return normalizeAzimuthDeg(edgeAzimuth + 90);" in javascript
    assert "roof.orientationSource = azimuthMode === \"manual\" ? \"manual\" : \"auto\";" in javascript


def test_actual_panel_count_and_power_are_used_per_roof() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "function getPanelsForRoof(roofId)" in javascript
    assert "const roofPanels = getPanelsForRoof(roof.id);" in javascript
    assert "function calculateRoofInstalledPowerKwp(roof)" in javascript
    assert "panel.powerWp" in javascript
    assert "panel.modulePowerWp" in javascript


def test_production_input_and_per_roof_orchestration_exist() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "function buildRoofProductionInput(roof, project)" in javascript
    assert "azimuthDeg: normalizeAzimuthDeg(roof.azimuthDeg)" in javascript
    assert "tiltDeg: Number(roof.tiltDeg)" in javascript
    assert "function calculateProductionByRoof()" in javascript
    assert "for (const roof of roofs)" in javascript
    assert "warning: \"Aucun panneau sur cette toiture.\"" in javascript
    assert "warning: \"Orientation de toiture manquante.\"" in javascript
    assert "warning: \"Inclinaison de toiture manquante ou invalide.\"" in javascript


def test_project_totals_aggregate_roof_results_month_by_month() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "function aggregateRoofProduction(roofResults)" in javascript
    assert "const monthlyProductionKwh = Array(12).fill(0);" in javascript
    assert "result.monthlyProductionKwh?.forEach((value, monthIndex) => {" in javascript
    assert "monthlyProductionKwh[monthIndex] += Number(value) || 0;" in javascript


def test_production_state_keeps_roof_details_and_stale_marker() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "production: null," in javascript
    assert "productionStale: true," in javascript
    assert "function markProductionAsStale(message" in javascript
    assert "applicationState.production = {" in javascript
    assert "calculatedAt: new Date().toISOString()," in javascript
    assert "roofs," in javascript
    assert "totals" in javascript


def test_production_button_triggers_explicit_calculation() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "calculate-project-production-button" in javascript
    assert "calculate-project-production-button-page" in javascript
    assert "await calculateProjectProduction();" in javascript


def test_application_step_supports_production_view_navigation() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert 'step === "layout" || step === "production"' in javascript
    assert 'productionStepButton?.classList.toggle("is-active", workspaceMode === "production")' in javascript
    assert 'productionStepView?.classList.toggle("is-hidden", workspaceMode !== "production")' in javascript
    assert 'title.textContent = "Étude de production";' in javascript
    assert 'productionStepButton?.addEventListener("click", () => {' in javascript
    assert 'setApplicationStep("production");' in javascript


def test_application_step_supports_financial_view_navigation() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert 'step === "layout" || step === "production" || step === "financial"' in javascript
    assert 'financialStepButton?.classList.toggle("is-active", workspaceMode === "financial")' in javascript
    assert 'financialStepView?.classList.toggle("is-hidden", workspaceMode !== "financial")' in javascript
    assert 'title.textContent = "Données financières";' in javascript
    assert 'financialStepButton?.addEventListener("click", () => {' in javascript
    assert 'setApplicationStep("financial");' in javascript


def test_slope_percent_conversion_helpers_exist() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "function slopePercentToDegrees(slopePercent)" in javascript
    assert "return Math.atan(percent / 100) * 180 / Math.PI;" in javascript
    assert "function slopeDegreesToPercent(degrees)" in javascript
    assert "return Math.tan(angle * Math.PI / 180) * 100;" in javascript
    assert "roof.slopePercent" in javascript
    assert "active-roof-slope-percent" in javascript


def test_panel_deletion_is_centralized_for_button_and_delete_key() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "function deleteSelectedPanels()" in javascript
    assert "function handlePanelDeletionKey(event)" in javascript
    assert "if (event.key !== \"Delete\" && event.key !== \"Del\")" in javascript
    assert "selectedPanelIds.size === 0" in javascript
    assert "deleteSelectedPanels();" in javascript
    assert "document.addEventListener(\"keydown\", handlePanelDeletionKey);" in javascript
    assert "delete-selected-panels-button" in javascript


def test_financial_calculation_pipeline_and_battery_quote_constraints_exist() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "applicationState.financialData" in javascript
    assert "const DEFAULT_ELECTRICITY_PRICE_EURO_PER_KWH = 0.24;" in javascript
    assert "function syncFinancialDataFromInputs()" in javascript
    assert "function calculateProjectProfitability()" in javascript
    assert "function calculateAnnualElectricityCost(annualConsumptionKwh, electricityPriceEuroPerKwh)" in javascript
    assert "return consumption * price;" in javascript
    assert "function refreshAnnualElectricityCost()" in javascript
    assert "financialData.clientConsumption.electricityPriceEuroPerKwh" in javascript
    assert "annualCostBeforePv = annualConsumptionKwh * priceEuroPerKwh;" in javascript
    assert "annualCostAfterPv = gridEnergyPurchasedKwh * priceEuroPerKwh;" in javascript

    assert "function handleBatteryCapacityChange()" in javascript
    assert "if (value !== 5.12 && value !== 15.36)" in javascript
    assert "battery.maximumChargePowerKw = 5;" in javascript
    assert "battery.maximumDischargePowerKw = 5;" in javascript
    assert "battery.minimumSocPercent = 15;" in javascript
    assert "battery.maximumDepthOfDischargePercent = 85;" in javascript

    assert "function calculateMaximumBatteryEnergyForInterval(powerKw, intervalMinutes)" in javascript
    assert "return Number(powerKw) * (Number(intervalMinutes) / 60);" in javascript
    assert "const intervalMinutes = 15;" in javascript

    assert "function chargeBattery({" in javascript
    assert "function dischargeBattery({" in javascript
    assert "const minimumStoredEnergyKwh = batteryCapacityKwh * 0.15;" in javascript
    assert "const availableStoredEnergyKwh = Math.max(0, batteryStoredEnergyKwh - minimumStoredEnergyKwh);" in javascript
    assert "Math.max(minimumStoredEnergyKwh, batteryStoredEnergyKwh - actualExtractedEnergyKwh)" in javascript

    assert "function simulateBatteryEnergyDeliveredKwh(" in javascript
    assert "365 * 24 * 4" in javascript

    assert "function resolveInstallationCostFromQuote()" in javascript
    assert "quote.totals?.netPayableTtc" in javascript
    assert "quote.netPayableTtc" in javascript
    assert "quote.netToPay" in javascript
    assert "source: \"quote-net-payable\"" in javascript
    assert "quote.totals?.totalTtc" in javascript
    assert "source: \"quote-total-ttc\"" in javascript
    assert "function syncInstallationCostFromQuote()" in javascript
    assert "investment.installationCostTtc = resolved.value;" in javascript
    assert "renderQuoteCostInFinancialPage();" in javascript
    assert "if (!Number.isFinite(investment.installationCostTtc) || investment.installationCostTtc <= 0)" in javascript


def test_tri_is_absent_from_frontend_logic() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "TRI" not in javascript
    assert "calculateInternalRateOfReturn" not in javascript


def test_energy_input_sync_is_bound_to_selected_roof() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "function syncRoofEnergyInputsFromActiveRoof()" in javascript
    assert "function saveRoofEnergyInputsToActiveRoof()" in javascript
    assert "syncRoofEnergyInputsFromActiveRoof?.();" in javascript or "syncRoofEnergyInputsFromActiveRoof();" in javascript


def test_layout_v11_architecture_files_exist() -> None:
    base = FRONTEND / "js" / "layout-v11"

    expected_files = [
        "LayoutController.js",
        "LayoutStore.js",
        "CoordinateSystem.js",
        "RoofManager.js",
        "RoofGeometry.js",
        "RoofRenderer.js",
        "PanelManager.js",
        "PanelGeometry.js",
        "PanelRenderer.js",
        "AutoLayoutEngine.js",
        "PanelInteractionController.js",
        "SnapEngine.js",
        "CollisionEngine.js",
        "LayoutCapture.js",
        "LayoutSerializer.js"
    ]

    for filename in expected_files:
        assert (base / filename).exists(), f"Missing layout-v11 file: {filename}"


def test_layout_v11_feature_flag_and_controller_hooks_exist() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert 'import { LayoutController } from "./layout-v11/LayoutController.js";' in javascript
    assert "const USE_LAYOUT_ENGINE_V11 = true;" in javascript
    assert "let layoutV11Controller = null;" in javascript
    assert "function ensureLayoutV11Controller()" in javascript
    assert "function migrateLayoutV10ToV11(oldState)" in javascript


def test_layout_v11_roof_creation_and_validation_contract_exists() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")
    layout_controller = (FRONTEND / "js" / "layout-v11" / "LayoutController.js").read_text(encoding="utf-8")
    roof_manager = (FRONTEND / "js" / "layout-v11" / "RoofManager.js").read_text(encoding="utf-8")
    store = (FRONTEND / "js" / "layout-v11" / "LayoutStore.js").read_text(encoding="utf-8")

    assert "const DEFAULT_ROOF_SLOPE_PERCENT = 30;" in store
    assert "version: 11," in store
    assert "createRoofFromCurrentDrawing(pointsLatLng)" in layout_controller
    assert "validateActiveRoof()" in layout_controller
    assert "createRoofFromPoints(pointsLatLng)" in roof_manager
    assert "roof.validated = true;" in roof_manager
    assert "roof.locked = true;" in roof_manager
    assert "roof.slopePercent = DEFAULT_ROOF_SLOPE_PERCENT;" in roof_manager
    assert "roof.tiltDeg = slopePercentToTiltDegrees(DEFAULT_ROOF_SLOPE_PERCENT);" in roof_manager
    assert "roof.azimuthDeg = calculateRoofAzimuthAutomatic(points, referenceEdgeIndex);" in roof_manager

    validate_block = javascript.split("function validateActiveRoof()", 1)[1].split("function unlockActiveRoof()", 1)[0]
    assert "if (USE_LAYOUT_ENGINE_V11) {" in validate_block
    assert "Toiture validée et verrouillée (V11)." in validate_block


def test_layout_v11_multiroof_sync_uses_replacement_not_concat() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")
    roof_renderer = (FRONTEND / "js" / "layout-v11" / "RoofRenderer.js").read_text(encoding="utf-8")

    assert "applicationState.roofs = deduplicateRoofsById(roofs).map((roof) => serializeRoof(roof));" in javascript
    assert "drawingState.roofPolygons = layoutState.roofs.map((roof) => ({" in roof_renderer
    assert "drawingState.selectedRoofPolygonId = layoutState.activeRoofId;" in roof_renderer


def test_layout_v11_roof_drawing_uses_leaflet_draw_created_and_drawstop() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "function installV11RoofDrawingEvents()" in javascript
    assert "window.L.Draw.Event.CREATED" in javascript
    assert "window.L.Draw.Event.DRAWSTOP" in javascript
    assert "function startV11RoofDrawing()" in javascript
    assert "new window.L.Draw.Polygon(mapV11, getV11RoofDrawingOptions())" in javascript
    assert "function handleV11RoofDrawCreated(event)" in javascript
    assert "function handleV11RoofDrawStop()" in javascript
    assert "function finishV11RoofDrawingMode()" in javascript


def test_layout_v11_site_address_geocoding_and_centering_contract_exists() -> None:
    javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

    assert "const DEFAULT_MAP_CENTER_FRANCE = {" in javascript
    assert "project: {" in javascript
    assert "function getProjectSiteAddress()" in javascript
    assert "function getCurrentSiteLocation()" in javascript
    assert "function buildSiteAddressQuery()" in javascript
    assert "function geocodeCurrentSiteAddress()" in javascript
    assert "function resolveCurrentSiteLocation()" in javascript
    assert "function waitForLayoutPageVisibility()" in javascript
    assert "function positionLayoutMapOnCurrentSite()" in javascript
    assert "function centerMapOnCurrentProjectSite()" in javascript
    assert "function initializeLayoutMapV11()" in javascript
    assert "function openLayoutPageV11()" in javascript
    assert "function initializeActiveLayoutEngine()" in javascript
    assert "function destroyExistingLayoutMapV11()" in javascript
    assert "function ensureLayoutMapV11()" in javascript
    assert "function installV11BaseLayers()" in javascript
    assert "function installV11MapEvents()" in javascript
    assert "function setLayoutMapLoading(loading, message = \"\")" in javascript
    assert "let layoutMapV11 = null;" in javascript
    assert "const v11BaseLayers = {" in javascript
    assert "function activateV11BaseLayer(layerKey)" in javascript
    assert "function activateV11FallbackLayer()" in javascript
    assert "function invalidateSiteCoordinatesAfterAddressChange()" in javascript
    assert "function updateProjectSiteMarker(latitude, longitude)" in javascript
    assert "layoutMapV11 = window.L.map(container, getV11MapOptions());" in javascript
