export class PanelSelectionManager {
  constructor() {
    this.selectedIds = new Set();
  }

  select(panelId, additive = false) {
    if (!additive) {
      this.selectedIds.clear();
    }
    if (panelId) {
      this.selectedIds.add(panelId);
    }
  }

  deselect(panelId) {
    this.selectedIds.delete(panelId);
  }

  clear() {
    this.selectedIds.clear();
  }

  toggle(panelId) {
    if (this.selectedIds.has(panelId)) {
      this.selectedIds.delete(panelId);
      return;
    }
    this.selectedIds.add(panelId);
  }

  getSelectedIds() {
    return Array.from(this.selectedIds);
  }

  getSelectedPanels(panels) {
    return panels.filter((panel) => this.selectedIds.has(panel.id));
  }

  isSelected(panelId) {
    return this.selectedIds.has(panelId);
  }
}