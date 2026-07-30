export function applyPanelStyle(panel, state = {}) {
  if (!panel.layer) {
    return;
  }
  panel.layer.setStyle({
    color: state.invalid ? "#d9534f" : (state.selected ? "#f47c20" : "#d7dde3"),
    weight: state.selected || state.dragging ? 3 : 1,
    fillColor: "#080b0d",
    fillOpacity: state.visible === false ? 0 : 0.96,
    opacity: state.visible === false ? 0 : 1,
    interactive: true,
    bubblingMouseEvents: false,
    className: state.invalid
      ? "solar-panel solar-panel--invalid"
      : (state.dragging ? "solar-panel solar-panel--dragging" : (state.selected ? "solar-panel solar-panel--selected" : "solar-panel"))
  });
}

export function createPanelLayer(map, panel, options = {}) {
  if (!window.L) {
    return null;
  }
  const interactive = options.interactive !== false;
  const layer = window.L.polygon(panel.latLngCorners || [], {
    pane: options.pane ?? "solarPanelsPane",
    renderer: options.renderer ?? undefined,
    color: "#d7dde3",
    weight: 1,
    fillColor: "#080b0d",
    fillOpacity: 0.96,
    className: "solar-panel",
    interactive,
    bubblingMouseEvents: false
  });

  if (options.layerGroup) {
    layer.addTo(options.layerGroup);
  } else {
    layer.addTo(map);
  }

  layer.options.panelId = panel.id;
  layer.options.panel = panel;
  layer.options.layer = layer;
  layer.options.roofPolygonId = panel.roofPolygonId;

  panel.layer = layer;
  applyPanelStyle(panel, options.state || {});

  const element = layer.getElement?.();
  if (element) {
    element.style.pointerEvents = interactive ? "all" : "none";
    element.style.cursor = interactive ? "grab" : "default";
    element.dataset.panelId = String(panel.id);
    element.dataset.roofId = String(panel.roofPolygonId);
  }

  if (typeof options.attachPanelInteractionHandlers === "function") {
    options.attachPanelInteractionHandlers(layer, panel, {
      ...options,
      map,
      interactive: true
    });
  } else if (typeof options.onPanelClick === "function") {
    layer.on("click", (event) => {
      options.onPanelClick(panel, event);
    });
  }

  if (typeof options.installPanelDomPointerHandler === "function") {
    options.installPanelDomPointerHandler(layer, panel);
  }

  return layer;
}

export function updatePanelLayer(map, panel, options = {}) {
  if (!panel.layer) {
    return createPanelLayer(map, panel, options);
  }
  const interactive = options.interactive !== false;
  panel.layer.setLatLngs(panel.latLngCorners || []);
  if (options.renderer && panel.layer.options.renderer !== options.renderer) {
    panel.layer.options.renderer = options.renderer;
  }
  panel.layer.options.panelId = panel.id;
  panel.layer.options.panel = panel;
  panel.layer.options.layer = panel.layer;
  panel.layer.options.roofPolygonId = panel.roofPolygonId;
  panel.layer.options.interactive = interactive;
  if (options.layerGroup && !options.layerGroup.hasLayer(panel.layer)) {
    panel.layer.addTo(options.layerGroup);
  }

  const element = panel.layer.getElement?.();
  if (element) {
    element.style.pointerEvents = interactive ? "all" : "none";
    element.style.cursor = interactive ? "grab" : "default";
    element.dataset.panelId = String(panel.id);
    element.dataset.roofId = String(panel.roofPolygonId);
  }

  applyPanelStyle(panel, options.state || {});
  if (typeof options.attachPanelInteractionHandlers === "function") {
    options.attachPanelInteractionHandlers(panel.layer, panel, {
      ...options,
      map,
      interactive: true
    });
  }

  if (typeof options.installPanelDomPointerHandler === "function") {
    options.installPanelDomPointerHandler(panel.layer, panel);
  }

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
    renderer: options.renderer,
    onPanelClick: options.onPanelClick,
    attachPanelInteractionHandlers: options.attachPanelInteractionHandlers,
    installPanelDomPointerHandler: options.installPanelDomPointerHandler,
    interactive: options.interactive,
    state: options.getState ? options.getState(panel) : {}
  }));
}

export function attachPanelInteractionHandlers(layer, panel, options = {}) {
  if (!layer || !panel || layer._panelInteractionHandlersInstalled) {
    return;
  }

  const pointerDownHandler = typeof options.onPanelPointerDown === "function"
    ? (event) => {
        const domEvent = event?.originalEvent ?? event;
        window.L?.DomEvent?.stopPropagation?.(domEvent);
        window.L?.DomEvent?.preventDefault?.(domEvent);
        domEvent?.stopPropagation?.();
        domEvent?.preventDefault?.();
        options.onPanelPointerDown(panel, event, layer);
      }
    : null;

  const clickHandler = typeof options.onPanelClick === "function"
    ? (event) => {
        const domEvent = event?.originalEvent ?? event;
        window.L?.DomEvent?.stopPropagation?.(domEvent);
        options.onPanelClick(panel, event, layer);
      }
    : (event) => {
      window.L?.DomEvent?.stopPropagation?.(event?.originalEvent ?? event);
    };

  if (pointerDownHandler) {
    layer.on("mousedown", pointerDownHandler);
    layer.on("touchstart", pointerDownHandler);
  }
  layer.on("click", clickHandler);

  const panelElement = layer.getElement?.();
  if (panelElement && panelElement.dataset.dragHandlersInstalled !== "true") {
    window.L?.DomEvent?.disableClickPropagation?.(panelElement);
    window.L?.DomEvent?.disableScrollPropagation?.(panelElement);
    panelElement.addEventListener("mousedown", (event) => {
      event.stopPropagation();
    }, true);
    panelElement.addEventListener("pointerdown", (event) => {
      event.stopPropagation();
    }, true);
    panelElement.dataset.dragHandlersInstalled = "true";
  }

  layer._panelInteractionHandlersInstalled = true;
  layer._panelInteractionsInstalled = true;
}

export function clearRenderedPanels(panels) {
  panels.forEach((panel) => removePanelLayer(panel));
}

export function setPanelsVisibility(panels, visible) {
  panels.forEach((panel) => applyPanelStyle(panel, { visible }));
}