import { createElectricalSchemaMasterLayoutV10 } from "./ElectricalSchemaMasterLayoutV10.js";
import { createElectricalSchemaPortraitLayoutV1 } from "./ElectricalSchemaMasterLayoutA4Portrait.js";

function toLabel(value, fallback = "-") {
  const text = String(value || "").trim();
  return text || fallback;
}

function addBlock(scene, block) {
  block.compact = scene.meta?.layoutMode === "a4-portrait";
  scene.blocks.push(block);
  scene.obstacles.push({
    x: block.x,
    y: block.y,
    width: block.width,
    height: block.height,
    margin: 8,
    kind: "block",
    id: block.id
  });
}

export function detectBoundingBoxOverlaps(items = []) {
  const boxes = Array.isArray(items) ? items : [];
  const overlaps = [];
  for (let leftIndex = 0; leftIndex < boxes.length; leftIndex += 1) {
    const left = boxes[leftIndex];
    for (let rightIndex = leftIndex + 1; rightIndex < boxes.length; rightIndex += 1) {
      const right = boxes[rightIndex];
      const separated = left.x + left.width <= right.x
        || right.x + right.width <= left.x
        || left.y + left.height <= right.y
        || right.y + right.height <= left.y;
      if (!separated) {
        overlaps.push({ left: left.id || leftIndex, right: right.id || rightIndex });
      }
    }
  }
  return overlaps;
}

function makeRoofLabel(group, index) {
  return `${toLabel(group?.label, `Toiture ${index + 1}`)} : ${Number(group?.panelCount || 0)} x panneau`;
}

function clamp(value, min, max) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return min;
  }
  return Math.max(min, Math.min(max, numeric));
}

function addCable(scene, payload = {}) {
  const points = Array.isArray(payload?.points) ? payload.points : [];
  if (points.length < 2) {
    return;
  }
    const cable = {
    id: payload.id || `cable-${scene.paths.length + 1}`,
    points,
    stroke: payload.stroke || "#111111",
    width: Number(payload.width || 2),
    polarity: payload.polarity || "",
    label: payload.label || "",
    labelX: Number(payload.labelX || 0),
    labelY: Number(payload.labelY || 0)
  };
  scene.paths.push(cable);
}

function segmentIntersectsBoxInterior(start, end, box = {}) {
  const minX = Number(box.x || 0);
  const maxX = minX + Number(box.width || 0);
  const minY = Number(box.y || 0);
  const maxY = minY + Number(box.height || 0);
  if (start.x === end.x) {
    const x = start.x;
    return x > minX && x < maxX && Math.max(Math.min(start.y, end.y), minY) < Math.min(Math.max(start.y, end.y), maxY);
  }
  if (start.y === end.y) {
    const y = start.y;
    return y > minY && y < maxY && Math.max(Math.min(start.x, end.x), minX) < Math.min(Math.max(start.x, end.x), maxX);
  }
  return false;
}

function buildSceneCollisionDiagnostics(scene) {
  const componentBoxes = scene.obstacles.filter((item) => item.kind === "block");
  const textBoxes = scene.obstacles.filter((item) => item.kind === "label");
  const lineOverComponent = [];
  const lineOverText = [];
  const lineOverLabel = [];
  scene.paths.forEach((path) => {
    path.points.slice(1).forEach((point, index) => {
      const start = path.points[index];
      componentBoxes.forEach((box) => {
        if (segmentIntersectsBoxInterior(start, point, box)) {
          lineOverComponent.push({ path: path.id, box: box.id });
        }
      });
      textBoxes.forEach((box) => {
        if (segmentIntersectsBoxInterior(start, point, box)) {
          lineOverText.push({ path: path.id, box: box.id });
          lineOverLabel.push({ path: path.id, box: box.id });
        }
      });
    });
  });
  return {
    componentOverlaps: scene.debug.overlaps,
    textOverlaps: scene.debug.overlaps.filter((item) => String(item.left).startsWith("label-") || String(item.right).startsWith("label-")),
    lineOverComponent,
    lineOverText,
    lineOverLabel,
    symbolOverSymbol: []
  };
}

function addVerticalEarthBond(scene, x, yTop, yBottom) {
  addCable(scene, {
    id: `earth-${scene.paths.length + 1}`,
    points: [
      { x: Math.round(x), y: Math.round(yTop) },
      { x: Math.round(x), y: Math.round(yBottom) }
    ],
    stroke: "#218a42",
    width: 1.7
  });
}

function drawSafeLabelV1(scene, payload = {}) {
  const text = String(payload?.text || "").trim();
  if (!text) {
    return null;
  }
  const x = Number(payload?.x || 0);
  const y = Number(payload?.y || 0);
  const fontSize = Number(payload?.fontSize || 13);
  const width = Math.max(34, Math.round(text.length * (fontSize * 0.57)) + 8);
  const compact = scene.meta?.layoutMode === "a4-portrait";
  const height = compact ? Math.max(5, Math.round(fontSize * 1.6)) : Math.max(18, Math.round(fontSize * 1.6));
  scene.texts.push({
    x,
    y,
    text,
    fontSize,
    fontWeight: payload?.fontWeight || 600,
    align: payload?.align || "start",
    source: payload?.source || ""
  });
  scene.obstacles.push({
    x: x - 4,
    y: y - height + 4,
    width: width + 8,
    height: height,
    margin: 4,
    kind: "label",
    id: payload?.id || `label-${scene.texts.length}`
  });
  return { width, height };
}

export function buildElectricalSchemaSceneV1(config = {}) {
  const master = config?.layoutMode === "a4-portrait"
    ? createElectricalSchemaPortraitLayoutV1(config)
    : createElectricalSchemaMasterLayoutV10(config);
  const isPortrait = config?.layoutMode === "a4-portrait";
  const useStaticMasterFixture = config?.debug?.useStaticMasterFixture === true;
  const isStaticMasterTest = useStaticMasterFixture;
  const phase = config?.inverter?.phase === "triphase" ? "triphase" : "monophase";
  const strings = Array.isArray(config?.electricalStrings)
    ? config.electricalStrings
    : (Array.isArray(config?.strings) ? config.strings : []);

  const effectiveRoofGroups = Array.isArray(config?.roofGroups) && config.roofGroups.length > 0
    ? config.roofGroups
    : (useStaticMasterFixture ? master.pvGroups.map((group, index) => ({
      roofId: group.roofId,
      label: group.label,
      panelCount: group.panelCount,
      panelIds: Array.from({ length: Number(group.panelCount || 0) }, (_, panelIndex) => `${group.roofId}-panel-${panelIndex + 1}`),
      fallback: true,
      fallbackStringId: `S${index + 1}`,
      fallbackMppt: (index % 2) + 1,
      fallbackCableSectionMm2: 4
    })) : []);
  const panelById = new Map(
    effectiveRoofGroups.flatMap((group) => (Array.isArray(group?.panelIds) ? group.panelIds : []))
      .map((panelId) => [String(panelId), panelId])
  );
  const renderStringGroups = strings
    .map((stringEntry, index) => {
      const requestedPanelIds = Array.isArray(stringEntry?.panelIds)
        ? [...new Set(stringEntry.panelIds.map((panelId) => String(panelId || "").trim()).filter(Boolean))]
        : [];
      const resolvedPanelIds = requestedPanelIds.filter((panelId) => panelById.has(panelId));
      const missingPanelIds = requestedPanelIds.filter((panelId) => !panelById.has(panelId));
      const roofId = String(stringEntry?.roofId || "").trim()
        || effectiveRoofGroups.find((group) => resolvedPanelIds.some((panelId) => (group.panelIds || []).map(String).includes(panelId)))?.roofId
        || `string-roof-${index + 1}`;
      const stringIndex = Number(stringEntry?.index || index + 1);
      return {
        ...stringEntry,
        id: String(stringEntry?.id || `string-${stringIndex}`),
        index: stringIndex,
        stringId: `S${stringIndex}`,
        roofId,
        panelIds: resolvedPanelIds,
        panelCount: resolvedPanelIds.length,
        requestedPanelCount: requestedPanelIds.length,
        missingPanelIds,
        label: `S${stringIndex} - ${resolvedPanelIds.length} panneaux`
      };
    })
    .sort((left, right) => left.index - right.index);

  const scene = {
    meta: {
      width: master.page.width,
      height: master.page.height,
      projectId: String(config?.projectId || ""),
      projectReference: String(config?.projectReference || ""),
      clientName: String(config?.clientName || ""),
      powerKwc: config?.totals?.panelCountLayout && config?.panel?.powerWp
        ? `${(Number(config.totals.panelCountLayout) * Number(config.panel.powerWp) / 1000).toFixed(2).replace(".", ",")} kWc`
        : "-",
      schemaStatus: String(config?.validation?.status || config?.schemaStatus || "needs_validation"),
      layoutMode: config?.layoutMode === "a4-portrait" ? "a4-portrait" : "master-v10-fixed",
      manualStringsCount: strings.length,
      phase,
      staticMasterTest: isStaticMasterTest
    },
    blocks: [],
    paths: [],
    texts: [],
    symbols: [],
    products: {
      panel: config?.panel && typeof config.panel === "object" ? { ...config.panel } : {},
      inverter: config?.inverter && typeof config.inverter === "object" ? { ...config.inverter } : {}
    },
    zones: {
      master
    },
    obstacles: [],
    debug: {
      routing: [],
      overlaps: [],
      renderStrings: {
        manualStringsCount: strings.length,
        renderStringsCount: renderStringGroups.length,
        strings: renderStringGroups.map((stringEntry) => ({
          index: stringEntry.index,
          requestedPanelCount: stringEntry.requestedPanelCount,
          resolvedPanelCount: stringEntry.panelCount,
          renderedPanelSymbols: stringEntry.panelCount,
          missingPanelIds: (stringEntry.missingPanelIds || []).slice()
        })),
        totalResolvedPanels: renderStringGroups.reduce((sum, stringEntry) => sum + stringEntry.panelCount, 0),
        totalRenderedPanelSymbols: renderStringGroups.reduce((sum, stringEntry) => sum + stringEntry.panelCount, 0)
      }
    }
  };
  scene.renderStrings = renderStringGroups.map((stringEntry) => ({
    id: stringEntry.id,
    index: stringEntry.index,
    label: stringEntry.stringId,
    panelIds: stringEntry.panelIds.slice(),
    panels: stringEntry.panelIds.map((panelId) => ({ id: panelId })),
    panelCount: stringEntry.panelCount,
    requestedPanelCount: stringEntry.requestedPanelCount,
    missingPanelIds: (stringEntry.missingPanelIds || []).slice(),
    roofIds: Array.isArray(stringEntry.roofIds) ? stringEntry.roofIds.slice() : []
  }));
  const dcBlock = {
    id: "dc",
    kind: "dcCabinet",
    x: master.dcCabinet.x,
    y: master.dcCabinet.y,
    width: master.dcCabinet.width,
    height: master.dcCabinet.height,
    label: toLabel(config?.dcCabinet?.label, "Coffret DC 2+2"),
    details: ["QDC1 30A", "QDC2 30A", "SPD1 Type 2", "SPD2 Type 2", "1000V DC"],
    ports: {
      S1_IN_PLUS: { x: 88, y: 98 },
      S1_IN_MINUS: { x: 94, y: 98 },
      S2_IN_PLUS: { x: 116, y: 98 },
      S2_IN_MINUS: { x: 122, y: 98 },
      MPPT1_OUT_PLUS: { x: 142, y: 105 },
      MPPT1_OUT_MINUS: { x: 142, y: 110 },
      MPPT2_OUT_PLUS: { x: 142, y: 112 },
      MPPT2_OUT_MINUS: { x: 142, y: 117 }
    }
  };
  const inverterBlock = {
    id: "inverter",
    kind: "deyeInverter",
    x: master.inverter.x,
    y: master.inverter.y,
    width: master.inverter.width,
    height: master.inverter.height,
    label: toLabel(config?.inverter?.model, "DEYE 6kW"),
    mpptCount: Number(config?.inverter?.mpptCount || 2) || 2,
    details: ["MPPT1", "MPPT2", "DC + / -", phase === "triphase" ? "Sortie AC 3P+N" : "Sortie AC mono"],
    ports: {
      MPPT1_IN_PLUS: { x: 90, y: 132 },
      MPPT1_IN_MINUS: { x: 97, y: 132 },
      MPPT2_IN_PLUS: { x: 118, y: 132 },
      MPPT2_IN_MINUS: { x: 125, y: 132 },
      BATTERY_INVERTER_PORT: { x: 142, y: 149 },
      AC_OUT: { x: 105, y: 166 }
    }
  };
  const acBlock = {
    id: "ac",
    kind: phase === "triphase" ? "acCabinetTri" : "acCabinetMono",
    x: master.acCabinet.x,
    y: master.acCabinet.y,
    width: master.acCabinet.width,
    height: master.acCabinet.height,
    label: toLabel(config?.acCabinet?.label, phase === "triphase" ? "Coffret AC tri" : "Coffret AC mono"),
    details: phase === "triphase"
      ? ["ID1 40A 4P", "QAC1 40A", "QAC2 40A", "SPD1 Type 2"]
      : ["ID1 40A 30mA", "QAC1 32A 2P", "QAC2 32A", "SPD1 Type 2"],
    ports: {
      AC_IN: { x: 105, y: 177 },
      AC_OUT: { x: 105, y: 203 }
    }
  };
  const tableBlock = {
    id: "table",
    kind: "mainBoard",
    x: master.mainBoard.x,
    y: master.mainBoard.y,
    width: master.mainBoard.width,
    height: master.mainBoard.height,
    label: "Tableau principal",
    details: ["Barre principale", "Départ PV protégé", "Réserve départs"]
  };
  const agcpBlock = {
    id: "agcp",
    kind: "agcp",
    x: master.agcp.x,
    y: master.agcp.y,
    width: master.agcp.width,
    height: master.agcp.height,
    label: "AGCP"
  };
  const linkyBlock = {
    id: "linky",
    kind: "linky",
    x: master.linky.x,
    y: master.linky.y,
    width: master.linky.width,
    height: master.linky.height,
    label: "LINKY"
  };

  if (isPortrait) {
    agcpBlock.x = 112;
    agcpBlock.width = 20;
    linkyBlock.x = 140;
    linkyBlock.width = 20;
    master.grid.x = 181;
  }

  addBlock(scene, dcBlock);
  addBlock(scene, inverterBlock);
  addBlock(scene, acBlock);
  addBlock(scene, tableBlock);
  addBlock(scene, agcpBlock);
  addBlock(scene, linkyBlock);

  if (config?.batteryCabinet?.enabled || isStaticMasterTest) {
    const batteryBlock = {
      id: "battery",
      kind: "batteryCabinet",
      x: master.batteryCabinet.x,
      y: master.batteryCabinet.y,
      width: master.batteryCabinet.width,
      height: master.batteryCabinet.height,
      label: toLabel(config?.batteryCabinet?.label, "Coffret batterie 150A"),
      hasProtection: config?.batteryCabinet?.hasProtection !== false,
      details: [
        "150A",
        "DC 1000V"
      ],
      ports: {
        BATTERY_CABINET_PLUS_PORT: { x: master.batteryCabinet.x, y: master.batteryCabinet.y + master.batteryCabinet.height / 2 - 4 },
        BATTERY_CABINET_MINUS_PORT: { x: master.batteryCabinet.x, y: master.batteryCabinet.y + master.batteryCabinet.height / 2 + 4 }
      }
    };
    addBlock(scene, batteryBlock);

    const batteryModuleBlock = {
      id: "battery-module",
      kind: "batteryModule",
      x: master.batteryModule.x,
      y: master.batteryModule.y,
      width: master.batteryModule.width,
      height: master.batteryModule.height,
      batteryModel: String(config?.batteryModule?.batteryModel || "Batterie").trim(),
      batteryCapacityLabel: String(config?.batteryModule?.batteryCapacityLabel || "").trim(),
      nominalVoltageLabel: String(config?.batteryModule?.nominalVoltageLabel || "").trim(),
      cableSectionMm2: Number(config?.batteryCabinet?.cableSectionMm2 || 50),
      ports: {
        BATTERY_PLUS_PORT: { x: master.batteryModule.x + master.batteryModule.width / 2 - 18, y: master.batteryModule.y },
        BATTERY_MINUS_PORT: { x: master.batteryModule.x + master.batteryModule.width / 2 + 18, y: master.batteryModule.y }
      }
    };
    addBlock(scene, batteryModuleBlock);

    addCable(scene, {
      id: "battery-positive",
      points: [
        { x: batteryBlock.x + batteryBlock.width / 2 - 18, y: batteryBlock.y + batteryBlock.height },
        { x: batteryBlock.x + batteryBlock.width / 2 - 18, y: batteryModuleBlock.y },
        { x: batteryModuleBlock.ports.BATTERY_PLUS_PORT.x, y: batteryModuleBlock.ports.BATTERY_PLUS_PORT.y }
      ],
      stroke: "#c62828",
      width: 2.4,
      polarity: "+",
      label: `2 × ${toLabel(config?.batteryCabinet?.cableSectionMm2, 50)} mm²`,
      labelX: batteryModuleBlock.x + batteryModuleBlock.width / 2 - 28,
      labelY: batteryModuleBlock.y - 4
    });
    addCable(scene, {
      id: "battery-negative",
      points: [
        { x: batteryBlock.x + batteryBlock.width / 2 + 18, y: batteryBlock.y + batteryBlock.height },
        { x: batteryBlock.x + batteryBlock.width / 2 + 18, y: batteryModuleBlock.y },
        { x: batteryModuleBlock.ports.BATTERY_MINUS_PORT.x, y: batteryModuleBlock.ports.BATTERY_MINUS_PORT.y }
      ],
      stroke: "#111827",
      width: 2.4,
      polarity: "-",
      label: "",
      labelX: batteryModuleBlock.x + batteryModuleBlock.width / 2 + 22,
      labelY: batteryModuleBlock.y - 4
    });

    [
      { id: "battery-to-inverter-plus", port: "BATTERY_CABINET_PLUS_PORT", inverterOffset: -4, stroke: "#c62828", polarity: "+" },
      { id: "battery-to-inverter-minus", port: "BATTERY_CABINET_MINUS_PORT", inverterOffset: 4, stroke: "#111827", polarity: "-" }
    ].forEach((conductor) => {
      const cabinetPort = batteryBlock.ports[conductor.port];
      const inverterY = inverterBlock.y + inverterBlock.height / 2 + conductor.inverterOffset;
      addCable(scene, {
        id: conductor.id,
        points: [
          { x: cabinetPort.x, y: cabinetPort.y },
          { x: batteryBlock.x - 6, y: cabinetPort.y },
          { x: batteryBlock.x - 6, y: inverterY },
          { x: inverterBlock.ports.BATTERY_INVERTER_PORT.x, y: inverterY }
        ],
        stroke: conductor.stroke,
        width: 2.4,
        polarity: conductor.polarity,
        label: "",
        labelX: isPortrait ? batteryBlock.x - 14 : inverterBlock.x + 54,
        labelY: isPortrait ? batteryBlock.y - 5 : inverterY - 5
      });
    });
  }

  let cursorY = master.pvArea.y;
  const roofFramesById = new Map();
  const renderedStrings = [];
  const roofColumnCount = isPortrait ? Math.min(3, Math.max(1, renderStringGroups.length)) : 1;
  const roofColumnGap = isPortrait ? 5 : 0;
  const portraitFrameWidth = isPortrait
    ? (master.pvArea.width - ((roofColumnCount - 1) * roofColumnGap)) / roofColumnCount
    : master.pvArea.width - 18;
  renderStringGroups.forEach((group, index) => {
    const panelCount = clamp(Number(group?.panelCount || 0), 1, 24);
    const perRow = isPortrait
      ? (roofColumnCount === 1 ? 6 : 3)
      : Number(master.pvArea.module.perRow || 6);
    const rows = Math.max(1, Math.ceil(panelCount / perRow));
    const groupHeight = isPortrait
      ? Math.min(master.pvArea.height, rows * (master.pvArea.module.height + master.pvArea.module.gapY) + 24)
      : Math.max(70, rows * (master.pvArea.module.height + master.pvArea.module.gapY) + 42);
    const groupY = isPortrait ? master.pvArea.y : cursorY;
    const frame = {
      id: `pv-group-${index + 1}`,
      kind: "roofStringGroup",
      x: isPortrait
        ? master.pvArea.x + (index % roofColumnCount) * (portraitFrameWidth + roofColumnGap)
        : master.pvArea.x,
      y: groupY,
      width: portraitFrameWidth,
      height: groupHeight,
      label: group.label
    };
    frame.stringId = group.stringId;
    frame.roofId = String(group?.roofId || `roof-${index + 1}`);
    frame.panelCount = panelCount;
    addBlock(scene, frame);
    roofFramesById.set(frame.roofId, frame);

    for (let moduleIndex = 0; moduleIndex < panelCount; moduleIndex += 1) {
      const row = Math.floor(moduleIndex / perRow);
      const col = moduleIndex % perRow;
      scene.symbols.push({
        id: `${frame.id}-module-${moduleIndex + 1}`,
        panelId: group.panelIds[moduleIndex],
        stringId: group.stringId,
        kind: "panel-module-v10",
        x: frame.x + (isPortrait ? 10 : 18) + col * (master.pvArea.module.width + master.pvArea.module.gapX),
        y: frame.y + (isPortrait ? 18 : 30) + row * (master.pvArea.module.height + master.pvArea.module.gapY),
        width: master.pvArea.module.width,
        height: master.pvArea.module.height
      });
    }

    if (!isPortrait) {
      cursorY += groupHeight + master.pvArea.groupGap;
    }
  });

  const sourceStrings = renderStringGroups;

  const stringTotalsByRoof = sourceStrings.reduce((acc, row) => {
    const roofId = String(row?.roofId || "").trim();
    if (!roofId) {
      return acc;
    }
    acc.set(roofId, (acc.get(roofId) || 0) + 1);
    return acc;
  }, new Map());

  const stringSeenByRoof = new Map();
  sourceStrings.forEach((stringCfg, index) => {
    const requestedRoofId = String(stringCfg?.roofId || "").trim();
    const frame = roofFramesById.get(requestedRoofId) || roofFramesById.values().next().value;
    if (!frame) {
      return;
    }

    const roofId = frame.roofId;
    const totalForRoof = Math.max(1, Number(stringTotalsByRoof.get(roofId) || 1));
    const currentIndexForRoof = Number(stringSeenByRoof.get(roofId) || 0);
    stringSeenByRoof.set(roofId, currentIndexForRoof + 1);

    const offsetGap = totalForRoof > 1 ? 20 : 0;
    const centerY = Math.round(frame.y + frame.height / 2);
    const startY = centerY - Math.round(((totalForRoof - 1) * offsetGap) / 2);
    const midY = startY + currentIndexForRoof * offsetGap;

    const fallbackPanelCount = Math.max(1, Math.round(Number(frame.panelCount || 0) / totalForRoof));
    const mpptIndex = Number(stringCfg?.mpptIndex || ((index % 2) + 1));

    renderedStrings.push({
      stringId: `S${Number(stringCfg?.index || index + 1)}`,
      index: Number(stringCfg?.index || index + 1),
      mpptIndex,
      cableSectionMm2: Number(stringCfg?.cableSectionMm2 || 4),
      panelCount: Math.max(1, Math.round(Number(stringCfg?.panelCount || fallbackPanelCount))),
      frame,
      midY,
      routeIndex: index
    });
    frame.label = `${renderedStrings[renderedStrings.length - 1].stringId} - ${renderedStrings[renderedStrings.length - 1].panelCount} panneaux`;
  });

  renderedStrings.forEach((stringRow, index) => {
    const midY = Math.round(stringRow.midY);
    const plusY = midY - 7;
    const minusY = midY + 7;
    const dcInY = isPortrait
      ? dcBlock.ports[index === 0 ? "S1_IN_PLUS" : "S2_IN_PLUS"].y
      : dcBlock.y + 46 + (index * 56);
    const pvRailX = isPortrait
      ? stringRow.frame.x + stringRow.frame.width + 3
      : master.rails.pvOutX;

    addCable(scene, {
      id: `pv-dc-plus-${index + 1}`,
      points: [
        { x: stringRow.frame.x + stringRow.frame.width, y: plusY },
        { x: pvRailX, y: plusY },
        { x: pvRailX, y: dcInY },
        { x: dcBlock.ports[index === 0 ? "S1_IN_PLUS" : "S2_IN_PLUS"].x, y: dcInY }
      ],
      stroke: "#b91c1c",
      width: 2,
      polarity: "+"
    });
    addCable(scene, {
      id: `pv-dc-minus-${index + 1}`,
      points: [
        { x: stringRow.frame.x + stringRow.frame.width, y: minusY },
        { x: pvRailX - 3, y: minusY },
        { x: pvRailX - 3, y: dcBlock.ports[index === 0 ? "S1_IN_MINUS" : "S2_IN_MINUS"].y },
        { x: dcBlock.ports[index === 0 ? "S1_IN_MINUS" : "S2_IN_MINUS"].x, y: dcBlock.ports[index === 0 ? "S1_IN_MINUS" : "S2_IN_MINUS"].y }
      ],
      stroke: "#1f2937",
      width: 2,
      polarity: "-"
    });

    drawSafeLabelV1(scene, {
      text: `2 x ${toLabel(stringRow.cableSectionMm2, 4)} mm2`,
      x: isPortrait ? 20 : master.rails.pvOutX - 108,
      y: isPortrait ? master.dcCabinet.y - 4 - (index * 5) : dcInY - 8,
      fontSize: isPortrait ? 2.3 : 11,
      fontWeight: 700
    });
  });

  if (strings.length === 0) {
    drawSafeLabelV1(scene, {
      text: "STRINGS NON DEFINIS - Affectation a realiser dans le calepinage.",
      x: master.pvArea.x,
      y: master.pvArea.y + master.pvArea.height + 12,
      fontSize: 7.5,
      fontWeight: 700
    });
  }

  renderedStrings.forEach((stringRow, index) => {
    const mpptIndex = clamp(Number(stringRow?.mpptIndex || 1), 1, 8);
    const inverterMpptBaseY = isPortrait
      ? inverterBlock.y + ((mpptIndex - 1) * 12)
      : inverterBlock.y + 66 + ((mpptIndex - 1) * 52);
    const dcOutYPlus = isPortrait
      ? dcBlock.y + 7 + (index * 7)
      : dcBlock.y + 48 + (index * 56);
    const dcOutYMinus = dcOutYPlus + (isPortrait ? 5 : 16);

    addCable(scene, {
      id: `dc-mppt-plus-${index + 1}`,
      points: isPortrait
        ? [
          { x: dcBlock.ports[index === 0 ? "MPPT1_OUT_PLUS" : "MPPT2_OUT_PLUS"].x, y: dcBlock.ports[index === 0 ? "MPPT1_OUT_PLUS" : "MPPT2_OUT_PLUS"].y },
          { x: master.rails.dcOutX + (index * 6), y: dcOutYPlus },
          { x: master.rails.dcOutX + (index * 6), y: inverterBlock.y - 6 },
          { x: inverterBlock.ports[index === 0 ? "MPPT1_IN_PLUS" : "MPPT2_IN_PLUS"].x, y: inverterBlock.y - 6 },
          { x: inverterBlock.ports[index === 0 ? "MPPT1_IN_PLUS" : "MPPT2_IN_PLUS"].x, y: inverterBlock.y }
        ]
        : [
          { x: dcBlock.x + dcBlock.width, y: dcOutYPlus },
          { x: master.rails.dcOutX, y: dcOutYPlus },
          { x: master.rails.dcOutX, y: inverterMpptBaseY },
          { x: inverterBlock.x, y: inverterMpptBaseY }
        ],
      stroke: "#b91c1c",
      width: 2,
      polarity: "+"
    });
    addCable(scene, {
      id: `dc-mppt-minus-${index + 1}`,
      points: isPortrait
        ? [
          { x: dcBlock.ports[index === 0 ? "MPPT1_OUT_MINUS" : "MPPT2_OUT_MINUS"].x, y: dcBlock.ports[index === 0 ? "MPPT1_OUT_MINUS" : "MPPT2_OUT_MINUS"].y },
          { x: master.rails.dcOutX - 4 + (index * 6), y: dcOutYMinus },
          { x: master.rails.dcOutX - 4 + (index * 6), y: inverterBlock.y - 3 },
          { x: inverterBlock.ports[index === 0 ? "MPPT1_IN_MINUS" : "MPPT2_IN_MINUS"].x, y: inverterBlock.y - 3 },
          { x: inverterBlock.ports[index === 0 ? "MPPT1_IN_MINUS" : "MPPT2_IN_MINUS"].x, y: inverterBlock.y }
        ]
        : [
          { x: dcBlock.x + dcBlock.width, y: dcOutYMinus },
          { x: master.rails.dcOutX - 14, y: dcOutYMinus },
          { x: master.rails.dcOutX - 14, y: inverterMpptBaseY + 14 },
          { x: inverterBlock.x, y: inverterMpptBaseY + 14 }
        ],
      stroke: "#111827",
      width: 2,
      polarity: "-"
    });

    drawSafeLabelV1(scene, {
      text: `${stringRow.stringId} -> MPPT ${mpptIndex}`,
      x: isPortrait ? 20 : master.rails.dcOutX - 80,
      y: inverterMpptBaseY - 8,
      fontSize: isPortrait ? 2.3 : 11,
      fontWeight: 700
    });
  });

  const acYCenter = acBlock.y + Math.round(acBlock.height / 2);
  const invOutY = inverterBlock.y + Math.round(inverterBlock.height / 2);
  const acCableSection = toLabel(config?.acCabinet?.acCableSectionMm2, "?");

  if (phase === "triphase") {
    if (isPortrait) {
      [-7, 0, 7].forEach((offset, laneIndex) => {
        addCable(scene, {
          id: `inverter-ac-l${laneIndex + 1}`,
          points: [
            { x: inverterBlock.ports.AC_OUT.x + (laneIndex - 1) * 5, y: inverterBlock.ports.AC_OUT.y },
            { x: inverterBlock.ports.AC_OUT.x + (laneIndex - 1) * 5, y: acBlock.y - 6 },
            { x: acBlock.ports.AC_IN.x + (laneIndex - 1) * 5, y: acBlock.y - 6 },
            { x: acBlock.ports.AC_IN.x + (laneIndex - 1) * 5, y: acBlock.ports.AC_IN.y }
          ],
          stroke: "#0f5132",
          width: 1.9
        });
      });
      drawSafeLabelV1(scene, {
        text: `5G${acCableSection} mm2`,
        x: acBlock.x + acBlock.width + 4,
        y: acBlock.y - 2,
        fontSize: 2.3,
        fontWeight: 700
      });
    } else {
    [-10, 0, 10].forEach((offset, laneIndex) => {
      addCable(scene, {
        id: `inverter-ac-l${laneIndex + 1}`,
        points: [
          { x: inverterBlock.x + inverterBlock.width, y: invOutY + offset },
          { x: master.rails.inverterOutX, y: invOutY + offset },
          { x: master.rails.inverterOutX, y: acYCenter + offset },
          { x: acBlock.x, y: acYCenter + offset }
        ],
        stroke: "#0f5132",
        width: 1.9
      });
    });
    drawSafeLabelV1(scene, {
      text: `5G${acCableSection} mm2`,
      x: isPortrait ? 145 : master.rails.inverterOutX - 66,
      y: isPortrait ? master.acCabinet.y - 4 : acYCenter - 22,
      fontSize: isPortrait ? 2.3 : 11,
      fontWeight: 700
    });
    }
  } else {
    addCable(scene, {
      id: "inverter-ac",
      points: [
        { x: inverterBlock.ports.AC_OUT.x, y: inverterBlock.ports.AC_OUT.y },
        { x: master.rails.inverterOutX, y: invOutY },
        { x: master.rails.inverterOutX, y: acYCenter },
        { x: acBlock.x, y: acYCenter }
      ],
      stroke: "#0f5132",
      width: 2.3
    });
    drawSafeLabelV1(scene, {
      text: `3G${acCableSection} mm2`,
      x: master.rails.inverterOutX - 58,
      y: acYCenter - 22,
      fontSize: 11,
      fontWeight: 700
    });
  }

  addCable(scene, {
    id: "ac-mainboard",
    points: isPortrait
      ? [
        { x: acBlock.ports.AC_OUT.x, y: acBlock.ports.AC_OUT.y },
        { x: acBlock.ports.AC_OUT.x, y: tableBlock.y },
        { x: tableBlock.x + tableBlock.width / 2, y: tableBlock.y }
      ]
      : [
      { x: acBlock.x + acBlock.width, y: acYCenter },
      { x: master.rails.acOutX, y: acYCenter },
      { x: master.rails.acOutX, y: tableBlock.y + Math.round(tableBlock.height / 2) },
      { x: tableBlock.x, y: tableBlock.y + Math.round(tableBlock.height / 2) }
      ],
    stroke: "#1f2937",
    width: 2.3
  });

  addCable(scene, {
    id: "mainboard-agcp",
    points: [
      { x: tableBlock.x + Math.round(tableBlock.width / 2), y: tableBlock.y + tableBlock.height },
      { x: tableBlock.x + Math.round(tableBlock.width / 2), y: agcpBlock.y + Math.round(agcpBlock.height / 2) },
      { x: agcpBlock.x, y: agcpBlock.y + Math.round(agcpBlock.height / 2) }
    ],
    stroke: "#111827",
    width: 2
  });

  addCable(scene, {
    id: "agcp-linky",
    points: [
      { x: agcpBlock.x + agcpBlock.width, y: agcpBlock.y + Math.round(agcpBlock.height / 2) },
      { x: linkyBlock.x, y: linkyBlock.y + Math.round(linkyBlock.height / 2) }
    ],
    stroke: "#111827",
    width: 2
  });

  addCable(scene, {
    id: "linky-grid",
    points: [
      { x: linkyBlock.x + linkyBlock.width, y: linkyBlock.y + Math.round(linkyBlock.height / 2) },
      { x: master.grid.x, y: master.grid.y }
    ],
    stroke: "#111827",
    width: 2
  });

  scene.symbols.push({
    id: "grid-symbol",
    kind: "grid",
    x: master.grid.x,
    y: master.grid.y
  });

  scene.symbols.push({
    id: "earth-bus",
    kind: "earth-bus",
    x1: master.earthBus.x1,
    x2: master.earthBus.x2,
    y: master.earthBus.y
  });

  if (isPortrait) {
    [dcBlock, inverterBlock, acBlock].forEach((block, index) => {
      const startY = block.y + block.height;
      const laneX = 10 + (index * 8);
      addCable(scene, {
        id: `earth-portrait-${block.id}`,
        points: [
          { x: block.x + block.width / 2, y: startY },
          { x: laneX, y: startY },
          { x: laneX, y: master.earthBus.y }
        ],
        stroke: "#218a42",
        width: 1.7
      });
    });
    addVerticalEarthBond(scene, tableBlock.x + tableBlock.width / 2, tableBlock.y + tableBlock.height, master.earthBus.y);
  } else {
    [
      { x: dcBlock.x + dcBlock.width / 2, y: dcBlock.y + dcBlock.height },
      { x: inverterBlock.x + inverterBlock.width / 2, y: inverterBlock.y + inverterBlock.height },
      { x: acBlock.x + acBlock.width / 2, y: acBlock.y + acBlock.height },
      { x: tableBlock.x + tableBlock.width / 2, y: tableBlock.y + tableBlock.height }
    ].forEach((bond) => {
      addVerticalEarthBond(scene, bond.x, bond.y, master.earthBus.y);
    });
  }

  if (config?.batteryCabinet?.enabled || isStaticMasterTest) {
    // Aucune connexion PE pour le coffret batterie : maintien strict du métier demandé.
  }

  drawSafeLabelV1(scene, {
    text: isPortrait ? "BARRE PRINCIPALE PE / TERRE" : "Terre (PE)",
    x: isPortrait ? 110 : master.earthBus.x1 + 10,
    y: isPortrait ? master.earthBus.y - 7 : master.earthBus.y - 8,
    fontSize: isPortrait ? 2.5 : 12,
    fontWeight: 700
  });

  scene.debug.overlaps = detectBoundingBoxOverlaps(scene.obstacles);
  scene.debug.collisions = buildSceneCollisionDiagnostics(scene);
  console.info("[SCHEMA_V1][RENDER_STRINGS]", scene.debug.renderStrings);

  return scene;
}

export { drawSafeLabelV1 };
