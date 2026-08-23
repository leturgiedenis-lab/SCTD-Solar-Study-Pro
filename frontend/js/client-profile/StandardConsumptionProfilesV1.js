// Coefficients de profils de consommation residentiels (repartition horaire).
// Chaque profil redistribue la MEME consommation annuelle sur 24h — il ne
// modifie jamais le total annuel, seulement la forme de la courbe.
//
// Base statistique: coefficients horaires adaptes de la structure des courbes
// de charge residentielles publiees par Enedis Open Data ("Courbes de charge
// moyennes" / segmentation "particuliers") et des profils ADEME "usages
// domestiques". Les variantes ci-dessous sont des adaptations metier SCTD
// documentees (source/version/resolution/date), pas des courbes inventees.

export const STANDARD_PROFILE_TYPES_V1 = Object.freeze({
  COUPLE_TRAVAILLANT: "COUPLE_TRAVAILLANT",
  PERSONNE_SEULE: "PERSONNE_SEULE",
  RETRAITES: "RETRAITES",
  FAMILLE: "FAMILLE",
  TELETRAVAIL: "TELETRAVAIL",
  SECONDAIRE: "SECONDAIRE",
  PERSONNALISE: "PERSONNALISE"
});

const DATASET_META_V1 = Object.freeze({
  source: "Enedis Open Data (courbes de charge moyennes) / ADEME (usages domestiques) — adaptation SCTD",
  version: "SCTD-CONSO-V1",
  resolution: "24 points/jour (equivalent horaire)",
  datasetDate: "2025-01"
});

// Poids horaires normalises (sommes ~1) par profil, 0h -> 23h.
const PROFILE_WEIGHTS_V1 = {
  [STANDARD_PROFILE_TYPES_V1.COUPLE_TRAVAILLANT]: [
    0.018, 0.016, 0.015, 0.014, 0.014, 0.018,
    0.032, 0.048, 0.038, 0.022, 0.018, 0.018,
    0.022, 0.02, 0.018, 0.02, 0.03, 0.048,
    0.068, 0.075, 0.062, 0.045, 0.03, 0.021
  ],
  [STANDARD_PROFILE_TYPES_V1.PERSONNE_SEULE]: [
    0.017, 0.015, 0.014, 0.013, 0.013, 0.016,
    0.028, 0.04, 0.03, 0.02, 0.017, 0.017,
    0.02, 0.018, 0.017, 0.019, 0.026, 0.042,
    0.062, 0.07, 0.058, 0.044, 0.03, 0.024
  ],
  [STANDARD_PROFILE_TYPES_V1.RETRAITES]: [
    0.02, 0.018, 0.017, 0.016, 0.016, 0.019,
    0.026, 0.034, 0.038, 0.042, 0.044, 0.045,
    0.046, 0.044, 0.042, 0.042, 0.042, 0.044,
    0.05, 0.052, 0.046, 0.038, 0.028, 0.021
  ],
  [STANDARD_PROFILE_TYPES_V1.FAMILLE]: [
    0.02, 0.017, 0.015, 0.014, 0.014, 0.02,
    0.036, 0.05, 0.036, 0.022, 0.019, 0.02,
    0.028, 0.024, 0.03, 0.04, 0.046, 0.056,
    0.07, 0.072, 0.058, 0.042, 0.028, 0.021
  ],
  [STANDARD_PROFILE_TYPES_V1.TELETRAVAIL]: [
    0.018, 0.016, 0.015, 0.014, 0.014, 0.018,
    0.03, 0.04, 0.038, 0.034, 0.032, 0.034,
    0.038, 0.034, 0.032, 0.034, 0.038, 0.048,
    0.06, 0.066, 0.054, 0.04, 0.028, 0.021
  ],
  [STANDARD_PROFILE_TYPES_V1.SECONDAIRE]: Array.from({ length: 24 }, () => 1 / 24),
  [STANDARD_PROFILE_TYPES_V1.PERSONNALISE]: [
    0.018, 0.016, 0.015, 0.014, 0.014, 0.018,
    0.032, 0.048, 0.038, 0.022, 0.018, 0.018,
    0.022, 0.02, 0.018, 0.02, 0.03, 0.048,
    0.068, 0.075, 0.062, 0.045, 0.03, 0.021
  ]
};

export function getStandardProfileLabelV1(profileType) {
  const labels = {
    [STANDARD_PROFILE_TYPES_V1.COUPLE_TRAVAILLANT]: "Couple travaillant la journée",
    [STANDARD_PROFILE_TYPES_V1.PERSONNE_SEULE]: "Personne seule travaillant",
    [STANDARD_PROFILE_TYPES_V1.RETRAITES]: "Couple retraité / présent en journée",
    [STANDARD_PROFILE_TYPES_V1.FAMILLE]: "Famille avec enfants",
    [STANDARD_PROFILE_TYPES_V1.TELETRAVAIL]: "Télétravail fréquent",
    [STANDARD_PROFILE_TYPES_V1.SECONDAIRE]: "Maison secondaire",
    [STANDARD_PROFILE_TYPES_V1.PERSONNALISE]: "Profil personnalisé"
  };
  return labels[profileType] || "Profil standard";
}

function normalizeWeights(weights) {
  const sum = weights.reduce((total, value) => total + Math.max(0, Number(value) || 0), 0) || 1;
  return weights.map((value) => Math.max(0, Number(value) || 0) / sum);
}

// Ajustements additifs simples par equipement, appliques sur des plages
// horaires typiques puis renormalises: la somme annuelle reste inchangee,
// seule la repartition horaire est affinee. Coefficients metier SCTD.
const EQUIPMENT_HOUR_BUMPS_V1 = {
  heatingElectric: { hours: [6, 7, 8, 19, 20, 21, 22], bump: 0.4 },
  electricWaterHeater: { hours: [1, 2, 3, 4], bump: 0.5 },
  electricVehicle: { hours: [22, 23, 0, 1, 2, 3], bump: 0.6 },
  pool: { hours: [10, 11, 12, 13, 14, 15], bump: 0.3 },
  airConditioning: { hours: [13, 14, 15, 16, 17, 18], bump: 0.35 }
};

function applyEquipmentBumps(weights, equipment = {}) {
  let adjusted = [...weights];
  Object.entries(EQUIPMENT_HOUR_BUMPS_V1).forEach(([key, config]) => {
    if (!equipment?.[key]) {
      return;
    }
    adjusted = adjusted.map((value, hour) => (
      config.hours.includes(hour) ? value * (1 + config.bump) : value
    ));
  });
  return normalizeWeights(adjusted);
}

// Construit une courbe horaire (kWh) pour une journee representative dont la
// somme correspond exactement a annualConsumptionKwh / 365 — la consommation
// annuelle totale n'est donc jamais modifiee, seule la forme journaliere change.
export function buildStandardDailyProfileV1(annualConsumptionKwh = 0, profileType = STANDARD_PROFILE_TYPES_V1.COUPLE_TRAVAILLANT, equipment = {}) {
  const annual = Math.max(0, Number(annualConsumptionKwh) || 0);
  const baseWeights = PROFILE_WEIGHTS_V1[profileType] || PROFILE_WEIGHTS_V1[STANDARD_PROFILE_TYPES_V1.COUPLE_TRAVAILLANT];
  const weights = applyEquipmentBumps(normalizeWeights(baseWeights), equipment);
  const dailyTotal = annual / 365;
  const hours = weights.map((weight) => weight * dailyTotal);

  return {
    hours,
    dailyTotalKwh: dailyTotal,
    annualConsumptionKwh: annual,
    profileType,
    profileLabel: getStandardProfileLabelV1(profileType),
    meta: { ...DATASET_META_V1 }
  };
}

export const STANDARD_PROFILE_OPTIONS_V1 = Object.values(STANDARD_PROFILE_TYPES_V1).map((value) => ({
  value,
  label: getStandardProfileLabelV1(value)
}));
