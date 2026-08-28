// Graphiques commerciaux sobres pour le rapport PDF (charte SCTD: teal/orange/gris).
// Style volontairement minimal: 2-3 series max, pas de grille lourde, pas de
// legende encadree, grands chiffres, pas de 3D/ombres. Lisible ecran + PDF + N&B.

const SCTD_CHART_COLORS_V1 = Object.freeze({
  primary: "#0f3f4c", // production / avec-batterie / teneur principale de la charte
  accent: "#f08c3a", // production PV (couleur energie/soleil de la charte)
  muted: "#7c8f94", // consommation / sans-batterie (neutre, distinguable en N&B)
  border: "#cfdde1",
  text: "#1a2a2e",
  textMuted: "#556a70"
});

function formatKwhLabel(value) {
  const number = Math.max(0, Math.round(Number(value) || 0));
  return number.toLocaleString("fr-FR");
}

function formatPercentLabel(value) {
  const number = Math.max(0, Math.round(Number(value) || 0));
  return `${number}`;
}

function sumArray(values = []) {
  return values.reduce((total, value) => total + (Number.isFinite(Number(value)) ? Number(value) : 0), 0);
}

// ─────────────────────────────────────────────────────────────────────────
// 1. Production solaire / consommation mensuelle
// ─────────────────────────────────────────────────────────────────────────

const MONTH_LABELS_V1 = ["Jan", "Fev", "Mar", "Avr", "Mai", "Juin", "Juil", "Aout", "Sep", "Oct", "Nov", "Dec"];

// Repartition saisonniere residentielle standard (poids relatifs, normalises
// automatiquement) utilisee uniquement pour illustrer la courbe mensuelle de
// consommation dans le graphique commercial (aucun impact sur les calculs
// de rentabilite ou de dimensionnement, qui restent bases sur le total annuel).
const MONTHLY_CONSUMPTION_WEIGHTS_V1 = [0.105, 0.095, 0.085, 0.075, 0.07, 0.065, 0.065, 0.065, 0.07, 0.08, 0.095, 0.11];

export function buildMonthlyProductionChartV1(monthlyProductionKwh = []) {
  const values = Array.from({ length: 12 }, (_, index) => Math.max(0, Number(monthlyProductionKwh[index]) || 0));
  const width = 980;
  const height = 300;
  const padLeft = 20;
  const padRight = 20;
  const padTop = 52;
  const padBottom = 40;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;
  const maxValue = Math.max(...values, 1);
  const points = values.map((value, index) => ({
    x: padLeft + (index * (chartW / 11)),
    y: padTop + chartH - ((value / maxValue) * chartH)
  }));
  const path = points.map((point, index) => `${index ? "L" : "M"} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join(" ");
  const labels = points.map((point, index) => `<text x="${point.x.toFixed(2)}" y="${height - 14}" text-anchor="middle" font-size="12" font-weight="700" fill="${SCTD_CHART_COLORS_V1.textMuted}">${MONTH_LABELS_V1[index]}</text>`).join("");
  const total = formatKwhLabel(sumArray(values));
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Production solaire mensuelle"><text x="${padLeft}" y="24" font-size="14" font-weight="700" fill="${SCTD_CHART_COLORS_V1.text}">Production PV — ${total} kWh/an</text><line x1="${padLeft}" y1="${padTop + chartH}" x2="${padLeft + chartW}" y2="${padTop + chartH}" stroke="${SCTD_CHART_COLORS_V1.border}" stroke-width="1.5"/><path d="${path}" fill="none" stroke="${SCTD_CHART_COLORS_V1.accent}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>${labels}</svg>`,
    caption: "Production photovoltaïque mensuelle du projet."
  };
}

export function distributeAnnualConsumptionByMonthV1(annualConsumptionKwh = 0) {
  const annual = Math.max(0, Number(annualConsumptionKwh) || 0);
  const weightSum = sumArray(MONTHLY_CONSUMPTION_WEIGHTS_V1);
  return MONTHLY_CONSUMPTION_WEIGHTS_V1.map((weight) => (annual * weight) / weightSum);
}

export function buildMonthlyProductionConsumptionChartV1(monthlyProductionKwh = [], monthlyConsumptionKwh = []) {
  const production = Array.from({ length: 12 }, (_, index) => Math.max(0, Number(monthlyProductionKwh[index]) || 0));
  const consumption = Array.from({ length: 12 }, (_, index) => Math.max(0, Number(monthlyConsumptionKwh[index]) || 0));
  const maxValue = Math.max(...production, ...consumption, 1);

  const width = 980;
  const height = 300;
  const padLeft = 20;
  const padRight = 20;
  const padTop = 56;
  const padBottom = 40;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const buildPoints = (values) => values.map((value, index) => ({
    x: padLeft + (index * (chartW / 11)),
    y: padTop + chartH - ((value / maxValue) * chartH),
    value
  }));

  const buildLinePath = (points) => points
    .map((point, index) => `${index === 0 ? "M" : "L"} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
    .join(" ");

  const productionPoints = buildPoints(production);
  const consumptionPoints = buildPoints(consumption);
  const productionLine = buildLinePath(productionPoints);
  const productionArea = `${productionLine} L ${(padLeft + chartW).toFixed(2)} ${(padTop + chartH).toFixed(2)} L ${padLeft.toFixed(2)} ${(padTop + chartH).toFixed(2)} Z`;
  const consumptionLine = buildLinePath(consumptionPoints);

  const baseline = padTop + chartH;
  const yTickStep = maxValue <= 1000 ? 250 : Math.ceil(maxValue / 4 / 250) * 250;
  const yTicks = Array.from({ length: Math.floor(maxValue / yTickStep) + 1 }, (_, index) => {
    const value = index * yTickStep;
    const y = padTop + chartH - ((value / maxValue) * chartH);
    return `<line x1="${padLeft}" y1="${y.toFixed(2)}" x2="${(padLeft + chartW).toFixed(2)}" y2="${y.toFixed(2)}" stroke="${SCTD_CHART_COLORS_V1.border}" stroke-width="1"/><text x="${(padLeft - 7).toFixed(2)}" y="${(y + 4).toFixed(2)}" text-anchor="end" font-size="11" fill="${SCTD_CHART_COLORS_V1.textMuted}">${formatKwhLabel(value)}</text>`;
  }).join("");
  const xLabels = productionPoints
    .map((point, index) => `<text x="${point.x.toFixed(2)}" y="${(height - 14).toFixed(2)}" text-anchor="middle" font-size="12" font-weight="700" fill="${SCTD_CHART_COLORS_V1.textMuted}">${MONTH_LABELS_V1[index]}</text>`)
    .join("");

  const totalProduction = sumArray(production);
  const totalConsumption = sumArray(consumption);

  const legend = `
    <g transform="translate(${padLeft}, 22)">
      <circle cx="0" cy="-4" r="5" fill="${SCTD_CHART_COLORS_V1.accent}"/>
      <text x="10" y="0" font-size="13" font-weight="700" fill="${SCTD_CHART_COLORS_V1.text}">Production PV</text>
      <text x="10" y="16" font-size="15" font-weight="800" fill="${SCTD_CHART_COLORS_V1.accent}">${formatKwhLabel(totalProduction)} kWh/an</text>
    </g>
    <g transform="translate(${padLeft + 260}, 22)">
      <circle cx="0" cy="-4" r="5" fill="${SCTD_CHART_COLORS_V1.muted}"/>
      <text x="10" y="0" font-size="13" font-weight="700" fill="${SCTD_CHART_COLORS_V1.text}">Consommation</text>
      <text x="10" y="16" font-size="15" font-weight="800" fill="${SCTD_CHART_COLORS_V1.muted}">${formatKwhLabel(totalConsumption)} kWh/an</text>
    </g>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Production solaire et consommation mensuelles">
<defs><linearGradient id="monthlyAreaGradientV1" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${SCTD_CHART_COLORS_V1.accent}" stop-opacity="0.28"/><stop offset="100%" stop-color="${SCTD_CHART_COLORS_V1.accent}" stop-opacity="0.02"/></linearGradient></defs>
${legend}
<text x="6" y="${padTop - 10}" font-size="11" font-weight="700" fill="${SCTD_CHART_COLORS_V1.textMuted}">kWh</text>
${yTicks}
<line x1="${padLeft}" y1="${baseline.toFixed(2)}" x2="${(padLeft + chartW).toFixed(2)}" y2="${baseline.toFixed(2)}" stroke="${SCTD_CHART_COLORS_V1.border}" stroke-width="1.5"/>
<path d="${productionArea}" fill="url(#monthlyAreaGradientV1)"/>
<path d="${productionLine}" fill="none" stroke="${SCTD_CHART_COLORS_V1.accent}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
<path d="${consumptionLine}" fill="none" stroke="${SCTD_CHART_COLORS_V1.muted}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="1 0"/>
${xLabels}
</svg>`;

  const ratio = totalProduction > 0 ? Math.round((totalConsumption / totalProduction) * 100) : 0;
  const caption = totalProduction > 0 && totalConsumption > 0
    ? (totalProduction >= totalConsumption
      ? "La production solaire couvre l'essentiel des besoins electriques annuels du foyer."
      : `La production solaire couvre une partie des besoins annuels (${ratio > 100 ? 100 : ratio} % environ selon les mois).`)
    : "Courbes de production et de consommation mensuelles du projet.";

  return { svg, caption };
}

// ─────────────────────────────────────────────────────────────────────────
// 2. Comparatif sans batterie / avec batterie
// ─────────────────────────────────────────────────────────────────────────

function buildComparisonPanel({ x, width, title, unit, withoutValue, withValue, maxValue, formatValue }) {
  const barAreaHeight = 116;
  const barWidth = 46;
  const gap = 18;
  const groupWidth = (barWidth * 2) + gap;
  const groupX = x + (width - groupWidth) / 2;
  const safeMax = Math.max(maxValue, withoutValue, withValue, 1);
  const withoutHeight = Math.max(2, (withoutValue / safeMax) * barAreaHeight);
  const withHeight = Math.max(2, (withValue / safeMax) * barAreaHeight);
  // Reserve d'espace sous le titre pour que l'etiquette de valeur ne le chevauche jamais.
  const baseline = 44 + barAreaHeight;

  return `
    <g transform="translate(${groupX.toFixed(2)}, 0)">
      <text x="${groupWidth / 2}" y="14" text-anchor="middle" font-size="13.5" font-weight="800" fill="${SCTD_CHART_COLORS_V1.text}">${title}</text>
      <rect x="0" y="${(baseline - withoutHeight).toFixed(2)}" width="${barWidth}" height="${withoutHeight.toFixed(2)}" rx="4" fill="${SCTD_CHART_COLORS_V1.muted}" opacity="0.55"/>
      <text x="${barWidth / 2}" y="${(baseline - withoutHeight - 8).toFixed(2)}" text-anchor="middle" font-size="14" font-weight="800" fill="${SCTD_CHART_COLORS_V1.textMuted}">${formatValue(withoutValue)}${unit}</text>
      <rect x="${(barWidth + gap).toFixed(2)}" y="${(baseline - withHeight).toFixed(2)}" width="${barWidth}" height="${withHeight.toFixed(2)}" rx="4" fill="${SCTD_CHART_COLORS_V1.primary}"/>
      <text x="${(barWidth + gap + (barWidth / 2)).toFixed(2)}" y="${(baseline - withHeight - 8).toFixed(2)}" text-anchor="middle" font-size="14" font-weight="800" fill="${SCTD_CHART_COLORS_V1.primary}">${formatValue(withValue)}${unit}</text>
      <line x1="0" y1="${baseline.toFixed(2)}" x2="${groupWidth}" y2="${baseline.toFixed(2)}" stroke="${SCTD_CHART_COLORS_V1.border}" stroke-width="1.5"/>
    </g>`;
}

export function buildBatteryComparisonChartV1({ withoutBattery = {}, withBattery = {} } = {}) {
  const width = 980;
  const height = 260;
  const panelWidth = width / 4;

  const panels = [
    {
      title: "Autoconsommation", unit: " %", maxValue: 100, formatValue: formatPercentLabel,
      withoutValue: Number(withoutBattery.selfConsumptionPercent) || 0,
      withValue: Number(withBattery.selfConsumptionPercent) || 0
    },
    {
      title: "Autonomie", unit: " %", maxValue: 100, formatValue: formatPercentLabel,
      withoutValue: Number(withoutBattery.autonomyPercent) || 0,
      withValue: Number(withBattery.autonomyPercent) || 0
    },
    {
      title: "Achat reseau", unit: " kWh", maxValue: 1, formatValue: formatKwhLabel,
      withoutValue: Number(withoutBattery.gridPurchaseKwh) || 0,
      withValue: Number(withBattery.gridPurchaseKwh) || 0
    },
    {
      title: "Energie bridee", unit: " kWh", maxValue: 1, formatValue: formatKwhLabel,
      withoutValue: Number(withoutBattery.curtailedKwh) || 0,
      withValue: Number(withBattery.curtailedKwh) || 0
    }
  ];

  const panelsSvg = panels
    .map((panel, index) => buildComparisonPanel({
      x: index * panelWidth,
      width: panelWidth,
      title: panel.title,
      unit: panel.unit,
      withoutValue: panel.withoutValue,
      withValue: panel.withValue,
      maxValue: panel.maxValue,
      formatValue: panel.formatValue
    }))
    .join("");

  const legend = `
    <g transform="translate(${width - 330}, 244)">
      <rect x="0" y="-9" width="12" height="12" rx="3" fill="${SCTD_CHART_COLORS_V1.muted}" opacity="0.55"/>
      <text x="18" y="0" font-size="12.5" font-weight="700" fill="${SCTD_CHART_COLORS_V1.textMuted}">Sans batterie</text>
      <rect x="150" y="-9" width="12" height="12" rx="3" fill="${SCTD_CHART_COLORS_V1.primary}"/>
      <text x="168" y="0" font-size="12.5" font-weight="700" fill="${SCTD_CHART_COLORS_V1.primary}">Avec batterie</text>
    </g>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Comparatif sans batterie et avec batterie">
${panelsSvg}
${legend}
</svg>`;

  const gridDeltaPercent = Number(withoutBattery.gridPurchaseKwh) > 0
    ? Math.round((1 - (Number(withBattery.gridPurchaseKwh) / Number(withoutBattery.gridPurchaseKwh))) * 100)
    : 0;
  const caption = gridDeltaPercent > 0
    ? `La batterie permet de reduire fortement l'energie solaire bridee et les achats d'electricite au reseau (environ ${gridDeltaPercent} % d'achat reseau en moins).`
    : "La batterie ameliore l'autoconsommation et l'autonomie du foyer face au reseau.";

  return { svg, caption };
}

// ─────────────────────────────────────────────────────────────────────────
// 3. Journee type 24h (production, consommation, SOC batterie)
// ─────────────────────────────────────────────────────────────────────────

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

// Profil residentiel type (pointe matin + pointe soir), poids relatifs normalises.
const HOURLY_CONSUMPTION_WEIGHTS_V1 = [
  0.02, 0.018, 0.016, 0.015, 0.015, 0.02,
  0.035, 0.05, 0.045, 0.035, 0.03, 0.03,
  0.035, 0.032, 0.03, 0.032, 0.038, 0.05,
  0.065, 0.07, 0.06, 0.045, 0.032, 0.024
];

export function buildTypicalDayProfileV1({ dailyProductionKwh = 0, dailyConsumptionKwh = 0, batteryCapacityKwh = 0, minimumSocPercent = 15 } = {}) {
  const pvShape = buildPvHourlyShapeV1();
  const pvShapeSum = sumArray(pvShape) || 1;
  const production = pvShape.map((weight) => (weight / pvShapeSum) * Math.max(0, dailyProductionKwh));

  const consumptionWeightSum = sumArray(HOURLY_CONSUMPTION_WEIGHTS_V1) || 1;
  const consumption = HOURLY_CONSUMPTION_WEIGHTS_V1.map((weight) => (weight / consumptionWeightSum) * Math.max(0, dailyConsumptionKwh));

  const capacity = Math.max(0, Number(batteryCapacityKwh) || 0);
  const floorPercent = Math.max(0, Math.min(100, Number(minimumSocPercent) || 15));
  let soc = capacity > 0 ? floorPercent : null;
  const socSeries = capacity > 0 ? [soc] : [];

  if (capacity > 0) {
    for (let hour = 0; hour < 24; hour += 1) {
      const surplus = production[hour] - consumption[hour];
      const socKwh = (soc / 100) * capacity;
      let nextSocKwh = socKwh;
      if (surplus > 0) {
        // Zero export: le surplus non stockable est bride, jamais injecte au reseau.
        nextSocKwh = Math.min(capacity, socKwh + surplus);
      } else if (surplus < 0) {
        const floorKwh = (floorPercent / 100) * capacity;
        nextSocKwh = Math.max(floorKwh, socKwh + surplus);
      }
      soc = capacity > 0 ? (nextSocKwh / capacity) * 100 : floorPercent;
      socSeries.push(soc);
    }
  }

  return { production, consumption, soc: socSeries, hasBattery: capacity > 0 };
}

export function buildTypicalDayChartV1(profileInput = {}) {
  const { production, consumption, soc, hasBattery } = buildTypicalDayProfileV1(profileInput);
  const chargeKw = Array.isArray(profileInput.chargeKw) ? profileInput.chargeKw.slice(0, 24) : [];
  const dischargeKw = Array.isArray(profileInput.dischargeKw) ? profileInput.dischargeKw.slice(0, 24) : [];
  const width = 980;
  const height = 300;
  const padLeft = 20;
  const padRight = 20;
  const padTop = 56;
  const padBottom = 40;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;
  const maxPower = Math.max(...production, ...consumption, 0.5);

  const xFor = (hour) => padLeft + (hour * (chartW / 23));
  const powerTickStep = maxPower <= 2 ? 0.5 : maxPower <= 5 ? 1 : Math.ceil(maxPower / 5);
  const powerMax = Math.max(powerTickStep, Math.ceil(maxPower / powerTickStep) * powerTickStep);
  const yForPower = (value) => padTop + chartH - ((value / powerMax) * chartH);
  const yForPercent = (value) => padTop + chartH - ((value / 100) * chartH);

  const buildLine = (values, yFn) => values
    .map((value, index) => `${index === 0 ? "M" : "L"} ${xFor(index).toFixed(2)} ${yFn(value).toFixed(2)}`)
    .join(" ");

  const productionLine = buildLine(production, yForPower);
  const productionArea = `${productionLine} L ${(padLeft + chartW).toFixed(2)} ${(padTop + chartH).toFixed(2)} L ${padLeft.toFixed(2)} ${(padTop + chartH).toFixed(2)} Z`;
  const consumptionLine = buildLine(consumption, yForPower);
  const chargeLine = chargeKw.length === 24 ? buildLine(chargeKw, yForPower) : "";
  const dischargeLine = dischargeKw.length === 24 ? buildLine(dischargeKw, yForPower) : "";
  const socLine = hasBattery
    ? soc.slice(0, 24).map((value, index) => `${index === 0 ? "M" : "L"} ${xFor(index).toFixed(2)} ${yForPercent(value).toFixed(2)}`).join(" ")
    : "";

  const baseline = padTop + chartH;
  const xLabels = [0, 3, 6, 9, 12, 15, 18, 21, 24]
    .map((hour) => `<text x="${xFor(Math.min(hour, 23)).toFixed(2)}" y="${(height - 14).toFixed(2)}" text-anchor="middle" font-size="12" font-weight="700" fill="${SCTD_CHART_COLORS_V1.textMuted}">${String(hour).padStart(2, "0")}:00</text>`)
    .join("");
  const powerTicks = Array.from({ length: Math.floor(powerMax / powerTickStep) + 1 }, (_, index) => {
    const value = index * powerTickStep;
    const y = yForPower(value);
    return `<line x1="${padLeft}" y1="${y.toFixed(2)}" x2="${(padLeft + chartW).toFixed(2)}" y2="${y.toFixed(2)}" stroke="${SCTD_CHART_COLORS_V1.border}" stroke-width="1"/><text x="${(padLeft - 7).toFixed(2)}" y="${(y + 4).toFixed(2)}" text-anchor="end" font-size="11" fill="${SCTD_CHART_COLORS_V1.textMuted}">${value.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}</text>`;
  }).join("");

  const peakProduction = Math.max(...production);

  const legendItems = [
    { label: "Production PV", color: SCTD_CHART_COLORS_V1.accent, value: `${peakProduction.toFixed(1)} kW pointe` }
  ];
  legendItems.push({ label: "Consommation", color: SCTD_CHART_COLORS_V1.muted, value: `${Math.max(...consumption).toFixed(1)} kW pointe` });
  if (chargeLine && dischargeLine) {
    legendItems.push({ label: "Charge batterie", color: "#d95f02", value: `${Math.max(...chargeKw).toFixed(1)} kW max` });
    legendItems.push({ label: "Décharge batterie", color: "#287c8a", value: `${Math.max(...dischargeKw).toFixed(1)} kW max` });
  }
  if (hasBattery) {
    legendItems.push({ label: "SOC batterie", color: SCTD_CHART_COLORS_V1.primary, value: `${Math.round(soc[soc.length - 1] || 0)} % en fin de journee` });
  }

  const legend = legendItems
    .map((item, index) => `
      <g transform="translate(${padLeft + (index * 280)}, 22)">
        <circle cx="0" cy="-4" r="5" fill="${item.color}"/>
        <text x="10" y="0" font-size="13" font-weight="700" fill="${SCTD_CHART_COLORS_V1.text}">${item.label}</text>
        <text x="10" y="16" font-size="14" font-weight="800" fill="${item.color}">${item.value}</text>
      </g>`)
    .join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Journee type: production, consommation et batterie">
<defs><linearGradient id="typicalDayAreaGradientV1" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${SCTD_CHART_COLORS_V1.accent}" stop-opacity="0.28"/><stop offset="100%" stop-color="${SCTD_CHART_COLORS_V1.accent}" stop-opacity="0.02"/></linearGradient></defs>
${legend}
<text x="6" y="${padTop - 10}" font-size="11" font-weight="700" fill="${SCTD_CHART_COLORS_V1.textMuted}">kW</text>
${powerTicks}
<line x1="${padLeft}" y1="${baseline.toFixed(2)}" x2="${(padLeft + chartW).toFixed(2)}" y2="${baseline.toFixed(2)}" stroke="${SCTD_CHART_COLORS_V1.border}" stroke-width="1.5"/>
<path d="${productionArea}" fill="url(#typicalDayAreaGradientV1)"/>
<path d="${productionLine}" fill="none" stroke="${SCTD_CHART_COLORS_V1.accent}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
<path d="${consumptionLine}" fill="none" stroke="${SCTD_CHART_COLORS_V1.muted}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
${chargeLine ? `<path d="${chargeLine}" fill="none" stroke="#d95f02" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>` : ""}
${dischargeLine ? `<path d="${dischargeLine}" fill="none" stroke="#287c8a" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="6 4"/>` : ""}
${hasBattery ? `<path d="${socLine}" fill="none" stroke="${SCTD_CHART_COLORS_V1.primary}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="7 5"/>` : ""}
${xLabels}
</svg>`;

  const caption = hasBattery
    ? "La batterie stocke le surplus solaire de la journee pour couvrir la consommation du soir."
    : "Profil type d'une journee: la production solaire couvre la consommation en milieu de journee.";

  return { svg, caption };
}
