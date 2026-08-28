// Moteur energetique de reference SCTD: simulation chronologique annuelle
// (8760 pas d'1 h, architecture prete pour 17520 pas de 30 min).
//
// Ordre energetique absolu, a chaque pas de temps:
//   PV -> consommation maison -> batterie -> injection -> bridage eventuel
//   deficit -> batterie -> reseau
//
// Le module est purement numerique: il recoit des tableaux et retourne un
// objet resultat. Aucun acces DOM, aucun effet de bord.

export const SIMULATION_RESOLUTION_V1 = Object.freeze({
  HOURLY: 24,
  HALF_HOURLY: 48
});

export const DAYS_IN_MONTH_V1 = Object.freeze([31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);
export const DAYS_IN_YEAR_V1 = 365;

// Lever/coucher moyens par mois (France metropolitaine, latitude ~46 deg).
// Sert uniquement a donner sa forme saisonniere a la journee PV: l'energie
// mensuelle reste celle du projet.
const SUNRISE_BY_MONTH_V1 = Object.freeze([8.3, 7.8, 7.0, 6.0, 5.2, 4.9, 5.1, 5.7, 6.5, 7.2, 7.9, 8.4]);
const SUNSET_BY_MONTH_V1 = Object.freeze([17.2, 18.0, 18.8, 19.6, 20.3, 20.8, 20.7, 20.1, 19.1, 18.1, 17.2, 16.9]);

// Repartition mensuelle de repli quand la production mensuelle reelle du
// projet n'est pas disponible (irradiation type France metropolitaine).
const FALLBACK_MONTHLY_SHARE_V1 = Object.freeze([
  0.036, 0.049, 0.081, 0.101, 0.114, 0.119,
  0.126, 0.115, 0.093, 0.067, 0.055, 0.044
]);

export const DEFAULT_BATTERY_ROUND_TRIP_EFFICIENCY_V1 = 0.95;
export const DEFAULT_BATTERY_DEPTH_OF_DISCHARGE_PERCENT_V1 = 85;
// Repli quand le catalogue ne donne pas de courant max: regime de charge C/3.
export const DEFAULT_BATTERY_C_RATE_V1 = 1 / 3;

const ENERGY_BALANCE_TOLERANCE_V1 = 1e-6;

function monthOfDayIndex() {
  const months = [];
  DAYS_IN_MONTH_V1.forEach((days, month) => {
    for (let i = 0; i < days; i += 1) {
      months.push(month);
    }
  });
  return months;
}

const MONTH_OF_DAY_V1 = Object.freeze(monthOfDayIndex());

function toFinitePositive(value, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
}

function sumSeries(series) {
  let total = 0;
  for (let i = 0; i < series.length; i += 1) {
    total += series[i];
  }
  return total;
}

// Renormalise exactement: somme(serie) === totalKwh a l'arrondi machine pres.
function scaleSeriesToTotal(series, totalKwh) {
  const currentTotal = sumSeries(series);
  if (!(currentTotal > 0) || !(totalKwh > 0)) {
    return series.fill(0);
  }
  const factor = totalKwh / currentTotal;
  for (let i = 0; i < series.length; i += 1) {
    series[i] *= factor;
  }
  return series;
}

function resampleDayCurve(hourlyValues, stepsPerDay) {
  const source = Array.from({ length: 24 }, (_, hour) => Math.max(0, Number(hourlyValues?.[hour]) || 0));
  if (stepsPerDay === 24) {
    return source;
  }
  const stepsPerHour = stepsPerDay / 24;
  const resampled = new Array(stepsPerDay).fill(0);
  for (let step = 0; step < stepsPerDay; step += 1) {
    resampled[step] = source[Math.floor(step / stepsPerHour)] / stepsPerHour;
  }
  return resampled;
}

/**
 * Serie de production annuelle: energie mensuelle reelle du projet, forme
 * journaliere saisonniere (duree du jour variable selon le mois).
 * La somme est strictement egale a annualProductionKwh.
 */
export function buildAnnualProductionSeriesV1({
  annualProductionKwh = 0,
  monthlyProductionKwh = null,
  stepsPerDay = SIMULATION_RESOLUTION_V1.HOURLY
} = {}) {
  const annual = Math.max(0, Number(annualProductionKwh) || 0);
  const series = new Float64Array(DAYS_IN_YEAR_V1 * stepsPerDay);
  if (annual <= 0) {
    return series;
  }

  const monthlyValid = Array.isArray(monthlyProductionKwh)
    && monthlyProductionKwh.length === 12
    && monthlyProductionKwh.some((value) => Number(value) > 0);
  const monthlyTotals = monthlyValid
    ? monthlyProductionKwh.map((value) => Math.max(0, Number(value) || 0))
    : FALLBACK_MONTHLY_SHARE_V1.map((share) => share * annual);

  const stepHours = 24 / stepsPerDay;
  for (let day = 0; day < DAYS_IN_YEAR_V1; day += 1) {
    const month = MONTH_OF_DAY_V1[day];
    const dailyTotal = monthlyTotals[month] / DAYS_IN_MONTH_V1[month];
    const sunrise = SUNRISE_BY_MONTH_V1[month];
    const sunset = SUNSET_BY_MONTH_V1[month];
    const shape = new Array(stepsPerDay).fill(0);
    let shapeSum = 0;
    for (let step = 0; step < stepsPerDay; step += 1) {
      const middle = (step + 0.5) * stepHours;
      if (middle > sunrise && middle < sunset) {
        const weight = Math.sin((Math.PI * (middle - sunrise)) / (sunset - sunrise)) ** 2;
        shape[step] = weight;
        shapeSum += weight;
      }
    }
    if (shapeSum <= 0) {
      continue;
    }
    const offset = day * stepsPerDay;
    for (let step = 0; step < stepsPerDay; step += 1) {
      series[offset + step] = (shape[step] / shapeSum) * dailyTotal;
    }
  }

  return scaleSeriesToTotal(series, annual);
}

/**
 * Serie de consommation annuelle: courbe Linky/Enedis reelle si disponible,
 * sinon profil horaire de la page 03. La somme est strictement egale a
 * annualConsumptionKwh (le profil ne change que la forme, jamais le total).
 */
export function buildAnnualConsumptionSeriesV1({
  annualConsumptionKwh = 0,
  monthlyConsumptionKwh = null,
  dailyProfileHours = null,
  stepsPerDay = SIMULATION_RESOLUTION_V1.HOURLY
} = {}) {
  const series = new Float64Array(DAYS_IN_YEAR_V1 * stepsPerDay);
  const monthlyActual = Array.isArray(monthlyConsumptionKwh) && monthlyConsumptionKwh.length === 12
    ? monthlyConsumptionKwh.map((value) => Number(value))
    : null;
  const hasMonthlyActual = monthlyActual?.every((value) => Number.isFinite(value) && value >= 0) === true;
  const annual = hasMonthlyActual
    ? monthlyActual.reduce((sum, value) => sum + value, 0)
    : Math.max(0, Number(annualConsumptionKwh) || 0);
  if (annual <= 0 && !hasMonthlyActual) {
    return series;
  }

  const daySteps = resampleDayCurve(dailyProfileHours || new Array(24).fill(1 / 24), stepsPerDay);
  const daySum = daySteps.reduce((total, value) => total + value, 0) || 1;

  let day = 0;
  DAYS_IN_MONTH_V1.forEach((daysInMonth, month) => {
    const monthlyTotal = hasMonthlyActual ? monthlyActual[month] : annual * (FALLBACK_MONTHLY_SHARE_V1[month] || 0);
    const dailyTotal = hasMonthlyActual
      ? monthlyTotal / daysInMonth
      : monthlyTotal / daysInMonth;
    for (let monthDay = 0; monthDay < daysInMonth; monthDay += 1, day += 1) {
      const offset = day * stepsPerDay;
      for (let step = 0; step < stepsPerDay; step += 1) {
        series[offset + step] = (daySteps[step] / daySum) * dailyTotal;
      }
    }
  });

  return hasMonthlyActual ? series : scaleSeriesToTotal(series, annual);
}

/**
 * Normalise les caracteristiques batterie a partir du catalogue produit.
 * Une capacite nulle/absente signifie "aucune batterie" (scenario A).
 */
export function normalizeBatterySpecV1(spec = {}) {
  const capacityKwh = Math.max(0, Number(spec?.capacityKwh) || 0);
  if (capacityKwh <= 0) {
    return {
      enabled: false,
      capacityKwh: 0,
      usableCapacityKwh: 0,
      depthOfDischargePercent: 0,
      socMinPercent: 0,
      socMaxPercent: 0,
      maxChargePowerKw: 0,
      maxDischargePowerKw: 0,
      chargeEfficiency: 1,
      dischargeEfficiency: 1,
      roundTripEfficiency: 1
    };
  }

  const depthOfDischargePercent = Math.max(1, Math.min(100,
    toFinitePositive(spec?.depthOfDischargePercent, DEFAULT_BATTERY_DEPTH_OF_DISCHARGE_PERCENT_V1)));
  const socMaxPercent = Math.max(1, Math.min(100, toFinitePositive(spec?.socMaxPercent, 100)));
  const socMinPercent = Math.max(15, Math.min(socMaxPercent - 1,
    Number.isFinite(Number(spec?.socMinPercent))
      ? Number(spec.socMinPercent)
      : socMaxPercent - depthOfDischargePercent));

  const defaultPowerKw = capacityKwh * DEFAULT_BATTERY_C_RATE_V1;
  const maxChargePowerKw = toFinitePositive(spec?.maxChargePowerKw, defaultPowerKw);
  const maxDischargePowerKw = toFinitePositive(spec?.maxDischargePowerKw, defaultPowerKw);

  const roundTrip = Math.max(0.5, Math.min(1,
    toFinitePositive(spec?.roundTripEfficiency, DEFAULT_BATTERY_ROUND_TRIP_EFFICIENCY_V1)));
  const oneWay = Math.sqrt(roundTrip);
  const chargeEfficiency = Math.max(0.5, Math.min(1, toFinitePositive(spec?.chargeEfficiency, oneWay)));
  const dischargeEfficiency = Math.max(0.5, Math.min(1, toFinitePositive(spec?.dischargeEfficiency, oneWay)));

  return {
    enabled: true,
    capacityKwh,
    usableCapacityKwh: capacityKwh * ((socMaxPercent - socMinPercent) / 100),
    depthOfDischargePercent: socMaxPercent - socMinPercent,
    socMinPercent,
    socMaxPercent,
    maxChargePowerKw,
    maxDischargePowerKw,
    chargeEfficiency,
    dischargeEfficiency,
    roundTripEfficiency: chargeEfficiency * dischargeEfficiency,
    productId: spec?.productId || null,
    designation: spec?.designation || ""
  };
}

class EnergyBalanceError extends Error {
  constructor(message, details) {
    super(message);
    this.name = "EnergyBalanceError";
    this.details = details;
  }
}

function assertEnergyBalanceV1(result) {
  const checks = [
    {
      label: "PV = direct + entree batterie + injection + bridage",
      left: result.directSelfConsumptionKwh + result.batteryChargeInputKwh + result.gridExportKwh + result.curtailedKwh,
      right: result.annualProductionKwh
    },
    {
      label: "Consommation = direct + restitue + reseau",
      left: result.directSelfConsumptionKwh + result.batteryDischargeOutputKwh + result.gridImportKwh,
      right: result.annualConsumptionKwh
    },
    {
      label: "Batterie: entree - restitue - pertes - variation SOC",
      left: result.batteryChargeInputKwh - result.batteryDischargeOutputKwh - result.batteryLossesKwh - result.socVariationKwh,
      right: 0
    }
  ];

  checks.forEach((check) => {
    const scale = Math.max(1, Math.abs(check.right));
    const error = Math.abs(check.left - check.right) / scale;
    if (error > ENERGY_BALANCE_TOLERANCE_V1) {
      throw new EnergyBalanceError(
        `ENERGY_BALANCE_NOT_CLOSED: ${check.label} (${check.left} vs ${check.right})`,
        { check: check.label, left: check.left, right: check.right, relativeError: error }
      );
    }
  });
}

/**
 * Simulation chronologique sur l'annee complete.
 * Le SOC est transmis d'un pas au suivant, jamais reinitialise.
 */
export function simulateAnnualEnergyV1({
  productionSeries,
  consumptionSeries,
  battery = {},
  stepsPerDay = SIMULATION_RESOLUTION_V1.HOURLY,
  captureDayIndex = null,
  maxGridExportPowerKw = null
} = {}) {
  const steps = Math.min(productionSeries.length, consumptionSeries.length);
  const stepHours = 24 / stepsPerDay;
  const spec = normalizeBatterySpecV1(battery);

  const socMinKwh = spec.capacityKwh * (spec.socMinPercent / 100);
  const socMaxKwh = spec.capacityKwh * (spec.socMaxPercent / 100);
  const chargeLimitKwh = spec.maxChargePowerKw * stepHours;
  const dischargeLimitKwh = spec.maxDischargePowerKw * stepHours;
  const hasExportLimit = maxGridExportPowerKw !== null
    && maxGridExportPowerKw !== undefined
    && Number.isFinite(Number(maxGridExportPowerKw))
    && Number(maxGridExportPowerKw) >= 0;
  const exportLimitKwh = hasExportLimit
    ? Number(maxGridExportPowerKw) * stepHours
    : Number.POSITIVE_INFINITY;

  let socKwh = socMinKwh;
  const socStartKwh = socKwh;

  let annualProductionKwh = 0;
  let annualConsumptionKwh = 0;
  let directSelfConsumptionKwh = 0;
  let pvSurplusKwh = 0;
  let batteryChargeInputKwh = 0;
  let batteryStoredKwh = 0;
  let batteryDischargeOutputKwh = 0;
  let batteryLossesKwh = 0;
  let curtailedKwh = 0;
  let gridImportKwh = 0;
  let gridExportKwh = 0;
  let batteryFullSteps = 0;
  let batteryEmptySteps = 0;
  let maxObservedChargeKw = 0;
  let maxObservedDischargeKw = 0;
  let socPercentSum = 0;
  let socMinObservedPercent = spec.enabled ? Number.POSITIVE_INFINITY : 0;
  let socMaxObservedPercent = 0;

  const captureStart = Number.isInteger(captureDayIndex) ? captureDayIndex * stepsPerDay : -1;
  const captureEnd = captureStart >= 0 ? captureStart + stepsPerDay : -1;
  const capturedSocPercent = captureStart >= 0 ? [] : null;
  const capturedProduction = captureStart >= 0 ? [] : null;
  const capturedConsumption = captureStart >= 0 ? [] : null;
  const capturedCharge = captureStart >= 0 ? [] : null;
  const capturedDischarge = captureStart >= 0 ? [] : null;

  for (let index = 0; index < steps; index += 1) {
    const production = Math.max(0, productionSeries[index]);
    const consumption = Math.max(0, consumptionSeries[index]);
    annualProductionKwh += production;
    annualConsumptionKwh += consumption;

    // 1. PV -> maison.
    const direct = Math.min(production, consumption);
    directSelfConsumptionKwh += direct;

    const surplus = production - direct;
    let deficit = consumption - direct;
    pvSurplusKwh += surplus;
    let stepDischargeOutputKwh = 0;
    let stepChargeInputKwh = 0;

    // 2. PV -> batterie, puis 3. injection dans la limite reseau et bridage du reliquat.
    if (surplus > 0) {
      let chargeInput = 0;
      if (spec.enabled) {
        const roomInputKwh = (socMaxKwh - socKwh) / spec.chargeEfficiency;
        chargeInput = Math.max(0, Math.min(surplus, chargeLimitKwh, roomInputKwh));
        stepChargeInputKwh = chargeInput;
        const stored = chargeInput * spec.chargeEfficiency;
        socKwh += stored;
        batteryChargeInputKwh += chargeInput;
        batteryStoredKwh += stored;
        batteryLossesKwh += chargeInput - stored;
        const chargeKw = chargeInput / stepHours;
        if (chargeKw > maxObservedChargeKw) {
          maxObservedChargeKw = chargeKw;
        }
      }
      const remainingSurplus = surplus - chargeInput;
      const gridExport = Math.min(remainingSurplus, exportLimitKwh);
      gridExportKwh += gridExport;
      curtailedKwh += remainingSurplus - gridExport;
    }

    // 4. Deficit -> batterie, puis 5. reseau.
    if (deficit > 0 && spec.enabled) {
      const availableOutputKwh = (socKwh - socMinKwh) * spec.dischargeEfficiency;
      const output = Math.max(0, Math.min(deficit, dischargeLimitKwh, availableOutputKwh));
      const drawn = output / spec.dischargeEfficiency;
      socKwh -= drawn;
      batteryDischargeOutputKwh += output;
      stepDischargeOutputKwh = output;
      batteryLossesKwh += drawn - output;
      const dischargeKw = output / stepHours;
      if (dischargeKw > maxObservedDischargeKw) {
        maxObservedDischargeKw = dischargeKw;
      }
      deficit -= output;
    }
    gridImportKwh += Math.max(0, deficit);

    if (spec.enabled) {
      const socPercent = (socKwh / spec.capacityKwh) * 100;
      socPercentSum += socPercent;
      if (socPercent < socMinObservedPercent) {
        socMinObservedPercent = socPercent;
      }
      if (socPercent > socMaxObservedPercent) {
        socMaxObservedPercent = socPercent;
      }
      if (socKwh >= socMaxKwh - 1e-9) {
        batteryFullSteps += 1;
      }
      if (socKwh <= socMinKwh + 1e-9) {
        batteryEmptySteps += 1;
      }
    }

    if (index >= captureStart && index < captureEnd) {
      capturedSocPercent.push(spec.enabled ? (socKwh / spec.capacityKwh) * 100 : 0);
      capturedProduction.push(production);
      capturedConsumption.push(consumption);
      capturedCharge.push(stepChargeInputKwh / stepHours);
      capturedDischarge.push(stepDischargeOutputKwh / stepHours);
    }
  }

  const usedSolarKwh = directSelfConsumptionKwh + batteryDischargeOutputKwh;
  const stepsPerYear = steps;
  const hoursPerStep = stepHours;

  const result = {
    stepsPerDay,
    stepHours,
    stepCount: stepsPerYear,

    annualProductionKwh,
    annualConsumptionKwh,
    directSelfConsumptionKwh,
    pvSurplusKwh,

    batteryChargeInputKwh,
    batteryStoredKwh,
    batteryDischargeOutputKwh,
    batteryLossesKwh,

    curtailedKwh,
    gridImportKwh,
    gridExportKwh,

    usedSolarKwh,
    selfConsumptionRate: annualProductionKwh > 0 ? (usedSolarKwh / annualProductionKwh) * 100 : 0,
    autonomyRate: annualConsumptionKwh > 0 ? (usedSolarKwh / annualConsumptionKwh) * 100 : 0,

    batteryCyclesEquivalent: spec.capacityKwh > 0 ? batteryStoredKwh / spec.capacityKwh : 0,

    socAveragePercent: spec.enabled && stepsPerYear > 0 ? socPercentSum / stepsPerYear : 0,
    socMinPercent: Number.isFinite(socMinObservedPercent) ? socMinObservedPercent : 0,
    socMaxPercent: socMaxObservedPercent,
    socVariationKwh: socKwh - socStartKwh,

    batteryFullHours: batteryFullSteps * hoursPerStep,
    batteryEmptyHours: batteryEmptySteps * hoursPerStep,

    maxObservedChargeKw,
    maxObservedDischargeKw,

    battery: spec,
    capturedDay: capturedSocPercent
      ? {
        dayIndex: captureDayIndex,
        socPercent: capturedSocPercent,
        chargeKw: capturedCharge,
        dischargeKw: capturedDischarge,
        productionKwh: capturedProduction,
        consumptionKwh: capturedConsumption
      }
      : null
  };

  assertEnergyBalanceV1(result);
  return result;
}

/** Jour dont la production est la plus proche de la moyenne annuelle. */
export function findRepresentativeDayIndexV1(productionSeries, stepsPerDay = SIMULATION_RESOLUTION_V1.HOURLY) {
  const total = sumSeries(productionSeries);
  if (!(total > 0)) {
    return 180;
  }
  const target = total / DAYS_IN_YEAR_V1;
  let bestDay = 0;
  let bestDelta = Number.POSITIVE_INFINITY;
  for (let day = 0; day < DAYS_IN_YEAR_V1; day += 1) {
    let dayTotal = 0;
    const offset = day * stepsPerDay;
    for (let step = 0; step < stepsPerDay; step += 1) {
      dayTotal += productionSeries[offset + step];
    }
    const delta = Math.abs(dayTotal - target);
    if (delta < bestDelta) {
      bestDelta = delta;
      bestDay = day;
    }
  }
  return bestDay;
}

/**
 * Scenarios A (sans batterie) et B (batterie selectionnee) sur exactement la
 * meme production, la meme consommation et la meme periode.
 */
export function runAnnualEnergyScenariosV1({
  annualProductionKwh = 0,
  monthlyProductionKwh = null,
  annualConsumptionKwh = 0,
  monthlyConsumptionKwh = null,
  dailyProfileHours = null,
  battery = {},
  stepsPerDay = SIMULATION_RESOLUTION_V1.HOURLY,
  maxGridExportPowerKw = 0
} = {}) {
  const productionSeries = buildAnnualProductionSeriesV1({ annualProductionKwh, monthlyProductionKwh, stepsPerDay });
  const effectiveAnnualConsumptionKwh = Array.isArray(monthlyConsumptionKwh) && monthlyConsumptionKwh.length === 12
    ? monthlyConsumptionKwh.reduce((sum, value) => sum + Math.max(0, Number(value) || 0), 0)
    : annualConsumptionKwh;
  const consumptionSeries = buildAnnualConsumptionSeriesV1({ annualConsumptionKwh: effectiveAnnualConsumptionKwh, monthlyConsumptionKwh, dailyProfileHours, stepsPerDay });
  const representativeDayIndex = findRepresentativeDayIndexV1(productionSeries, stepsPerDay);

  const withoutBattery = simulateAnnualEnergyV1({
    productionSeries,
    consumptionSeries,
    battery: {},
    stepsPerDay,
    captureDayIndex: representativeDayIndex,
    maxGridExportPowerKw
  });
  const withBattery = simulateAnnualEnergyV1({
    productionSeries,
    consumptionSeries,
    battery,
    stepsPerDay,
    captureDayIndex: representativeDayIndex,
    maxGridExportPowerKw
  });

  const theoreticalAutonomyCeiling = effectiveAnnualConsumptionKwh > 0
    ? Math.min(1, annualProductionKwh / effectiveAnnualConsumptionKwh) * 100
    : 0;

  return {
    productionSeries,
    consumptionSeries,
    representativeDayIndex,
    withoutBattery,
    withBattery,
    theoreticalAutonomyCeiling
  };
}
