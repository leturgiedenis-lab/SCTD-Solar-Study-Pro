// Page "PROFIL CLIENT" — source de consommation (Enedis/standard), profil de
// foyer, batterie, et 3 courbes zero-export. Module autonome: ne touche ni
// Roof V41, ni Panels V41, ni calepinage, ni devis, ni PDF.

import { STANDARD_PROFILE_OPTIONS_V1, STANDARD_PROFILE_TYPES_V1 } from "./StandardConsumptionProfilesV1.js";
import { fetchEnedisConsumptionV1, isEnedisConnectorConfiguredV1, ENEDIS_DATA_STATUS_V1 } from "./EnedisConsumptionProviderV1.js";
import { runConsumptionProfileEngineV1, CONSUMPTION_SOURCE_V1 } from "./ConsumptionProfileEngineV1.js";

const CHART_COLORS_V1 = Object.freeze({
  primary: "#0f3f4c",
  accent: "#f08c3a",
  muted: "#7c8f94",
  border: "#cfdde1",
  text: "#1a2a2e",
  textMuted: "#556a70"
});

function formatKwh(value) {
  return Math.round(Math.max(0, Number(value) || 0)).toLocaleString("fr-FR");
}

function formatPercent(value) {
  return Math.round(Math.max(0, Number(value) || 0));
}

function buildLineChartSvg({ series, height = 260, showSoc = false }) {
  const width = 900;
  const padLeft = 20;
  const padRight = 20;
  const padTop = 50;
  const padBottom = 34;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;
  const allValues = series.flatMap((entry) => entry.kind === "power" ? entry.values : []);
  const maxPower = Math.max(...allValues, 0.5);
  const xFor = (hour) => padLeft + (hour * (chartW / 23));
  const yForPower = (value) => padTop + chartH - ((value / maxPower) * chartH);
  const yForPercent = (value) => padTop + chartH - ((value / 100) * chartH);

  const buildPath = (values, yFn) => values
    .map((value, index) => `${index === 0 ? "M" : "L"} ${xFor(index).toFixed(2)} ${yFn(value).toFixed(2)}`)
    .join(" ");

  const baseline = padTop + chartH;
  const xLabels = [0, 4, 8, 12, 16, 20, 24]
    .map((hour) => `<text x="${xFor(Math.min(hour, 23)).toFixed(2)}" y="${(height - 10).toFixed(2)}" text-anchor="middle" font-size="11" font-weight="700" fill="${CHART_COLORS_V1.textMuted}">${hour}h</text>`)
    .join("");

  const legend = series
    .map((entry, index) => `
      <g transform="translate(${padLeft + (index * 280)}, 20)">
        <circle cx="0" cy="-4" r="5" fill="${entry.color}"/>
        <text x="10" y="0" font-size="12.5" font-weight="700" fill="${CHART_COLORS_V1.text}">${entry.label}</text>
      </g>`)
    .join("");

  const paths = series.map((entry) => {
    const yFn = entry.kind === "percent" && showSoc ? yForPercent : yForPower;
    const path = buildPath(entry.values, yFn);
    if (entry.filled) {
      const area = `${path} L ${(padLeft + chartW).toFixed(2)} ${baseline.toFixed(2)} L ${padLeft.toFixed(2)} ${baseline.toFixed(2)} Z`;
      return `<path d="${area}" fill="${entry.color}" fill-opacity="0.18"/><path d="${path}" fill="none" stroke="${entry.color}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>`;
    }
    return `<path d="${path}" fill="none" stroke="${entry.color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" ${entry.dashed ? 'stroke-dasharray="7 5"' : ""}/>`;
  }).join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img">
${legend}
<line x1="${padLeft}" y1="${baseline.toFixed(2)}" x2="${(padLeft + chartW).toFixed(2)}" y2="${baseline.toFixed(2)}" stroke="${CHART_COLORS_V1.border}" stroke-width="1.5"/>
${paths}
${xLabels}
</svg>`;
}

const EQUIPMENT_FIELDS_V1 = [
  { key: "heatingElectric", label: "Chauffage électrique" },
  { key: "electricWaterHeater", label: "Ballon d'eau chaude électrique" },
  { key: "electricVehicle", label: "Véhicule électrique" },
  { key: "pool", label: "Piscine" },
  { key: "airConditioning", label: "Climatisation" }
];

export function createClientProfilePageV1(options = {}) {
  const pageRoot = options.pageRoot;
  if (!pageRoot) {
    throw new Error("ClientProfilePageV1: pageRoot missing");
  }
  const getProjectContext = typeof options.getProjectContext === "function" ? options.getProjectContext : () => ({});
  const onProfileChange = typeof options.onProfileChange === "function" ? options.onProfileChange : () => {};

  let debounceTimer = null;
  let state = null;

  function defaultState(context) {
    const persisted = context?.clientProfile && typeof context.clientProfile === "object" ? context.clientProfile : {};
    return {
      consumptionSource: persisted.consumptionSource || CONSUMPTION_SOURCE_V1.STANDARD_PROFILE,
      pdlPrm: persisted.pdlPrm || context?.client?.pdlPrm || "",
      enedisDataStatus: persisted.enedisDataStatus || ENEDIS_DATA_STATUS_V1.NOT_CONFIGURED,
      enedisState: persisted.enedisState || null,
      annualConsumptionKwh: Number.isFinite(Number(persisted.annualConsumptionKwh)) && Number(persisted.annualConsumptionKwh) > 0
        ? Number(persisted.annualConsumptionKwh)
        : Number(context?.client?.annualConsumptionKwh) || 6000,
      standardProfileType: persisted.standardProfileType || STANDARD_PROFILE_TYPES_V1.COUPLE_TRAVAILLANT,
      heatingElectric: persisted.heatingElectric === true,
      electricWaterHeater: persisted.electricWaterHeater === true,
      electricVehicle: persisted.electricVehicle === true,
      pool: persisted.pool === true,
      airConditioning: persisted.airConditioning === true,
      batteryEnabled: persisted.batteryEnabled === true || Boolean(context?.battery?.enabled),
      batteryProductId: persisted.batteryProductId || context?.battery?.productId || null
    };
  }

  function computeAndRender(context) {
    const battery = context?.battery || {};
    const result = runConsumptionProfileEngineV1({
      annualProductionKwh: Number(context?.annualProductionKwh) || 0,
      annualConsumptionKwh: state.annualConsumptionKwh,
      standardProfileType: state.standardProfileType,
      equipment: {
        heatingElectric: state.heatingElectric,
        electricWaterHeater: state.electricWaterHeater,
        electricVehicle: state.electricVehicle,
        pool: state.pool,
        airConditioning: state.airConditioning
      },
      enedisState: state.consumptionSource === CONSUMPTION_SOURCE_V1.ENEDIS_REAL ? state.enedisState : null,
      batteryEnabled: state.batteryEnabled,
      batteryCapacityKwh: state.batteryEnabled ? Number(battery.capacityKwh) || 0 : 0,
      minimumSocPercent: 15
    });
    render(context, result);
    onProfileChange({ ...state }, result);
  }

  function scheduleRecompute(context) {
    window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(() => computeAndRender(context), 180);
  }

  async function handleFetchEnedis(context) {
    state.enedisDataStatus = ENEDIS_DATA_STATUS_V1.FETCHING;
    render(context, null);
    const result = await fetchEnedisConsumptionV1(state.pdlPrm);
    state.enedisDataStatus = result.status;
    state.enedisState = result.ok ? { status: "READY", hourlyKwh: result.curve?.hourlyKwh || [], meta: result.curve } : null;
    if (result.ok) {
      state.consumptionSource = CONSUMPTION_SOURCE_V1.ENEDIS_REAL;
    }
    computeAndRender(context);
  }

  function buildSourceButtons(context) {
    const wrap = document.createElement("div");
    wrap.className = "client-profile-source-toggle";
    const isEnedis = state.consumptionSource === CONSUMPTION_SOURCE_V1.ENEDIS_REAL;

    const enedisBtn = document.createElement("button");
    enedisBtn.type = "button";
    enedisBtn.className = `client-profile-toggle-btn${isEnedis ? " is-active" : ""}`;
    enedisBtn.textContent = "DONNÉES LINKY / ENEDIS";
    enedisBtn.addEventListener("click", () => {
      state.consumptionSource = CONSUMPTION_SOURCE_V1.ENEDIS_REAL;
      scheduleRecompute(context);
    });

    const standardBtn = document.createElement("button");
    standardBtn.type = "button";
    standardBtn.className = `client-profile-toggle-btn${!isEnedis ? " is-active" : ""}`;
    standardBtn.textContent = "PROFIL STANDARD";
    standardBtn.addEventListener("click", () => {
      state.consumptionSource = CONSUMPTION_SOURCE_V1.STANDARD_PROFILE;
      scheduleRecompute(context);
    });

    wrap.appendChild(enedisBtn);
    wrap.appendChild(standardBtn);
    return wrap;
  }

  function buildEnedisPanel(context) {
    const panel = document.createElement("div");
    panel.className = "client-profile-panel";

    const field = document.createElement("div");
    field.className = "client-profile-field";
    field.innerHTML = `<label>PDL / PRM</label>`;
    const input = document.createElement("input");
    input.type = "text";
    input.value = state.pdlPrm || "";
    input.addEventListener("input", () => {
      state.pdlPrm = input.value.trim();
      scheduleRecompute(context);
    });
    field.appendChild(input);
    panel.appendChild(field);

    const fetchBtn = document.createElement("button");
    fetchBtn.type = "button";
    fetchBtn.className = "primary-action";
    fetchBtn.textContent = "RÉCUPÉRER MA CONSOMMATION ENEDIS";
    fetchBtn.disabled = state.enedisDataStatus === ENEDIS_DATA_STATUS_V1.FETCHING;
    fetchBtn.addEventListener("click", () => handleFetchEnedis(context));
    panel.appendChild(fetchBtn);

    const statusBlock = document.createElement("div");
    statusBlock.className = "client-profile-enedis-status";
    if (!isEnedisConnectorConfiguredV1() && state.enedisDataStatus !== ENEDIS_DATA_STATUS_V1.READY) {
      statusBlock.innerHTML = `<p class="crm-empty-state">Connexion Enedis non configurée</p>`;
      const fallbackBtn = document.createElement("button");
      fallbackBtn.type = "button";
      fallbackBtn.className = "secondary-action";
      fallbackBtn.textContent = "Utiliser un profil standard";
      fallbackBtn.addEventListener("click", () => {
        state.consumptionSource = CONSUMPTION_SOURCE_V1.STANDARD_PROFILE;
        scheduleRecompute(context);
      });
      statusBlock.appendChild(fallbackBtn);
    } else if (state.enedisDataStatus === ENEDIS_DATA_STATUS_V1.FETCHING) {
      statusBlock.innerHTML = `<p class="crm-empty-state">Récupération en cours…</p>`;
    } else if (state.enedisDataStatus === ENEDIS_DATA_STATUS_V1.ERROR) {
      statusBlock.innerHTML = `<p class="crm-empty-state">Données Enedis indisponibles</p>`;
    } else if (state.enedisDataStatus === ENEDIS_DATA_STATUS_V1.READY && state.enedisState) {
      const meta = state.enedisState.meta || {};
      statusBlock.innerHTML = `
        <p><strong>Données Linky récupérées ✓</strong></p>
        <p>Période disponible : du ${meta.periodStart || "-"} au ${meta.periodEnd || "-"}</p>
        <p>Consommation totale : ${formatKwh(meta.totalKwh)} kWh</p>
        <p>Nombre de mesures : ${meta.measureCount || "-"}</p>
        <p>Résolution : ${meta.resolutionLabel || "-"}</p>
      `;
    }
    panel.appendChild(statusBlock);
    return panel;
  }

  function buildStandardPanel(context) {
    const panel = document.createElement("div");
    panel.className = "client-profile-panel";

    const annualField = document.createElement("div");
    annualField.className = "client-profile-field";
    annualField.innerHTML = `<label>CONSOMMATION ANNUELLE (kWh/an)</label>`;
    const annualInput = document.createElement("input");
    annualInput.type = "number";
    annualInput.min = "0";
    annualInput.step = "100";
    annualInput.value = String(state.annualConsumptionKwh || 0);
    annualInput.addEventListener("input", () => {
      const value = Number(annualInput.value);
      state.annualConsumptionKwh = Number.isFinite(value) && value >= 0 ? value : state.annualConsumptionKwh;
      scheduleRecompute(context);
    });
    annualField.appendChild(annualInput);
    panel.appendChild(annualField);

    const profileField = document.createElement("div");
    profileField.className = "client-profile-field";
    profileField.innerHTML = `<label>TYPE DE FOYER</label>`;
    const grid = document.createElement("div");
    grid.className = "client-profile-profile-grid";
    STANDARD_PROFILE_OPTIONS_V1.forEach((option) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `client-profile-toggle-btn${state.standardProfileType === option.value ? " is-active" : ""}`;
      btn.textContent = option.label;
      btn.addEventListener("click", () => {
        state.standardProfileType = option.value;
        scheduleRecompute(context);
      });
      grid.appendChild(btn);
    });
    profileField.appendChild(grid);
    panel.appendChild(profileField);

    const equipmentField = document.createElement("div");
    equipmentField.className = "client-profile-field";
    equipmentField.innerHTML = `<label>ÉQUIPEMENTS DU FOYER (facultatif)</label>`;
    const equipmentGrid = document.createElement("div");
    equipmentGrid.className = "client-profile-equipment-grid";
    EQUIPMENT_FIELDS_V1.forEach(({ key, label }) => {
      const wrap = document.createElement("label");
      wrap.className = "client-profile-equipment-item";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = state[key] === true;
      checkbox.addEventListener("change", () => {
        state[key] = checkbox.checked;
        scheduleRecompute(context);
      });
      wrap.appendChild(checkbox);
      wrap.appendChild(document.createTextNode(` ${label}`));
      equipmentGrid.appendChild(wrap);
    });
    equipmentField.appendChild(equipmentGrid);
    panel.appendChild(equipmentField);

    return panel;
  }

  function buildBatteryPanel(context) {
    const panel = document.createElement("div");
    panel.className = "client-profile-panel";
    const battery = context?.battery || {};

    const toggle = document.createElement("div");
    toggle.className = "client-profile-source-toggle";
    const withoutBtn = document.createElement("button");
    withoutBtn.type = "button";
    withoutBtn.className = `client-profile-toggle-btn${!state.batteryEnabled ? " is-active" : ""}`;
    withoutBtn.textContent = "SANS BATTERIE";
    withoutBtn.addEventListener("click", () => {
      state.batteryEnabled = false;
      scheduleRecompute(context);
    });
    const withBtn = document.createElement("button");
    withBtn.type = "button";
    withBtn.className = `client-profile-toggle-btn${state.batteryEnabled ? " is-active" : ""}`;
    withBtn.textContent = "AVEC BATTERIE";
    withBtn.disabled = !battery.capacityKwh;
    withBtn.addEventListener("click", () => {
      if (!battery.capacityKwh) {
        return;
      }
      state.batteryEnabled = true;
      scheduleRecompute(context);
    });
    toggle.appendChild(withoutBtn);
    toggle.appendChild(withBtn);
    panel.appendChild(toggle);

    if (state.batteryEnabled && battery.capacityKwh) {
      const info = document.createElement("div");
      info.className = "client-profile-battery-info";
      info.innerHTML = `
        <p><strong>${battery.model || "Batterie sélectionnée"}</strong></p>
        <p>Capacité nominale : ${battery.capacityKwh ? `${battery.capacityKwh} kWh` : "-"}</p>
        ${battery.capacityUsableKwh ? `<p>Capacité utile : ${battery.capacityUsableKwh} kWh</p>` : ""}
        ${battery.chargePowerKw ? `<p>Puissance charge : ${battery.chargePowerKw} kW</p>` : ""}
        ${battery.dischargePowerKw ? `<p>Puissance décharge : ${battery.dischargePowerKw} kW</p>` : ""}
      `;
      panel.appendChild(info);
    } else if (!battery.capacityKwh) {
      const empty = document.createElement("p");
      empty.className = "crm-empty-state";
      empty.textContent = "Aucune batterie sélectionnée dans le projet.";
      panel.appendChild(empty);
    }

    return panel;
  }

  function buildSynthesis(result) {
    const wrap = document.createElement("div");
    wrap.className = "client-profile-synthesis";
    const scenario = result.activeScenario;
    wrap.innerHTML = `
      <div class="client-profile-kpi"><span>AUTOCONSOMMATION</span><strong>${formatPercent(scenario.selfConsumptionPercent)} %</strong></div>
      <div class="client-profile-kpi"><span>AUTONOMIE</span><strong>${formatPercent(scenario.autonomyPercent)} %</strong></div>
      <div class="client-profile-kpi"><span>ACHAT RÉSEAU</span><strong>${formatKwh(scenario.gridPurchaseKwh)} kWh/an</strong></div>
      <div class="client-profile-kpi"><span>ÉNERGIE SOLAIRE BRIDÉE</span><strong>${formatKwh(scenario.curtailedKwh)} kWh/an</strong></div>
      ${state.batteryEnabled ? `
      <div class="client-profile-kpi"><span>ÉNERGIE RESTITUÉE PAR BATTERIE</span><strong>${formatKwh(scenario.batteryDeliveredKwh)} kWh/an</strong></div>
      <div class="client-profile-kpi"><span>CYCLES ÉQUIVALENTS</span><strong>${result.cyclesPerYear} /an</strong></div>` : ""}
    `;

    const comparisonTable = document.createElement("table");
    comparisonTable.className = "client-profile-comparison-table";
    const { withoutBattery, withBattery } = result.comparison;
    comparisonTable.innerHTML = `
      <thead><tr><th></th><th>SANS</th><th>AVEC</th></tr></thead>
      <tbody>
        <tr><td>Autoconso</td><td>${formatPercent(withoutBattery.selfConsumptionPercent)} %</td><td>${formatPercent(withBattery.selfConsumptionPercent)} %</td></tr>
        <tr><td>Autonomie</td><td>${formatPercent(withoutBattery.autonomyPercent)} %</td><td>${formatPercent(withBattery.autonomyPercent)} %</td></tr>
        <tr><td>Réseau</td><td>${formatKwh(withoutBattery.gridPurchaseKwh)} kWh</td><td>${formatKwh(withBattery.gridPurchaseKwh)} kWh</td></tr>
        <tr><td>Bridage</td><td>${formatKwh(withoutBattery.curtailedKwh)} kWh</td><td>${formatKwh(withBattery.curtailedKwh)} kWh</td></tr>
      </tbody>
    `;
    wrap.appendChild(comparisonTable);
    return wrap;
  }

  function render(context, result) {
    pageRoot.innerHTML = "";
    const shell = document.createElement("section");
    shell.className = "client-profile-workspace";

    const header = document.createElement("header");
    header.innerHTML = `<h2>PROFIL CLIENT</h2><p>Choisissez la source de consommation et la configuration batterie pour affiner l'analyse énergétique.</p>`;
    shell.appendChild(header);

    const sourceBlock = document.createElement("section");
    sourceBlock.className = "client-profile-block";
    sourceBlock.innerHTML = `<h3>SOURCE DE CONSOMMATION</h3>`;
    sourceBlock.appendChild(buildSourceButtons(context));
    sourceBlock.appendChild(
      state.consumptionSource === CONSUMPTION_SOURCE_V1.ENEDIS_REAL
        ? buildEnedisPanel(context)
        : buildStandardPanel(context)
    );
    shell.appendChild(sourceBlock);

    const batteryBlock = document.createElement("section");
    batteryBlock.className = "client-profile-block";
    batteryBlock.innerHTML = `<h3>STOCKAGE</h3>`;
    batteryBlock.appendChild(buildBatteryPanel(context));
    shell.appendChild(batteryBlock);

    if (result) {
      const sourceLabelBlock = document.createElement("p");
      sourceLabelBlock.className = "client-profile-source-label";
      sourceLabelBlock.innerHTML = `Source consommation : <strong>${result.sourceLabel}</strong>`;
      shell.appendChild(sourceLabelBlock);

      const chart1 = document.createElement("section");
      chart1.className = "production-chart client-profile-chart";
      chart1.innerHTML = `<h3>PROFIL DE CONSOMMATION — JOURNÉE TYPE</h3>${buildLineChartSvg({
        series: [{ label: "Consommation", color: CHART_COLORS_V1.muted, values: result.consumptionCurveHours, kind: "power", filled: true }]
      })}`;
      shell.appendChild(chart1);

      const chart2 = document.createElement("section");
      chart2.className = "production-chart client-profile-chart";
      chart2.innerHTML = `<h3>PRODUCTION SOLAIRE / CONSOMMATION</h3>${buildLineChartSvg({
        series: [
          { label: "Production PV", color: CHART_COLORS_V1.accent, values: result.productionCurveHours, kind: "power", filled: true },
          { label: "Consommation", color: CHART_COLORS_V1.muted, values: result.consumptionCurveHours, kind: "power" }
        ]
      })}`;
      shell.appendChild(chart2);

      if (state.batteryEnabled && result.socSeries.length) {
        const chart3 = document.createElement("section");
        chart3.className = "production-chart client-profile-chart";
        chart3.innerHTML = `<h3>FONCTIONNEMENT DE LA BATTERIE</h3>${buildLineChartSvg({
          series: [
            { label: "Production PV", color: CHART_COLORS_V1.accent, values: result.productionCurveHours, kind: "power", filled: true },
            { label: "Consommation", color: CHART_COLORS_V1.muted, values: result.consumptionCurveHours, kind: "power" },
            { label: "SOC batterie", color: CHART_COLORS_V1.primary, values: result.socSeries.slice(0, 24), kind: "percent", dashed: true }
          ],
          showSoc: true
        })}`;
        shell.appendChild(chart3);
      }

      const synthesisBlock = document.createElement("section");
      synthesisBlock.className = "client-profile-block";
      synthesisBlock.innerHTML = `<h3>SYNTHÈSE</h3>`;
      synthesisBlock.appendChild(buildSynthesis(result));
      shell.appendChild(synthesisBlock);
    }

    const nextActions = document.createElement("div");
    nextActions.className = "study-actions";
    const nextButton = document.createElement("button");
    nextButton.type = "button";
    nextButton.className = "primary-action";
    nextButton.dataset.pageTarget = "production-study-page";
    nextButton.textContent = "Valider et passer à l'étape suivante";
    nextActions.appendChild(nextButton);
    shell.appendChild(nextActions);

    pageRoot.appendChild(shell);
  }

  function mount() {
    const context = getProjectContext();
    state = defaultState(context);
    computeAndRender(context);
  }

  function refresh() {
    mount();
  }

  return { mount, refresh };
}
