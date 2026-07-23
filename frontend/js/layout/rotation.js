import { normalizeAngle, radiansToDegrees, rotatePoint } from "./geometry.js";
import { clonePanels, getPanelsCenter, isPanelPlacementValid } from "./panels.js";

export function createRotationController(options) {
  const controller = {
    map: options.map,
    selectionManager: options.selectionManager,
    getPanels: options.getPanels,
    getContext: options.getContext,
    onChange: options.onChange,
    onInvalid: options.onInvalid,
    active: null,

    startRotation(pointerEvent) {
      const selectedPanels = this.selectionManager.getSelectedPanels(this.getPanels());
      if (!selectedPanels.length) {
        return;
      }
      this.active = {
        snapshot: clonePanels(selectedPanels),
        selectedIds: this.selectionManager.getSelectedIds()
      };
      this.updateRotation(pointerEvent);
    },

    updateRotation(pointerEvent) {
      if (!this.active || !pointerEvent || !pointerEvent.latlng) {
        return;
      }
      const selectedPanels = this.selectionManager.getSelectedPanels(this.getPanels());
      if (!selectedPanels.length) {
        return;
      }
      const groupCenter = getPanelsCenter(selectedPanels);
      const centerLatLng = this.map.options.crs.unproject(window.L.point(groupCenter.x, groupCenter.y));
      const centerPoint = this.map.latLngToContainerPoint(centerLatLng);
      const pointerPoint = this.map.latLngToContainerPoint(pointerEvent.latlng);
      const angle = normalizeAngle(radiansToDegrees(Math.atan2(pointerPoint.y - centerPoint.y, pointerPoint.x - centerPoint.x)) + 90);
      const rotated = selectedPanels.length === 1
        ? [rotateSinglePanel(selectedPanels[0], angle)]
        : rotatePanelGroup(selectedPanels, angle);
      if (!validateRotatedPanels(rotated, this.getContext(selectedPanels))) {
        return;
      }
      this.onChange(rotated, angle);
    },

    finishRotation(pointerEvent) {
      if (!this.active) {
        return;
      }
      const selectedPanels = this.selectionManager.getSelectedPanels(this.getPanels());
      if (!validateRotatedPanels(selectedPanels, this.getContext(selectedPanels))) {
        this.cancelRotation();
        this.onInvalid?.("Rotation refusée");
        return;
      }
      this.active = null;
    },

    cancelRotation() {
      if (!this.active) {
        return;
      }
      this.onChange(this.active.snapshot, null, true);
      this.active = null;
    }
  };
  return controller;
}

export function rotateSinglePanel(panel, angle) {
  return { ...panel, angle: normalizeAngle(angle) };
}

export function rotatePanelGroup(panels, angle) {
  const center = getPanelsCenter(panels);
  return panels.map((panel) => ({
    ...panel,
    center: rotatePoint(panel.center, center, angle - panel.angle),
    angle: normalizeAngle(angle)
  }));
}

export function validateRotatedPanels(panels, context) {
  return panels.every((panel) => isPanelPlacementValid(panel, { ...context, panels, ignoredPanelId: panel.id }));
}