export class MapRenderer {
  constructor(options) {
    this.getStoreState = options?.getStoreState || (() => null);
    this.clearVisualLayers = options?.clearVisualLayers || (() => {});
    this.renderRoofs = options?.renderRoofs || (() => {});
    this.renderPanels = options?.renderPanels || (() => {});
    this.attachEvents = options?.attachEvents || (() => {});
    this.restoreSelection = options?.restoreSelection || (() => {});
  }

  renderLayoutFromStore() {
    const state = this.getStoreState();
    if (!state) {
      return false;
    }

    // Renderer is view-only: it never mutates store state.
    this.clearVisualLayers();
    this.renderRoofs(state.roofs || []);
    this.renderPanels(state.roofs || [], state.selectedPanelIds || new Set());
    this.attachEvents();
    this.restoreSelection(state.selectedPanelIds || new Set());

    return true;
  }
}
