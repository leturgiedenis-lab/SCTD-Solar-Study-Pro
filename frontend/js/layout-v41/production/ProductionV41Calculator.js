export const DEFAULT_PANEL_POWER_WP = 500;

function normalizePanelsFromRoofs(layoutState) {
  const roofs = Array.isArray(layoutState?.roofs) ? layoutState.roofs : [];
  return roofs.flatMap((roof) => {
    const roofId = String(roof?.id || "");
    const roofPanels = Array.isArray(roof?.panels) ? roof.panels : [];

    return roofPanels
      .filter((panel) => panel && panel.id)
      .map((panel) => ({
        ...panel,
        roofId: String(panel.roofId || roofId || "unassigned")
      }));
  });
}

export function calculateProductionV41Base(layoutState, options = {}) {
  const panelPowerWp = Number(options.panelPowerWp ?? DEFAULT_PANEL_POWER_WP);
  if (!Number.isFinite(panelPowerWp) || panelPowerWp <= 0) {
    throw new Error("[PRODUCTION_V41] panelPowerWp must be a positive number");
  }

  const directPanels = Array.isArray(layoutState?.panels)
    ? layoutState.panels.filter((panel) => panel && panel.id)
    : [];
  const panels = directPanels.length > 0 ? directPanels : normalizePanelsFromRoofs(layoutState);

  const panelCount = panels.length;
  const installedPowerWp = panels.reduce((sum, panel) => {
    const unitPower = Number(panel?.powerWp ?? panel?.modulePowerWp ?? panelPowerWp);
    return sum + (Number.isFinite(unitPower) && unitPower > 0 ? unitPower : panelPowerWp);
  }, 0);
  const installedPowerKwp = installedPowerWp / 1000;

  const panelsByRoof = panels.reduce((accumulator, panel) => {
    const roofId = panel.roofId || "unassigned";

    if (!accumulator[roofId]) {
      accumulator[roofId] = {
        roofId,
        panelCount: 0,
        installedPowerWp: 0,
        installedPowerKwp: 0
      };
    }

    const unitPower = Number(panel?.powerWp ?? panel?.modulePowerWp ?? panelPowerWp);
    const resolvedPower = Number.isFinite(unitPower) && unitPower > 0 ? unitPower : panelPowerWp;

    accumulator[roofId].panelCount += 1;
    accumulator[roofId].installedPowerWp += resolvedPower;
    accumulator[roofId].installedPowerKwp = accumulator[roofId].installedPowerWp / 1000;

    return accumulator;
  }, {});

  return {
    panelCount,
    panelPowerWp,
    installedPowerWp,
    installedPowerKwp,
    panelsByRoof
  };
}
