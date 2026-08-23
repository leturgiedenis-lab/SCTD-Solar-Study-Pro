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

// "15,36 kWh" -> 15.36. Renvoie null si non parsable (jamais de valeur inventee).
function parseNumericFromCatalogText(value) {
  const text = String(value ?? "").trim();
  if (!text) {
    return null;
  }
  const match = text.replace(",", ".").match(/-?\d+(\.\d+)?/);
  if (!match) {
    return null;
  }
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) ? parsed : null;
}

// Ne renvoie que les informations reellement presentes dans le catalogue (rule 7).
function buildBatteryInfoFromCatalogProduct(product) {
  if (!product) {
    return null;
  }
  const capacityKwh = parseNumericFromCatalogText(product.capacityKwh);
  const nominalVoltage = parseNumericFromCatalogText(product.nominalVoltage);
  const maxChargeCurrent = parseNumericFromCatalogText(product.maxChargeCurrent);
  const maxDischargeCurrent = parseNumericFromCatalogText(product.maxDischargeCurrent);
  const depthOfDischargePercent = parseNumericFromCatalogText(product.depthOfDischarge);
  const powerFromCurrent = (current) => (
    Number.isFinite(current) && Number.isFinite(nominalVoltage) && current > 0 && nominalVoltage > 0
      ? (current * nominalVoltage) / 1000
      : null
  );
  return {
    productId: product.productId,
    designation: product.designation || product.model || "Batterie",
    capacityKwh,
    capacityKwhLabel: product.capacityKwh || null,
    capacityAhLabel: product.capacityAh || null,
    nominalVoltageLabel: product.nominalVoltage || null,
    depthOfDischargeLabel: product.depthOfDischarge || null,
    cyclesLabel: product.cycles || null,
    maxChargeCurrentLabel: product.maxChargeCurrent || null,
    maxDischargeCurrentLabel: product.maxDischargeCurrent || null,
    depthOfDischargePercent,
    maxChargePowerKw: powerFromCurrent(maxChargeCurrent),
    maxDischargePowerKw: powerFromCurrent(maxDischargeCurrent)
  };
}

function resolveBatterySimulationInfo(context, productId) {
  const catalogOptions = Array.isArray(context?.battery?.catalogOptions) ? context.battery.catalogOptions : [];
  const targetId = String(productId || "").trim();
  const product = targetId ? catalogOptions.find((item) => String(item?.productId || "") === targetId) : null;
  if (product) {
    return buildBatteryInfoFromCatalogProduct(product);
  }
  // Repli sur la batterie reellement presente dans le devis si aucune simulation choisie.
  if (context?.battery?.capacityKwh) {
    return {
      productId: context.battery.productId || null,
      designation: context.battery.model || "Batterie du devis",
      capacityKwh: Number(context.battery.capacityKwh) || 0,
      capacityKwhLabel: `${context.battery.capacityKwh} kWh`,
      capacityAhLabel: null,
      nominalVoltageLabel: null,
      depthOfDischargeLabel: null,
      cyclesLabel: null,
      maxChargeCurrentLabel: null,
      maxDischargeCurrentLabel: null,
      depthOfDischargePercent: Number(context.battery.depthOfDischargePercent) || null,
      maxChargePowerKw: Number(context.battery.chargePowerKw) || null,
      maxDischargePowerKw: Number(context.battery.dischargePowerKw) || null
    };
  }
  return null;
}

export function createClientProfilePageV1(options = {}) {
  const pageRoot = options.pageRoot;
  if (!pageRoot) {
    throw new Error("ClientProfilePageV1: pageRoot missing");
  }
  const getProjectContext = typeof options.getProjectContext === "function" ? options.getProjectContext : () => ({});
  const onProfileChange = typeof options.onProfileChange === "function" ? options.onProfileChange : () => {};
  const renderMode = options.renderMode === "results-only" ? "results-only" : "inputs-only";

  let debounceTimer = null;
  let state = null;
  let currentContext = null;
  let shellBuilt = false;

  // Refs vers les conteneurs persistants (jamais recrees pendant la frappe).
  const refs = {
    shell: null,
    sourceTogglePanel: null,
    batteryPanel: null,
    resultsContainer: null
  };

  function defaultState(context) {
    const persisted = context?.clientProfile && typeof context.clientProfile === "object" ? context.clientProfile : {};
    const defaultBatterySimEnabled = persisted.batterySimulationEnabled === true
      || (persisted.batterySimulationEnabled === undefined && Boolean(context?.battery?.enabled));
    const defaultBatterySimProductId = persisted.batterySimulationProductId
      || context?.battery?.productId
      || null;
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
      // Simulation uniquement: n'ajoute jamais automatiquement la batterie au devis (rule 6).
      batterySimulationEnabled: defaultBatterySimEnabled,
      batterySimulationProductId: defaultBatterySimProductId
    };
  }

  function computeResult(context) {
    const batteryInfo = state.batterySimulationEnabled
      ? resolveBatterySimulationInfo(context, state.batterySimulationProductId)
      : null;
    const result = runConsumptionProfileEngineV1({
      annualProductionKwh: Number(context?.annualProductionKwh) || 0,
      monthlyProductionKwh: context?.monthlyProductionKwh || null,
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
      batteryEnabled: Boolean(batteryInfo?.capacityKwh),
      batteryCapacityKwh: batteryInfo?.capacityKwh || 0,
      batteryDepthOfDischargePercent: batteryInfo?.depthOfDischargePercent,
      batteryMaxChargePowerKw: batteryInfo?.maxChargePowerKw,
      batteryMaxDischargePowerKw: batteryInfo?.maxDischargePowerKw,
      batteryProductId: batteryInfo?.productId,
      batteryModel: batteryInfo?.designation
    });
    return {
      ...result,
      batteryModel: batteryInfo?.designation || "",
      batteryCapacityKwhLabel: batteryInfo?.capacityKwhLabel || ""
    };
  }

  // Recalcule et ne remplace QUE le conteneur de resultats (graphiques + synthese).
  // Ne touche jamais aux champs de saisie (rule: le focus ne doit jamais etre perdu).
  function updateResultsOnly() {
    const result = computeResult(currentContext);
    if (refs.resultsContainer) {
      renderResults(refs.resultsContainer, result);
    }
    onProfileChange({ ...state }, result);
  }

  function scheduleResultsUpdate() {
    window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(updateResultsOnly, 300);
  }

  // Reconstruit la coquille (boutons/panneaux) suite a un choix discret
  // (clic), jamais suite a une frappe clavier continue.
  function rebuildShellAndResults() {
    renderShell();
    updateResultsOnly();
  }

  async function handleFetchEnedis() {
    state.enedisDataStatus = ENEDIS_DATA_STATUS_V1.FETCHING;
    rebuildShellAndResults();
    const result = await fetchEnedisConsumptionV1(state.pdlPrm);
    state.enedisDataStatus = result.status;
    state.enedisState = result.ok ? { status: "READY", hourlyKwh: result.curve?.hourlyKwh || [], meta: result.curve } : null;
    if (result.ok) {
      state.consumptionSource = CONSUMPTION_SOURCE_V1.ENEDIS_REAL;
    }
    rebuildShellAndResults();
  }

  function buildSourceButtons() {
    const wrap = document.createElement("div");
    wrap.className = "client-profile-source-toggle";
    const isEnedis = state.consumptionSource === CONSUMPTION_SOURCE_V1.ENEDIS_REAL;

    const enedisBtn = document.createElement("button");
    enedisBtn.type = "button";
    enedisBtn.className = `client-profile-toggle-btn${isEnedis ? " is-active" : ""}`;
    enedisBtn.textContent = "DONNÉES LINKY / ENEDIS";
    enedisBtn.addEventListener("click", () => {
      state.consumptionSource = CONSUMPTION_SOURCE_V1.ENEDIS_REAL;
      rebuildShellAndResults();
    });

    const standardBtn = document.createElement("button");
    standardBtn.type = "button";
    standardBtn.className = `client-profile-toggle-btn${!isEnedis ? " is-active" : ""}`;
    standardBtn.textContent = "PROFIL STANDARD";
    standardBtn.addEventListener("click", () => {
      state.consumptionSource = CONSUMPTION_SOURCE_V1.STANDARD_PROFILE;
      rebuildShellAndResults();
    });

    wrap.appendChild(enedisBtn);
    wrap.appendChild(standardBtn);
    return wrap;
  }

  function buildEnedisPanel() {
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
      scheduleResultsUpdate();
    });
    field.appendChild(input);
    panel.appendChild(field);

    const fetchBtn = document.createElement("button");
    fetchBtn.type = "button";
    fetchBtn.className = "primary-action";
    fetchBtn.textContent = "RÉCUPÉRER MA CONSOMMATION ENEDIS";
    fetchBtn.disabled = state.enedisDataStatus === ENEDIS_DATA_STATUS_V1.FETCHING;
    fetchBtn.addEventListener("click", () => handleFetchEnedis());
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
        rebuildShellAndResults();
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

  function buildStandardPanel() {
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
    // Frappe libre: on ne touche qu'a l'etat + un recalcul debounce des
    // resultats, jamais a la reconstruction du champ lui-meme (bug focus).
    annualInput.addEventListener("input", () => {
      const value = Number(annualInput.value);
      state.annualConsumptionKwh = Number.isFinite(value) && value >= 0 ? value : state.annualConsumptionKwh;
      scheduleResultsUpdate();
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
        rebuildShellAndResults();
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
        rebuildShellAndResults();
      });
      wrap.appendChild(checkbox);
      wrap.appendChild(document.createTextNode(` ${label}`));
      equipmentGrid.appendChild(wrap);
    });
    equipmentField.appendChild(equipmentGrid);
    panel.appendChild(equipmentField);

    return panel;
  }

  function buildBatteryPanel() {
    const panel = document.createElement("div");
    panel.className = "client-profile-panel";
    const catalogOptions = Array.isArray(currentContext?.battery?.catalogOptions) ? currentContext.battery.catalogOptions : [];

    const toggle = document.createElement("div");
    toggle.className = "client-profile-source-toggle";
    const withoutBtn = document.createElement("button");
    withoutBtn.type = "button";
    withoutBtn.className = `client-profile-toggle-btn${!state.batterySimulationEnabled ? " is-active" : ""}`;
    withoutBtn.textContent = "SANS BATTERIE";
    withoutBtn.addEventListener("click", () => {
      state.batterySimulationEnabled = false;
      rebuildShellAndResults();
    });
    const withBtn = document.createElement("button");
    withBtn.type = "button";
    withBtn.className = `client-profile-toggle-btn${state.batterySimulationEnabled ? " is-active" : ""}`;
    withBtn.textContent = "AVEC BATTERIE";
    // Toujours cliquable: la page sert justement a SIMULER une batterie,
    // meme si aucune n'est encore ajoutee au devis (rule 4).
    withBtn.addEventListener("click", () => {
      state.batterySimulationEnabled = true;
      if (!state.batterySimulationProductId) {
        state.batterySimulationProductId = currentContext?.battery?.productId || catalogOptions[0]?.productId || null;
      }
      rebuildShellAndResults();
    });
    toggle.appendChild(withoutBtn);
    toggle.appendChild(withBtn);
    panel.appendChild(toggle);

    if (state.batterySimulationEnabled) {
      const selectField = document.createElement("div");
      selectField.className = "client-profile-field";
      selectField.innerHTML = `<label>BATTERIE À SIMULER</label>`;
      const select = document.createElement("select");
      select.className = "input";
      if (!catalogOptions.length) {
        const emptyOption = document.createElement("option");
        emptyOption.value = "";
        emptyOption.textContent = "Aucune batterie au catalogue";
        select.appendChild(emptyOption);
        select.disabled = true;
      } else {
        catalogOptions.forEach((option) => {
          const optionEl = document.createElement("option");
          optionEl.value = option.productId;
          const capacityLabel = option.capacityKwh ? ` — ${option.capacityKwh}` : "";
          optionEl.textContent = `${option.designation}${capacityLabel}`;
          optionEl.selected = option.productId === state.batterySimulationProductId;
          select.appendChild(optionEl);
        });
      }
      select.addEventListener("change", () => {
        state.batterySimulationProductId = select.value || null;
        rebuildShellAndResults();
      });
      selectField.appendChild(select);
      panel.appendChild(selectField);

      const batteryInfo = resolveBatterySimulationInfo(currentContext, state.batterySimulationProductId);
      if (batteryInfo) {
        const info = document.createElement("div");
        info.className = "client-profile-battery-info";
        const lines = [
          `<p><strong>${batteryInfo.designation}</strong></p>`,
          batteryInfo.capacityKwhLabel ? `<p>Capacité nominale : ${batteryInfo.capacityKwhLabel}</p>` : "",
          batteryInfo.capacityAhLabel ? `<p>Capacité : ${batteryInfo.capacityAhLabel}</p>` : "",
          batteryInfo.nominalVoltageLabel ? `<p>Tension nominale : ${batteryInfo.nominalVoltageLabel}</p>` : "",
          batteryInfo.depthOfDischargeLabel ? `<p>Profondeur de décharge : ${batteryInfo.depthOfDischargeLabel}</p>` : "",
          batteryInfo.cyclesLabel ? `<p>Cycles : ${batteryInfo.cyclesLabel}</p>` : "",
          batteryInfo.maxChargeCurrentLabel ? `<p>Courant charge max : ${batteryInfo.maxChargeCurrentLabel}</p>` : "",
          batteryInfo.maxDischargeCurrentLabel ? `<p>Courant décharge max : ${batteryInfo.maxDischargeCurrentLabel}</p>` : ""
        ].filter(Boolean).join("");
        info.innerHTML = lines;
        panel.appendChild(info);

        const simulationNote = document.createElement("p");
        simulationNote.className = "client-profile-source-label";
        simulationNote.textContent = "Simulation uniquement — cette batterie n'est pas ajoutée au devis.";
        panel.appendChild(simulationNote);
      } else {
        const empty = document.createElement("p");
        empty.className = "crm-empty-state";
        empty.textContent = "Sélectionnez une batterie à simuler.";
        panel.appendChild(empty);
      }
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
      ${state.batterySimulationEnabled ? `
      <div class="client-profile-kpi"><span>BATTERIE SÉLECTIONNÉE</span><strong>${result.batteryModel || "-"}</strong></div>
      <div class="client-profile-kpi"><span>CAPACITÉ</span><strong>${result.batteryCapacityKwhLabel || `${result.batteryCapacityKwh || 0} kWh`}</strong></div>
      <div class="client-profile-kpi"><span>ÉNERGIE CHARGÉE</span><strong>${formatKwh(result.batteryChargedKwh)} kWh/an</strong></div>
      <div class="client-profile-kpi"><span>ÉNERGIE RESTITUÉE PAR BATTERIE</span><strong>${formatKwh(scenario.batteryDeliveredKwh)} kWh/an</strong></div>
      <div class="client-profile-kpi"><span>PERTES BATTERIE</span><strong>${formatKwh(result.batteryLossesKwh)} kWh/an</strong></div>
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

  // Reconstruit uniquement graphiques + synthese, jamais les champs de saisie.
  function renderResults(container, result) {
    container.innerHTML = "";

    const sourceLabelBlock = document.createElement("p");
    sourceLabelBlock.className = "client-profile-source-label";
    sourceLabelBlock.innerHTML = `Source consommation : <strong>${result.sourceLabel}</strong>`;
    container.appendChild(sourceLabelBlock);

    const synthesisBlock = document.createElement("section");
    synthesisBlock.className = "client-profile-block";
    synthesisBlock.innerHTML = `<h3>SYNTHÈSE</h3>`;
    synthesisBlock.appendChild(buildSynthesis(result));
    container.appendChild(synthesisBlock);

    const chart1 = document.createElement("section");
    chart1.className = "production-chart client-profile-chart";
    chart1.innerHTML = `<h3>PROFIL DE CONSOMMATION — JOURNÉE TYPE</h3>${buildLineChartSvg({
      series: [{ label: "Consommation", color: CHART_COLORS_V1.muted, values: result.consumptionCurveHours, kind: "power", filled: true }]
    })}`;
    container.appendChild(chart1);

    const chart2 = document.createElement("section");
    chart2.className = "production-chart client-profile-chart";
    chart2.innerHTML = `<h3>PRODUCTION SOLAIRE / CONSOMMATION</h3>${buildLineChartSvg({
      series: [
        { label: "Production PV", color: CHART_COLORS_V1.accent, values: result.productionCurveHours, kind: "power", filled: true },
        { label: "Consommation", color: CHART_COLORS_V1.muted, values: result.consumptionCurveHours, kind: "power" }
      ]
    })}`;
    container.appendChild(chart2);

    if (state.batterySimulationEnabled && result.socSeries.length) {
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
      container.appendChild(chart3);
    }

  }

  // Construit (ou reconstruit) la coquille: header, panneaux de choix,
  // conteneur de resultats. Appelee uniquement sur des actions discretes
  // (clic bouton/case/select), jamais pendant la frappe clavier.
  function renderShell() {
    pageRoot.innerHTML = "";
    const shell = document.createElement("section");
    shell.className = "client-profile-workspace";
    shell.id = renderMode === "results-only" ? "consumption-analysis-content" : "client-profile-content";
    refs.shell = shell;

    const header = document.createElement("header");
    header.innerHTML = renderMode === "results-only"
      ? `<h2>CONSOMMATION & AUTOCONSOMMATION</h2><p>Résultats énergétiques calculés depuis le profil client configuré à l'étape 03.</p>`
      : `<h2>PROFIL CLIENT</h2><p>Choisissez la source de consommation et la configuration batterie pour affiner l'analyse énergétique.</p>`;
    shell.appendChild(header);

    if (renderMode === "inputs-only") {
      const sourceBlock = document.createElement("section");
      sourceBlock.className = "client-profile-block";
      sourceBlock.innerHTML = `<h3>SOURCE DE CONSOMMATION</h3>`;
      sourceBlock.appendChild(buildSourceButtons());
      sourceBlock.appendChild(
        state.consumptionSource === CONSUMPTION_SOURCE_V1.ENEDIS_REAL
          ? buildEnedisPanel()
          : buildStandardPanel()
      );
      shell.appendChild(sourceBlock);

      const batteryBlock = document.createElement("section");
      batteryBlock.className = "client-profile-block";
      batteryBlock.innerHTML = `<h3>STOCKAGE À SIMULER</h3>`;
      batteryBlock.appendChild(buildBatteryPanel());
      shell.appendChild(batteryBlock);
    }

    if (renderMode === "results-only") {
      const resultsContainer = document.createElement("div");
      resultsContainer.className = "client-profile-results";
      shell.appendChild(resultsContainer);
      refs.resultsContainer = resultsContainer;
    } else {
      refs.resultsContainer = null;
    }

    const nextActions = document.createElement("div");
    nextActions.className = "study-actions";
    const nextButton = document.createElement("button");
    nextButton.type = "button";
    nextButton.className = "primary-action";
    nextButton.dataset.pageTarget = renderMode === "results-only" ? "financial-data-page" : "production-study-page";
    nextButton.textContent = renderMode === "results-only" ? "Passer à la rentabilité" : "Valider et passer à l'étape suivante";
    nextActions.appendChild(nextButton);
    shell.appendChild(nextActions);

    pageRoot.appendChild(shell);
    shellBuilt = true;
  }

  function mount() {
    currentContext = getProjectContext();
    state = defaultState(currentContext);
    shellBuilt = false;
    renderShell();
    if (renderMode === "results-only") {
      updateResultsOnly();
    }
  }

  function refresh() {
    mount();
  }

  return { mount, refresh };
}

