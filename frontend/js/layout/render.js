export function applyPanelStyle(panel, state = {}) {
  if (!panel.layer) {
    return;
  }
  panel.layer.setStyle({
    color: state.invalid ? "#d9534f" : (state.selected ? "rgba(250, 180, 59, 0.96)" : "rgba(220, 230, 240, 0.9)"),
    weight: state.selected || state.dragging ? 2 : 1,
    fillColor: "#080b0d",
    fillOpacity: state.visible === false ? 0 : 0.95,
    opacity: state.visible === false ? 0 : 1,
    interactive: state.visible !== false,
    className: state.invalid
      ? "solar-panel solar-panel--invalid"
      : (state.dragging ? "solar-panel solar-panel--dragging" : (state.selected ? "solar-panel solar-panel--selected" : "solar-panel"))
  });
}

export function createPanelLayer(map, panel, options = {}) {
  if (!window.L) {
    return null;
  }
  const layer = window.L.polygon(panel.latLngCorners || [], {
    pane: options.pane ?? "overlayPane",
    color: "rgba(220, 230, 240, 0.9)",
    weight: 1,
    fillColor: "#080b0d",
    fillOpacity: 0.95,
    className: "solar-panel",
    interactive: options.interactive !== false
  });

  if (options.layerGroup) {
    layer.addTo(options.layerGroup);
  } else {
    layer.addTo(map);
  }

  if (typeof options.onPanelClick === "function") {
    layer.on("click", (event) => {
      options.onPanelClick(panel, event);
    });
  }

  panel.layer = layer;
  applyPanelStyle(panel, options.state || {});
  return layer;
}

export function updatePanelLayer(map, panel, options = {}) {
  if (!panel.layer) {
    return createPanelLayer(map, panel, options);
  }
  panel.layer.setLatLngs(panel.latLngCorners || []);
  if (options.layerGroup && !options.layerGroup.hasLayer(panel.layer)) {
    panel.layer.addTo(options.layerGroup);
  }
  applyPanelStyle(panel, options.state || {});
  return panel.layer;
}

export function removePanelLayer(panel) {
  if (!panel.layer) {
    return;
  }
  panel.layer.remove();
  panel.layer = null;
}

export function renderPanels(map, panels, options = {}) {
  return panels.map((panel) => updatePanelLayer(map, panel, {
    layerGroup: options.layerGroup,
    pane: options.pane,
    onPanelClick: options.onPanelClick,
    interactive: options.interactive,
    state: options.getState ? options.getState(panel) : {}
  }));
}

export function clearRenderedPanels(panels) {
  panels.forEach((panel) => removePanelLayer(panel));
}

export function setPanelsVisibility(panels, visible) {
  panels.forEach((panel) => applyPanelStyle(panel, { visible }));
}