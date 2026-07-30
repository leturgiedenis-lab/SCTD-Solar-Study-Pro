import { createLayoutV11State } from "./LayoutStore.js";
import { RoofManager } from "./RoofManager.js";
import { syncRoofsToLegacyDrawing } from "./RoofRenderer.js";

export class LayoutController {
  constructor(options) {
    this.map = options.map || null;
    this.legacyDrawingState = options.legacyDrawingState || null;
    this.layoutV11State = createLayoutV11State();
    this.roofManager = new RoofManager(this.layoutV11State);
  }

  getState() {
    return this.layoutV11State;
  }

  migrateLayoutV10ToV11(oldState) {
    const roofs = Array.isArray(oldState?.roofPolygons) ? oldState.roofPolygons : [];
    this.layoutV11State.roofs = [];

    roofs.forEach((roof) => {
      const created = this.roofManager.createRoofFromPoints(roof?.points || []);
      if (!created) {
        return;
      }

      created.validated = roof?.validated === true;
      created.locked = roof?.validated === true;
      created.points = created.pointsLatLng;
      created.slopePercent = Number.isFinite(Number(roof?.slopePercent)) ? Number(roof.slopePercent) : 30;
      created.tiltDeg = Number.isFinite(Number(roof?.tiltDeg)) ? Number(roof.tiltDeg) : created.tiltDeg;
      created.azimuthDeg = Number.isFinite(Number(roof?.azimuthDeg)) ? Number(roof.azimuthDeg) : null;
      created.azimuthSource = roof?.orientationSource === "manual" ? "manual" : "automatic";
      created.requestedPanelCount = Number.isInteger(roof?.requestedPanelCount) ? roof.requestedPanelCount : null;
      created.panels = Array.isArray(roof?.panels) ? roof.panels : [];
      created.area = Number.isFinite(Number(roof?.area)) && Number(roof.area) > 0
        ? Number(roof.area)
        : created.area;
      created.perimeter = Number.isFinite(Number(roof?.perimeter)) && Number(roof.perimeter) > 0
        ? Number(roof.perimeter)
        : created.perimeter;

      if (created.validated) {
        this.roofManager.selectRoof(created.id);
        this.roofManager.validateActiveRoof();
      }
    });

    this.syncToLegacyState();
  }

  startRoofDrawing() {
    if (this.layoutV11State.drawing.active) {
      return false;
    }

    this.layoutV11State.mode = "roof-drawing";
    this.layoutV11State.drawing.active = true;
    this.layoutV11State.drawing.type = "roof";
    this.layoutV11State.drawing.drawer = null;
    this.layoutV11State.drawing.processingCreatedLayer = false;
    this.layoutV11State.drawing.points = [];
    this.layoutV11State.drawing.currentLayerToken = null;
    return true;
  }

  createRoofFromLeafletLayer(layer) {
    const points = typeof layer?.getLatLngs === "function"
      ? layer.getLatLngs()
      : [];

    return this.createRoofFromCurrentDrawing(points);
  }

  createRoofFromCurrentDrawing(pointsLatLng) {
    if (!this.layoutV11State.drawing.active) {
      return null;
    }

    const roof = this.roofManager.createRoofFromPoints(pointsLatLng);
    this.layoutV11State.drawing.active = false;
    this.layoutV11State.drawing.type = null;
    this.layoutV11State.drawing.drawer = null;
    this.layoutV11State.drawing.processingCreatedLayer = false;
    this.layoutV11State.drawing.points = [];
    this.layoutV11State.mode = "selection";

    this.syncToLegacyState();
    return roof;
  }

  selectRoof(roofId) {
    const roof = this.roofManager.selectRoof(roofId);
    this.syncToLegacyState();
    return roof;
  }

  validateActiveRoof() {
    const roof = this.roofManager.validateActiveRoof();
    this.syncToLegacyState();
    return roof;
  }

  syncToLegacyState() {
    if (!this.legacyDrawingState) {
      return;
    }
    syncRoofsToLegacyDrawing(this.layoutV11State, this.legacyDrawingState);
  }
}
