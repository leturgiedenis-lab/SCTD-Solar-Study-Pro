function clampInt(value, min, max) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return min;
  }
  return Math.max(min, Math.min(max, Math.round(numeric)));
}

function splitPanelsByRoofs(roofGroups = [], fallbackPanelCount = 12) {
  const groups = Array.isArray(roofGroups) ? roofGroups.filter((item) => Number(item?.panelCount || 0) > 0) : [];
  if (groups.length > 0) {
    return groups.map((group, index) => ({
      roofId: String(group?.roofId || `roof-${index + 1}`),
      label: String(group?.label || `Toiture ${index + 1}`),
      panelCount: Math.max(1, Math.round(Number(group?.panelCount || 0)))
    }));
  }

  const fallbackCount = clampInt(fallbackPanelCount, 1, 24);
  return [{ roofId: "roof-demo-1", label: "Toiture 1", panelCount: fallbackCount }];
}

export function createElectricalSchemaPortraitLayoutV1(config = {}) {
  const panelCountLayout = Number(config?.totals?.panelCountLayout || 0);
  const panelCountQuote = Number(config?.totals?.panelCountQuote || 0);
  const fallbackPanels = panelCountLayout > 0 ? panelCountLayout : (panelCountQuote > 0 ? panelCountQuote : 12);
  const pvGroups = splitPanelsByRoofs(config?.roofGroups, fallbackPanels);

  return {
    page: {
      width: 210,
      height: 297,
      inner: { x: 10, y: 8, width: 190, height: 281 }
    },
    headerArea: { x: 10, y: 8, width: 190, height: 17 },
    pvStringsArea: { x: 14, y: 32, width: 182, height: 56 },
    dcProtectionArea: { x: 68, y: 98, width: 74, height: 25 },
    inverterArea: { x: 68, y: 132, width: 74, height: 34 },
    batteryProtectionArea: { x: 150, y: 135, width: 48, height: 30 },
    acProtectionArea: { x: 68, y: 177, width: 74, height: 26 },
    gridArea: { x: 68, y: 211, width: 130, height: 43 },
    earthArea: { x1: 14, x2: 198, y: 264 },
    footerArea: { x: 10, y: 291, width: 190, height: 4 },
    pvArea: {
      x: 14,
      y: 32,
      width: 182,
      height: 56,
      groupGap: 5,
      module: { width: 14, height: 8, gapX: 4, gapY: 4, perRow: 3 }
    },
    dcCabinet: { x: 68, y: 98, width: 74, height: 25 },
    inverter: { x: 68, y: 132, width: 74, height: 34 },
    batteryCabinet: { x: 163, y: 135, width: 40, height: 38 },
    batteryModule: { x: 163, y: 183, width: 40, height: 44 },
    acCabinet: { x: 25, y: 184, width: 112, height: 32 },
    mainBoard: { x: 25, y: 220, width: 112, height: 26 },
    agcp: { x: 25, y: 250, width: 29, height: 18 },
    linky: { x: 70, y: 250, width: 26, height: 18 },
    grid: { x: 140, y: 259, labelX: 146 },
    earthBus: { x1: 14, x2: 198, y: 264 },
    pvGroups,
    rails: {
      pvOutX: 58,
      dcOutX: 154,
      inverterOutX: 160,
      acOutX: 150,
      connectionYTop: 105,
      connectionYBottom: 118
    }
  };
}
