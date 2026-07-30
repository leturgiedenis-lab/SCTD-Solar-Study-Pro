const selectedPanelIds = new Set();

export function selectPanel(panelId, additive = false) {
  if (!additive) {
    selectedPanelIds.clear();
  }
  if (panelId) {
    selectedPanelIds.add(panelId);
  }
}

export function togglePanelSelection(panelId) {
  if (!panelId) {
    return;
  }
  if (selectedPanelIds.has(panelId)) {
    selectedPanelIds.delete(panelId);
    return;
  }
  selectedPanelIds.add(panelId);
}

export function clearPanelSelection() {
  selectedPanelIds.clear();
}

export function isPanelSelected(panelId) {
  return selectedPanelIds.has(panelId);
}

export function getSelectedPanelIds() {
  return Array.from(selectedPanelIds);
}

export class PanelSelectionManager {
  select(panelId, additive = false) {
    selectPanel(panelId, additive);
  }

  deselect(panelId) {
    selectedPanelIds.delete(panelId);
  }

  clear() {
    clearPanelSelection();
  }

  toggle(panelId) {
    togglePanelSelection(panelId);
  }

  getSelectedIds() {
    return getSelectedPanelIds();
  }

  getSelectedPanels(panels) {
    return panels.filter((panel) => isPanelSelected(panel.id));
  }

  isSelected(panelId) {
    return isPanelSelected(panelId);
  }
}