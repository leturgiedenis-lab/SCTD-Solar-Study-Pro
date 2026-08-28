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
  const left = Math.floor(fallbackCount / 2);
  const right = fallbackCount - left;
  return [
    { roofId: "roof-demo-1", label: "Toiture 1", panelCount: Math.max(1, left) },
    { roofId: "roof-demo-2", label: "Toiture 2", panelCount: Math.max(1, right) }
  ];
}

export function createElectricalSchemaMasterLayoutV10(config = {}) {
  const panelCountLayout = Number(config?.totals?.panelCountLayout || 0);
  const panelCountQuote = Number(config?.totals?.panelCountQuote || 0);
  const fallbackPanels = panelCountLayout > 0 ? panelCountLayout : (panelCountQuote > 0 ? panelCountQuote : 12);
  const pvGroups = splitPanelsByRoofs(config?.roofGroups, fallbackPanels);

  return {
    page: {
      width: 1680,
      height: 1600,
      inner: {
        x: 40,
        y: 100,
        width: 1600,
        height: 1440
      }
    },
    pvArea: {
      x: 66,
      y: 190,
      width: 600,
      height: 620,
      groupGap: 42,
      module: {
        width: 48,
        height: 24,
        gapX: 8,
        gapY: 8,
        perRow: 6
      }
    },
    dcCabinet: {
      x: 705,
      y: 425,
      width: 175,
      height: 190
    },
    inverter: {
      x: 935,
      y: 395,
      width: 250,
      height: 240
    },
    batteryCabinet: {
      x: 935,
      y: 220,
      width: 250,
      height: 130
    },
    batteryModule: {
      x: 935,
      y: 370,
      width: 250,
      height: 138
    },
    acCabinet: {
      x: 1235,
      y: 425,
      width: 185,
      height: 190
    },
    mainBoard: {
      x: 1460,
      y: 425,
      width: 170,
      height: 190
    },
    agcp: {
      x: 1460,
      y: 750,
      width: 78,
      height: 78
    },
    linky: {
      x: 1552,
      y: 750,
      width: 78,
      height: 78
    },
    grid: {
      x: 1640,
      y: 750
    },
    earthBus: {
      x1: 70,
      x2: 1625,
      y: 1400
    },
    pvGroups,
    rails: {
      pvOutX: 640,
      dcOutX: 900,
      inverterOutX: 1210,
      acOutX: 1445,
      connectionYTop: 468,
      connectionYBottom: 560
    }
  };
}
