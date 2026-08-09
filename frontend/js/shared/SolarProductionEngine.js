/**
 * SolarProductionEngine.js
 * Moteur de calcul solaire partagé : simulateur prospect ET étude SCTD complète.
 * UNE SEULE logique de calcul pour garantir la cohérence.
 */

// === Constantes officielles SCTD ===
export const SCTD_PVGIS_ENDPOINT = "/api/production/pvgis-v1/calc";
export const SCTD_PVGIS_UPLIFT_FACTOR = 1.10;           // +10% uplift officiel SCTD
export const SCTD_SYSTEM_LOSS_PERCENT = 5;              // 5% pertes système
export const SCTD_DEFAULT_PANEL_WP = 500;               // Jinko Solar 500 Wc
export const SCTD_DEFAULT_PANEL_BRAND = "Jinko Solar";
export const SCTD_DEFAULT_PANEL_MODEL = "Jinko 500 Wc";
export const SCTD_BASE_SELF_CONSUMPTION_RATE = 40;      // 40% autoconsommation de base
export const SCTD_ELECTRICITY_PRICE_EUR_KWH = 0.2516;  // Prix moyen kWh France 2024
export const SIMULATOR_ENERGY_VALUE_EUR_PER_KWH = 0.24; // Valeur énergie simulateur (source unique)

// Grille commerciale officielle SCTD (TTC)
export const SCTD_PRICE_GRID = {
  "6kwc-simple-mono":   7990,
  "6kwc-simple-tri":    8990,
  "6kwc-hybrid-mono":  11490,
  "6kwc-hybrid-tri":   12490,
  "9kwc-simple-mono":  10990,
  "9kwc-simple-tri":   11990,
  "9kwc-hybrid-mono":  14700,
  "9kwc-hybrid-tri":   15800,
};
export const SCTD_PRICE_OPTIONS = {
  ardoise:  300,
  toitPlat: 1000,
  sol:      1000,
  tuile:    0,
};

// Bonus autoconsommation batterie (cf. getExpectedSelfConsumptionBonusPercent)
export const SCTD_BATTERY_SELF_CONSUMPTION_BONUS = {
  capacityGe15Kwh: 30,
  capacityGe5Kwh:  10,
  none:             0,
};

/**
 * Normalise un azimut (0–360, Nord=0, Est=90, Sud=180) dans [0, 360[.
 */
export function normalizeAzimuthDeg(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return ((n % 360) + 360) % 360;
}

/**
 * Convertit l'azimut SCTD (Nord=0, Sud=180) en convention PVGIS (Sud=0, Est=-90, Ouest=+90).
 */
export function azimuthToPvgisAspect(azimuthDeg) {
  const a = normalizeAzimuthDeg(azimuthDeg);
  if (a === null) return null;
  const aspect = a - 180;
  return aspect > 180 ? aspect - 360 : aspect < -180 ? aspect + 360 : aspect;
}

/**
 * Libellé cardinal d'un azimut (Nord=0).
 */
export function azimuthToLabel(azimuthDeg) {
  const a = normalizeAzimuthDeg(azimuthDeg);
  if (a === null) return "Inconnu";
  const dirs = ["Nord","Nord-Nord-Est","Nord-Est","Est-Nord-Est","Est","Est-Sud-Est","Sud-Est","Sud-Sud-Est","Sud","Sud-Sud-Ouest","Sud-Ouest","Ouest-Sud-Ouest","Ouest","Ouest-Nord-Ouest","Nord-Ouest","Nord-Nord-Ouest"];
  return dirs[Math.round(a / 22.5) % 16];
}

/**
 * Retourne le bonus autoconsommation batterie (même logique que SCTD).
 */
export function getBatterySelfConsumptionBonus(battery) {
  if (!battery?.enabled) return 0;
  const cap = Number(battery.capacityKwh) || 0;
  if (cap >= 15) return SCTD_BATTERY_SELF_CONSUMPTION_BONUS.capacityGe15Kwh;
  if (cap >= 5)  return SCTD_BATTERY_SELF_CONSUMPTION_BONUS.capacityGe5Kwh;
  return 0;
}

/**
 * Construit les paramètres PVGIS identiques à SCTD.
 * input : { latitude, longitude, installedPowerKwp, systemLossPercent, tiltDeg, azimuthDeg }
 * azimuthDeg : convention Nord=0 (SCTD) — convertie automatiquement en PVGIS
 */
export function buildPvgisParams(input) {
  const aspect = azimuthToPvgisAspect(input.azimuthDeg);
  return {
    lat: String(Number(input.latitude).toFixed(6)),
    lon: String(Number(input.longitude).toFixed(6)),
    peakpower: String(Number(input.installedPowerKwp).toFixed(4)),
    loss: String(Math.max(0, Math.min(100, Number(input.systemLossPercent ?? SCTD_SYSTEM_LOSS_PERCENT)))),
    angle: String(Number(input.tiltDeg).toFixed(2)),
    aspect: String(Number(aspect).toFixed(2)),
    pvtechchoice: "crystSi",
    mountingplace: "building",
    raddatabase: "PVGIS-SARAH2",
    usehorizon: "1",
    optimalinclination: "0",
    optimalangles: "0",
    outputformat: "json",
  };
}

/**
 * Calcule la production solaire via PVGIS (identique à SCTD).
 * Fallback local si PVGIS indisponible.
 *
 * @param {{
 *   latitude: number,
 *   longitude: number,
 *   installedPowerKwp: number,
 *   tiltDeg: number,
 *   azimuthDeg: number,
 *   systemLossPercent?: number
 * }} input
 * @returns {Promise<{
 *   annualProductionKwh: number,
 *   monthlyProductionKwh: number[],
 *   specificYieldKwhPerKwp: number,
 *   source: string,
 *   isEstimate: boolean,
 *   pvgisRequest?: object
 * }>}
 */
export async function calculateSolarProduction(input) {
  const loss = Number(input.systemLossPercent ?? SCTD_SYSTEM_LOSS_PERCENT);
  const pvgisInput = { ...input, systemLossPercent: loss };

  // 1. Tentative PVGIS (même logique que calculateProductionFromPvgisV1 dans app.js)
  try {
    const params = buildPvgisParams(pvgisInput);
    const url = `${SCTD_PVGIS_ENDPOINT}?${new URLSearchParams(params).toString()}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    let response;
    try {
      response = await fetch(url, { signal: controller.signal });
    } finally {
      clearTimeout(timeout);
    }

    if (!response.ok) throw new Error(`PVGIS HTTP ${response.status}`);
    const envelope = await response.json();
    const payload = envelope?.response || envelope;
    const fixed = payload?.outputs?.totals?.fixed;
    const annualRaw = Number(fixed?.E_y);

    // Extraction mensuelle (même logique que extractPvgisMonthlyValuesV1)
    const monthlyRaw = payload?.outputs?.monthly;
    const monthlyRows = Array.isArray(monthlyRaw) ? monthlyRaw
      : (monthlyRaw && typeof monthlyRaw === "object")
        ? (Array.isArray(monthlyRaw.fixed) ? monthlyRaw.fixed : Object.values(monthlyRaw))
        : [];
    const monthlyRawKwh = Array.from({ length: 12 }, (_, i) => {
      const entry = monthlyRows.find(e => Number(e?.month) === i + 1);
      return Number(entry?.E_m) || 0;
    });

    const monthlySum = monthlyRawKwh.reduce((s, v) => s + v, 0);
    const normalizedAnnual = (Number.isFinite(annualRaw) && annualRaw > 0) ? annualRaw : monthlySum;
    if (!(normalizedAnnual > 0)) throw new Error("PVGIS annual production manquante");

    // Uplift officiel SCTD +10%
    const annual = normalizedAnnual * SCTD_PVGIS_UPLIFT_FACTOR;
    const monthly = monthlyRawKwh.map(v => v * SCTD_PVGIS_UPLIFT_FACTOR);

    return {
      annualProductionKwh: annual,
      monthlyProductionKwh: monthly,
      specificYieldKwhPerKwp: Number(input.installedPowerKwp) > 0 ? annual / Number(input.installedPowerKwp) : 0,
      losses: { systemLossPercent: loss },
      source: `pvgis-sarah2`,
      isEstimate: false,
      pvgisRequest: params,
      pvgisAdjustments: { upliftFactor: SCTD_PVGIS_UPLIFT_FACTOR },
    };
  } catch (err) {
    // PVGIS indisponible — on remonte l’erreur sans fallback pour garantir une donnée officielle
    throw new Error(`Service de calcul solaire (PVGIS) momentanément indisponible. Vérifiez votre connexion et réessayez. (${err?.message})`);
  }
}

/**
 * Calcule l'autoconsommation et l'économie annuelle (même logique que calculateProjectProfitability).
 *
 * @param {{
 *   annualProductionKwh: number,
 *   annualConsumptionKwh: number,
 *   electricityPriceEuroPerKwh?: number,
 *   battery?: { enabled: boolean, capacityKwh: number }
 * }} input
 */
export function calculateSelfConsumptionAndSavings(input) {
  const {
    annualProductionKwh,
    annualConsumptionKwh,
    electricityPriceEuroPerKwh = SCTD_ELECTRICITY_PRICE_EUR_KWH,
    battery = { enabled: false, capacityKwh: 0 },
  } = input;

  const bonusPercent = getBatterySelfConsumptionBonus(battery);
  const selfConsumptionRatePercent = Math.min(100, SCTD_BASE_SELF_CONSUMPTION_RATE + bonusPercent);

  const directSelfConsumptionKwh = annualProductionKwh * (SCTD_BASE_SELF_CONSUMPTION_RATE / 100);
  const batteryEnergyDeliveredKwh = annualProductionKwh * (bonusPercent / 100);
  const solarEnergyUsedKwh = Math.min(annualConsumptionKwh, directSelfConsumptionKwh + batteryEnergyDeliveredKwh);
  const gridEnergyPurchasedKwh = Math.max(0, annualConsumptionKwh - solarEnergyUsedKwh);

  const annualCostBeforePv = annualConsumptionKwh * electricityPriceEuroPerKwh;
  const annualCostAfterPv = gridEnergyPurchasedKwh * electricityPriceEuroPerKwh;
  const annualSavingEuro = annualCostBeforePv - annualCostAfterPv;

  return {
    selfConsumptionRatePercent,
    directSelfConsumptionKwh,
    batteryEnergyDeliveredKwh,
    solarEnergyUsedKwh,
    gridEnergyPurchasedKwh,
    annualCostBeforePv,
    annualCostAfterPv,
    annualSavingEuro,
  };
}

/**
 * Détermine la puissance proposée (6 ou 9 kWc) selon la consommation.
 */
export function recommendPower(annualConsumptionKwh) {
  return (Number(annualConsumptionKwh) || 0) <= 8500 ? 6 : 9;
}

/**
 * Calcule le nombre de panneaux pour une puissance donnée.
 */
export function panelCountForPower(powerKwc, panelWp = SCTD_DEFAULT_PANEL_WP) {
  return Math.round((powerKwc * 1000) / panelWp);
}

/**
 * Retourne le tarif TTC officiel SCTD.
 * @param {{ powerKwc: 6|9, phasing: 'mono'|'tri', battery: boolean, roofType?: 'tuile'|'ardoise'|'toitPlat'|'sol' }} config
 */
export function getPriceTtc(config) {
  const { powerKwc, phasing, battery, roofType } = config;
  const key = `${powerKwc}kwc-${battery ? "hybrid" : "simple"}-${phasing || "mono"}`;
  const base = SCTD_PRICE_GRID[key];
  if (base === undefined) return null;
  const option = SCTD_PRICE_OPTIONS[roofType] ?? 0;
  return base + option;
}

/**
 * Point d'entrée unique du simulateur : calcul complet.
 * Identique à l'étude SCTD si mêmes paramètres fournis.
 *
 * @param {{
 *   latitude: number,
 *   longitude: number,
 *   azimuthDeg: number,
 *   tiltDeg: number,
 *   annualConsumptionKwh: number,
 *   phasing?: 'mono'|'tri',
 *   battery?: { enabled: boolean, capacityKwh?: number },
 *   roofType?: string,
 *   panelWp?: number,
 *   systemLossPercent?: number,
 *   forcePowerKwc?: 6|9
 * }} input
 */
export async function runSimulation(input) {
  const panelWp = Number(input.panelWp ?? SCTD_DEFAULT_PANEL_WP);
  const powerKwc = Number(input.forcePowerKwc ?? recommendPower(input.annualConsumptionKwh));
  const installedPowerKwp = powerKwc;
  const panelCount = panelCountForPower(powerKwc, panelWp);
  const battery = input.battery ?? { enabled: false, capacityKwh: 0 };
  const phasing = input.phasing ?? "mono";

  const production = await calculateSolarProduction({
    latitude: input.latitude,
    longitude: input.longitude,
    installedPowerKwp,
    tiltDeg: input.tiltDeg,
    azimuthDeg: input.azimuthDeg,
    systemLossPercent: input.systemLossPercent ?? SCTD_SYSTEM_LOSS_PERCENT,
  });

  const savings = calculateSelfConsumptionAndSavings({
    annualProductionKwh: production.annualProductionKwh,
    annualConsumptionKwh: input.annualConsumptionKwh,
    battery,
  });

  const priceTtc = getPriceTtc({ powerKwc, phasing, battery: battery.enabled, roofType: input.roofType });
  const azimuthLabel = azimuthToLabel(input.azimuthDeg);

  return {
    // Données PV
    powerKwc,
    panelCount,
    panelWp,
    panelBrand: SCTD_DEFAULT_PANEL_BRAND,
    panelModel: SCTD_DEFAULT_PANEL_MODEL,
    azimuthDeg: input.azimuthDeg,
    azimuthLabel,
    tiltDeg: input.tiltDeg,
    // Production (moteur SCTD)
    annualProductionKwh: Math.round(production.annualProductionKwh),
    monthlyProductionKwh: production.monthlyProductionKwh,
    specificYieldKwhPerKwp: Math.round(production.specificYieldKwhPerKwp),
    productionSource: production.source,
    isEstimate: production.isEstimate,
    systemLossPercent: production.losses.systemLossPercent,
    // Autoconsommation et économies
    selfConsumptionRatePercent: savings.selfConsumptionRatePercent,
    solarEnergyUsedKwh: Math.round(savings.solarEnergyUsedKwh),
    annualSavingEuro: Math.round(savings.annualSavingEuro),
    // Financier
    phasing,
    battery,
    roofType: input.roofType,
    priceTtc,
    // Traçabilité
    engineVersion: "SCTD-V40",
  };
}
