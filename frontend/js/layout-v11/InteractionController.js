export class InteractionController {
  constructor(options) {
    this.store = options?.store;
    this.onRenderRequested = options?.onRenderRequested || (() => {});
    this.onStatus = options?.onStatus || (() => {});
    this.history = [];
    this.maxHistory = 50;
  }

  pushHistorySnapshot() {
    const state = this.store?.getState?.();
    if (!state) {
      return;
    }

    const snapshot = {
      activeRoofId: state.activeRoofId,
      mode: state.mode,
      roofs: JSON.parse(JSON.stringify(state.roofs || [])),
      selectedPanelIds: [...(state.selectedPanelIds || new Set())]
    };

    this.history.push(snapshot);
    if (this.history.length > this.maxHistory) {
      this.history.shift();
    }
  }

  undo() {
    const state = this.store?.getState?.();
    if (!state || this.history.length === 0) {
      return false;
    }

    const snapshot = this.history.pop();
    state.activeRoofId = snapshot.activeRoofId;
    state.mode = snapshot.mode;
    state.roofs = snapshot.roofs;
    state.selectedPanelIds = new Set(snapshot.selectedPanelIds);
    this.onRenderRequested();
    this.onStatus("Annulation appliquée.", "info");
    return true;
  }

  selectSinglePanel(panelId) {
    const state = this.store?.getState?.();
    if (!state || !panelId) {
      return;
    }

    state.selectedPanelIds = new Set([String(panelId)]);
    this.onRenderRequested();
  }

  togglePanelSelection(panelId) {
    const state = this.store?.getState?.();
    if (!state || !panelId) {
      return;
    }

    const selected = new Set(state.selectedPanelIds || []);
    const key = String(panelId);

    if (selected.has(key)) {
      selected.delete(key);
    } else {
      selected.add(key);
    }

    state.selectedPanelIds = selected;
    this.onRenderRequested();
  }

  clearSelection() {
    const state = this.store?.getState?.();
    if (!state) {
      return;
    }

    state.selectedPanelIds = new Set();
    this.onRenderRequested();
  }

  setMode(mode) {
    const state = this.store?.getState?.();
    if (!state) {
      return;
    }

    state.mode = mode || "selection";
  }
}
