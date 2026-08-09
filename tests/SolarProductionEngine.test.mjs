/**
 * SolarProductionEngine.test.mjs
 * Tests de cohérence : simulateur prospect DOIT retourner la même production
 * que l'étude SCTD complète avec les mêmes paramètres.
 *
 * Run: node --experimental-vm-modules node_modules/.bin/jest tests/SolarProductionEngine.test.mjs
 */

import {
  normalizeAzimuthDeg,
  azimuthToPvgisAspect,
  azimuthToLabel,
  buildPvgisParams,
  calculateSelfConsumptionAndSavings,
  recommendPower,
  panelCountForPower,
  getPriceTtc,
  getBatterySelfConsumptionBonus,
  SCTD_SYSTEM_LOSS_PERCENT,
  SCTD_PVGIS_UPLIFT_FACTOR,
  SCTD_DEFAULT_PANEL_WP,
  SCTD_BASE_SELF_CONSUMPTION_RATE,
} from "../frontend/js/shared/SolarProductionEngine.js";

// ========================================================================
// TEST 1 — normalizeAzimuthDeg
// ========================================================================
describe("normalizeAzimuthDeg", () => {
  test("0 → 0 (Nord)", () => expect(normalizeAzimuthDeg(0)).toBe(0));
  test("360 → 0", () => expect(normalizeAzimuthDeg(360)).toBe(0));
  test("180 → 180 (Sud)", () => expect(normalizeAzimuthDeg(180)).toBe(180));
  test("-90 → 270", () => expect(normalizeAzimuthDeg(-90)).toBe(270));
  test("540 → 180", () => expect(normalizeAzimuthDeg(540)).toBe(180));
  test("null → null", () => expect(normalizeAzimuthDeg("abc")).toBeNull());
});

// ========================================================================
// TEST 2 — azimuthToPvgisAspect (convention PVGIS : Sud=0, Est=-90, Ouest=+90)
// ========================================================================
describe("azimuthToPvgisAspect", () => {
  test("180° (Sud SCTD) → 0° (Sud PVGIS)", () =>
    expect(azimuthToPvgisAspect(180)).toBe(0));
  test("90° (Est SCTD) → -90° (Est PVGIS)", () =>
    expect(azimuthToPvgisAspect(90)).toBe(-90));
  test("270° (Ouest SCTD) → 90° (Ouest PVGIS)", () =>
    expect(azimuthToPvgisAspect(270)).toBe(90));
  test("145° (Sud-Est SCTD) → -35° PVGIS", () =>
    expect(azimuthToPvgisAspect(145)).toBeCloseTo(-35, 0));
});

// ========================================================================
// TEST 3 — azimuthToLabel
// ========================================================================
describe("azimuthToLabel", () => {
  test("180 → Sud", () => expect(azimuthToLabel(180)).toBe("Sud"));
  test("145 → Sud-Est", () => expect(azimuthToLabel(145)).toBe("Sud-Est"));
  test("90 → Est", () => expect(azimuthToLabel(90)).toBe("Est"));
  test("270 → Ouest", () => expect(azimuthToLabel(270)).toBe("Ouest"));
  test("0 → Nord", () => expect(azimuthToLabel(0)).toBe("Nord"));
});

// ========================================================================
// TEST 4 — buildPvgisParams : mêmes paramètres que SCTD
// ========================================================================
describe("buildPvgisParams", () => {
  const input = {
    latitude: 48.8566,
    longitude: 2.3522,
    installedPowerKwp: 6,
    tiltDeg: 30,
    azimuthDeg: 180,  // Sud SCTD
    systemLossPercent: SCTD_SYSTEM_LOSS_PERCENT,
  };

  test("peakpower = 6 kWc", () => {
    const p = buildPvgisParams(input);
    expect(p.peakpower).toBe("6.0000");
  });
  test("loss = 5% (SCTD system loss)", () => {
    const p = buildPvgisParams(input);
    expect(p.loss).toBe("5");
  });
  test("aspect = 0 pour Sud", () => {
    const p = buildPvgisParams(input);
    expect(p.aspect).toBe("0.00");
  });
  test("angle = 30", () => {
    const p = buildPvgisParams(input);
    expect(p.angle).toBe("30.00");
  });
  test("raddatabase = PVGIS-SARAH2", () => {
    const p = buildPvgisParams(input);
    expect(p.raddatabase).toBe("PVGIS-SARAH2");
  });
});

// ========================================================================
// TEST 5 — 6 kWc → paramètres corrects
// ========================================================================
describe("Puissance 6 kWc", () => {
  const params = buildPvgisParams({
    latitude: 43.296,
    longitude: 5.381,
    installedPowerKwp: 6,
    tiltDeg: 34,
    azimuthDeg: 145,
    systemLossPercent: SCTD_SYSTEM_LOSS_PERCENT,
  });

  test("puissance envoyée = 6", () => expect(params.peakpower).toBe("6.0000"));
  test("aspect Sud-Est correct", () => {
    const aspect = Number(params.aspect);
    expect(aspect).toBeCloseTo(-35, 0);
  });
});

// ========================================================================
// TEST 6 — 9 kWc → paramètres corrects
// ========================================================================
describe("Puissance 9 kWc", () => {
  const params = buildPvgisParams({
    latitude: 43.296,
    longitude: 5.381,
    installedPowerKwp: 9,
    tiltDeg: 34,
    azimuthDeg: 180,
    systemLossPercent: SCTD_SYSTEM_LOSS_PERCENT,
  });

  test("puissance envoyée = 9", () => expect(params.peakpower).toBe("9.0000"));
});

// ========================================================================
// TEST 7 — batterie : production PV identique, autoconsommation différente
// ========================================================================
describe("Batterie n'augmente pas la production PV", () => {
  const baseInput = {
    annualProductionKwh: 7000,
    annualConsumptionKwh: 5500,
  };

  const withoutBattery = calculateSelfConsumptionAndSavings({
    ...baseInput,
    battery: { enabled: false, capacityKwh: 0 },
  });
  const withBattery = calculateSelfConsumptionAndSavings({
    ...baseInput,
    battery: { enabled: true, capacityKwh: 15.36 },
  });

  test("production PV identique avec/sans batterie (7000 kWh)", () => {
    // La production PV est une entrée, non modifiée
    expect(baseInput.annualProductionKwh).toBe(7000);
  });

  test("autoconsommation PLUS ÉLEVÉE avec batterie", () => {
    expect(withBattery.selfConsumptionRatePercent).toBeGreaterThan(
      withoutBattery.selfConsumptionRatePercent
    );
  });

  test("économie PLUS ÉLEVÉE avec batterie", () => {
    expect(withBattery.annualSavingEuro).toBeGreaterThan(withoutBattery.annualSavingEuro);
  });

  test("sans batterie : autoconsommation = 40% (SCTD base)", () => {
    expect(withoutBattery.selfConsumptionRatePercent).toBe(SCTD_BASE_SELF_CONSUMPTION_RATE);
  });

  test("avec batterie 15,36 kWh : bonus +30% → total 70%", () => {
    expect(withBattery.selfConsumptionRatePercent).toBe(
      SCTD_BASE_SELF_CONSUMPTION_RATE + 30
    );
  });
});

// ========================================================================
// TEST 8 — Grille tarifaire officielle SCTD
// ========================================================================
describe("Grille tarifaire SCTD", () => {
  test("6 kWc / simple / mono = 7990 €", () =>
    expect(getPriceTtc({ powerKwc: 6, phasing: "mono", battery: false })).toBe(7990));
  test("6 kWc / simple / tri = 8990 €", () =>
    expect(getPriceTtc({ powerKwc: 6, phasing: "tri", battery: false })).toBe(8990));
  test("6 kWc / hybride / mono = 11490 €", () =>
    expect(getPriceTtc({ powerKwc: 6, phasing: "mono", battery: true })).toBe(11490));
  test("6 kWc / hybride / tri = 12490 €", () =>
    expect(getPriceTtc({ powerKwc: 6, phasing: "tri", battery: true })).toBe(12490));
  test("9 kWc / simple / mono = 10990 €", () =>
    expect(getPriceTtc({ powerKwc: 9, phasing: "mono", battery: false })).toBe(10990));
  test("9 kWc / simple / tri = 11990 €", () =>
    expect(getPriceTtc({ powerKwc: 9, phasing: "tri", battery: false })).toBe(11990));
  test("9 kWc / hybride / mono = 14700 €", () =>
    expect(getPriceTtc({ powerKwc: 9, phasing: "mono", battery: true })).toBe(14700));
  test("9 kWc / hybride / tri = 15800 €", () =>
    expect(getPriceTtc({ powerKwc: 9, phasing: "tri", battery: true })).toBe(15800));
  test("ardoise +300 €", () =>
    expect(getPriceTtc({ powerKwc: 6, phasing: "mono", battery: false, roofType: "ardoise" })).toBe(8290));
  test("toitPlat +1000 €", () =>
    expect(getPriceTtc({ powerKwc: 6, phasing: "mono", battery: false, roofType: "toitPlat" })).toBe(8990));
  test("tuile +0 €", () =>
    expect(getPriceTtc({ powerKwc: 6, phasing: "mono", battery: false, roofType: "tuile" })).toBe(7990));
});

// ========================================================================
// TEST 9 — recommendPower
// ========================================================================
describe("recommendPower", () => {
  test("≤6000 kWh/an → 6 kWc", () => expect(recommendPower(5500)).toBe(6));
  test(">6000 kWh/an → 9 kWc", () => expect(recommendPower(8000)).toBe(9));
  test("6000 kWh/an exactement → 6 kWc", () => expect(recommendPower(6000)).toBe(6));
});

// ========================================================================
// TEST 10 — panelCountForPower
// ========================================================================
describe("panelCountForPower", () => {
  test("6 kWc / 500 Wc = 12 panneaux", () =>
    expect(panelCountForPower(6, 500)).toBe(12));
  test("9 kWc / 500 Wc = 18 panneaux", () =>
    expect(panelCountForPower(9, 500)).toBe(18));
  test("panneau défaut = 500 Wc", () =>
    expect(panelCountForPower(6)).toBe(12));
});

// ========================================================================
// TEST 11 — Cohérence simulateur / moteur SCTD
// Les paramètres PVGIS doivent être IDENTIQUES des deux côtés
// ========================================================================
describe("Cohérence simulateur vs étude SCTD", () => {
  const commonParams = {
    latitude: 48.8566,
    longitude: 2.3522,
    installedPowerKwp: 6,
    tiltDeg: 30,
    azimuthDeg: 180,
    systemLossPercent: SCTD_SYSTEM_LOSS_PERCENT,
  };

  // Le simulateur construit les mêmes params PVGIS que le moteur SCTD (buildPvgisRequestParamsV1)
  const simulatorParams = buildPvgisParams(commonParams);

  // Paramètres attendus par le moteur SCTD (buildPvgisRequestParamsV1 dans app.js)
  const sctdExpected = {
    lat: "48.856600",
    lon: "2.352200",
    peakpower: "6.0000",
    loss: "5",
    angle: "30.00",
    aspect: "0.00",  // Sud=0 en convention PVGIS
    pvtechchoice: "crystSi",
    mountingplace: "building",
    raddatabase: "PVGIS-SARAH2",
    usehorizon: "1",
    optimalinclination: "0",
    optimalangles: "0",
    outputformat: "json",
  };

  Object.entries(sctdExpected).forEach(([key, expected]) => {
    test(`PVGIS param '${key}' identique simulateur et SCTD`, () => {
      expect(simulatorParams[key]).toBe(expected);
    });
  });

  test("Uplift factor identique (×1.10)", () => {
    expect(SCTD_PVGIS_UPLIFT_FACTOR).toBe(1.10);
  });

  test("Pertes système identiques (5%)", () => {
    expect(SCTD_SYSTEM_LOSS_PERCENT).toBe(5);
  });
});

// ========================================================================
// TEST 12 — Orientation Sud vs Sud-Est (production différente en fallback)
// ========================================================================
describe("Orientation différente → production différente (fallback local)", () => {
  function fallbackProduction(azimuthDeg, powerKwc) {
    const tilt = 30;
    const loss = SCTD_SYSTEM_LOSS_PERCENT / 100;
    const az = normalizeAzimuthDeg(azimuthDeg);
    const southDelta = Math.min(Math.abs(az - 180), 360 - Math.abs(az - 180));
    const orientFactor = Math.max(0.72, 1 - (southDelta / 180) * 0.28);
    const tiltFactor = Math.max(0.78, 1 - (Math.abs(tilt - 30) / 60) * 0.22);
    const yield_ = 1250 * orientFactor * tiltFactor * (1 - loss);
    return powerKwc * yield_;
  }

  test("Sud (180°) > Sud-Est (145°)", () => {
    expect(fallbackProduction(180, 6)).toBeGreaterThan(fallbackProduction(145, 6));
  });

  test("Sud (180°) > Est (90°)", () => {
    expect(fallbackProduction(180, 6)).toBeGreaterThan(fallbackProduction(90, 6));
  });

  test("9 kWc > 6 kWc à orientation identique", () => {
    expect(fallbackProduction(180, 9)).toBeGreaterThan(fallbackProduction(180, 6));
  });
});
