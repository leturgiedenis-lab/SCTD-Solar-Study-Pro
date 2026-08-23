// Simulation ZERO EXPORT: jamais d'injection reseau ni de revente.
// Reutilise le meme modele annuel deja valide dans l'app (base 40% + bonus
// batterie par palier de capacite) pour les indicateurs annuels, et une
// simulation horaire simple (journee representative) pour les courbes.

function buildPvHourlyShapeV1() {
  const sunrise = 6;
  const sunset = 20;
  return Array.from({ length: 24 }, (_, hour) => {
    if (hour < sunrise || hour > sunset) {
      return 0;
    }
    return Math.pow(Math.sin((Math.PI * (hour - sunrise)) / (sunset - sunrise)), 2);
  });
}

function sumArray(values = []) {
  return values.reduce((total, value) => total + (Number.isFinite(Number(value)) ? Number(value) : 0), 0);
}

export function buildRepresentativeDailyProductionV1(annualProductionKwh = 0) {
  const shape = buildPvHourlyShapeV1();
  const shapeSum = sumArray(shape) || 1;
  const dailyTotal = Math.max(0, Number(annualProductionKwh) || 0) / 365;
  return shape.map((weight) => (weight / shapeSum) * dailyTotal);
}

// Palier de bonus d'autoconsommation apporte par la batterie (meme regle que
// le module de rentabilite existant: getExpectedSelfConsumptionBonusPercent).
export function getBatterySelfConsumptionBonusPercentV1(capacityKwh = 0) {
  const capacity = Number(capacityKwh) || 0;
  if (capacity >= 15) {
    return 30;
  }
  if (capacity >= 5) {
    return 10;
  }
  return 0;
}

const BASE_SELF_CONSUMPTION_PERCENT_V1 = 40;

// Indicateurs annuels ZERO EXPORT pour un scenario donne (sans ou avec batterie).
export function computeAnnualScenarioV1({ annualProductionKwh = 0, annualConsumptionKwh = 0, batteryCapacityKwh = 0 } = {}) {
  const production = Math.max(0, Number(annualProductionKwh) || 0);
  const consumption = Math.max(0, Number(annualConsumptionKwh) || 0);
  const bonusPercent = batteryCapacityKwh > 0 ? getBatterySelfConsumptionBonusPercentV1(batteryCapacityKwh) : 0;
  const directSelfConsumptionKwh = production * (BASE_SELF_CONSUMPTION_PERCENT_V1 / 100);
  const batteryDeliveredKwh = production * (bonusPercent / 100);
  const usedSolarKwh = Math.min(consumption > 0 ? consumption : Infinity, directSelfConsumptionKwh + batteryDeliveredKwh);
  const selfConsumptionPercent = production > 0 ? (usedSolarKwh / production) * 100 : 0;
  const autonomyPercent = consumption > 0 ? (usedSolarKwh / consumption) * 100 : 0;
  const gridPurchaseKwh = Math.max(0, consumption - usedSolarKwh);
  // ZERO EXPORT: le surplus non consomme/stocke est bride, jamais injecte au reseau.
  const curtailedKwh = Math.max(0, production - usedSolarKwh);
  const gridExportKwh = 0;

  return {
    hasBattery: batteryCapacityKwh > 0,
    batteryCapacityKwh: Math.max(0, Number(batteryCapacityKwh) || 0),
    batteryDeliveredKwh,
    directSelfConsumptionKwh,
    usedSolarKwh,
    selfConsumptionPercent,
    autonomyPercent,
    gridPurchaseKwh,
    curtailedKwh,
    gridExportKwh
  };
}

// Simulation horaire (journee representative) pour les courbes + SOC batterie.
export function simulateDailyZeroExportV1({ productionHours = [], consumptionHours = [], batteryCapacityKwh = 0, minimumSocPercent = 15 } = {}) {
  const production = Array.from({ length: 24 }, (_, i) => Math.max(0, Number(productionHours[i]) || 0));
  const consumption = Array.from({ length: 24 }, (_, i) => Math.max(0, Number(consumptionHours[i]) || 0));
  const capacity = Math.max(0, Number(batteryCapacityKwh) || 0);
  const floorPercent = Math.max(0, Math.min(100, Number(minimumSocPercent) || 15));

  if (capacity <= 0) {
    let curtailedKwh = 0;
    let gridPurchaseKwh = 0;
    for (let hour = 0; hour < 24; hour += 1) {
      const surplus = production[hour] - consumption[hour];
      if (surplus > 0) {
        curtailedKwh += surplus; // Zero export: surplus non stockable = bride.
      } else if (surplus < 0) {
        gridPurchaseKwh += -surplus;
      }
    }
    return {
      production, consumption, soc: [], hasBattery: false,
      curtailedKwh, gridPurchaseKwh, gridExportKwh: 0, chargedKwh: 0, dischargedKwh: 0
    };
  }

  let soc = floorPercent;
  const socSeries = [soc];
  let curtailedKwh = 0;
  let gridPurchaseKwh = 0;
  let chargedKwh = 0;
  let dischargedKwh = 0;

  for (let hour = 0; hour < 24; hour += 1) {
    const surplus = production[hour] - consumption[hour];
    const socKwh = (soc / 100) * capacity;
    if (surplus > 0) {
      const roomKwh = Math.max(0, capacity - socKwh);
      const toCharge = Math.min(surplus, roomKwh);
      chargedKwh += toCharge;
      curtailedKwh += Math.max(0, surplus - toCharge); // Zero export: reste bride.
      soc = ((socKwh + toCharge) / capacity) * 100;
    } else if (surplus < 0) {
      const deficit = -surplus;
      const floorKwh = (floorPercent / 100) * capacity;
      const availableKwh = Math.max(0, socKwh - floorKwh);
      const toDischarge = Math.min(deficit, availableKwh);
      dischargedKwh += toDischarge;
      gridPurchaseKwh += Math.max(0, deficit - toDischarge);
      soc = ((socKwh - toDischarge) / capacity) * 100;
    }
    socSeries.push(soc);
  }

  return {
    production, consumption, soc: socSeries, hasBattery: true,
    curtailedKwh, gridPurchaseKwh, gridExportKwh: 0, chargedKwh, dischargedKwh
  };
}

// Cycles equivalents annuels ≈ (energie chargee quotidienne × 365) / capacite.
export function estimateAnnualCyclesV1(dailyChargedKwh = 0, batteryCapacityKwh = 0) {
  const capacity = Number(batteryCapacityKwh) || 0;
  if (capacity <= 0) {
    return 0;
  }
  return Math.round(((Number(dailyChargedKwh) || 0) * 365) / capacity);
}

// Comparatif complet sans/avec batterie (rule 18): toujours les DEUX scenarios.
export function computeBatteryComparisonV1({ annualProductionKwh = 0, annualConsumptionKwh = 0, batteryCapacityKwh = 0 } = {}) {
  const withoutBattery = computeAnnualScenarioV1({ annualProductionKwh, annualConsumptionKwh, batteryCapacityKwh: 0 });
  const withBattery = computeAnnualScenarioV1({ annualProductionKwh, annualConsumptionKwh, batteryCapacityKwh });
  return { withoutBattery, withBattery };
}
