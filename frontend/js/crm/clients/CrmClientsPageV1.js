import { renderCrmClientFiltersV1 } from "./CrmClientFiltersV1.js";
import { renderCrmClientsTableV1, loadColumnConfigV1, saveColumnConfigV1 } from "./CrmClientsTableV1.js";
import { renderCrmClientFolderV1 } from "./CrmClientFolderV1.js";
import { exportClientsCsvV1, exportClientsPdfPlaceholderV1, exportClientsXlsxPlaceholderV1 } from "./CrmClientExportV1.js";

const CRM_VIEW_PREFS_KEY = "crm-clients-v3-prefs";
const CRM_TABLE_LAYOUT_PREFS_KEY = "crm-clients-v3-table-layout";

const PIPELINE_COLUMNS = [
  "Prospect",
  "Étude",
  "Devis envoyé",
  "Devis signé",
  "Commande fournisseur",
  "Matériel reçu",
  "Pose",
  "Facturation",
  "Paiement",
  "Terminé"
];

function clearElement(element) {
  while (element.firstChild) {
    element.removeChild(element.firstChild);
  }
}

function normalizeText(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizePhone(value) {
  return String(value || "").replace(/[^0-9+]/g, "");
}

function safeNumber(value) {
  const numeric = Number(value || 0);
  return Number.isFinite(numeric) ? numeric : 0;
}

function loadJsonStorage(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function saveJsonStorage(key, payload) {
  try {
    window.localStorage.setItem(key, JSON.stringify(payload || {}));
  } catch {
    // ignore quota issues
  }
}

function localStatusForQuickFilter(value) {
  const status = normalizeText(value);
  if (status.includes("prospect")) return "Prospects";
  if (status.includes("etude")) return "Etudes";
  if (status.includes("devis signe") || status.includes("signe")) return "Signes";
  if (status.includes("commande")) return "Commandes";
  if (status.includes("pose")) return "Poses";
  if (status.includes("paiement") || status.includes("solde") || status.includes("encaisser")) return "Paiements";
  if (status.includes("sav")) return "SAV";
  return "Autres";
}

function debounce(callback, waitMs = 180) {
  let timer = null;
  return (...args) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => callback(...args), waitMs);
  };
}

function summarizeStats(rows, totalRows) {
  const source = Array.isArray(rows) ? rows : [];
  const total = Number(totalRows || source.length || 0);
  const signed = source.filter((row) => normalizeText(row.status).includes("signe")).length;
  const orders = source.filter((row) => normalizeText(row.status).includes("commande")).length;
  const installation = source.filter((row) => normalizeText(row.status).includes("pose")).length;
  const openSav = source.filter((row) => normalizeText(row.savState).includes("ouvert") || normalizeText(row.status).includes("sav")).length;
  const remainingToPay = source.reduce((sum, row) => sum + safeNumber(row.remainingToPay), 0);
  return [
    ["Dossiers", total],
    ["Signes", signed],
    ["Commandes", orders],
    ["Poses", installation],
    ["SAV ouverts", openSav],
    ["Reste a payer", `${remainingToPay.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} EUR`]
  ];
}

function aiAnswer(question, rows) {
  const query = normalizeText(question);
  if (!query) {
    return "Posez une question: clients a relancer, devis a signer, paiements manquants, materiels non recus, poses demain.";
  }

  const getTop = (items, labelBuilder) => {
    if (!items.length) {
      return { text: "Aucun dossier correspondant.", rows: [] };
    }
    const topRows = items.slice(0, 8);
    return {
      text: topRows.map((row) => labelBuilder(row)).join(" | "),
      rows: topRows
    };
  };

  if (query.includes("relancer") || query.includes("devis")) {
    const candidates = rows.filter((row) => {
      const status = normalizeText(row.status);
      return status.includes("devis envoye") || status.includes("devis") || status.includes("acompte");
    });
    const top = getTop(candidates, (row) => `${row.fullName || row.clientReference} (${row.clientReference || "-"})`);
    return { text: `Clients a relancer: ${top.text}`, rows: top.rows };
  }

  if (query.includes("paiement") || query.includes("manque")) {
    const candidates = rows.filter((row) => safeNumber(row.remainingToPay) > 0);
    const top = getTop(candidates, (row) => `${row.fullName || row.clientReference}: ${safeNumber(row.remainingToPay).toLocaleString("fr-FR")} EUR`);
    return { text: `Paiements en attente: ${top.text}`, rows: top.rows };
  }

  if (query.includes("materiel") || query.includes("recu")) {
    const candidates = rows.filter((row) => !normalizeText(row.supplierOrderState).includes("livre") && !normalizeText(row.supplierOrderState).includes("recu"));
    const top = getTop(candidates, (row) => `${row.fullName || row.clientReference} (${row.wattuneedOrderReference || "sans ref"})`);
    return { text: `Materiel non recu: ${top.text}`, rows: top.rows };
  }

  if (query.includes("pose") && query.includes("demain")) {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const marker = tomorrow.toISOString().slice(0, 10);
    const candidates = rows.filter((row) => String(row.installationDate || "").startsWith(marker));
    const top = getTop(candidates, (row) => `${row.fullName || row.clientReference} | ${row.installerName || "Equipe a definir"}`);
    return { text: `Poses demain: ${top.text}`, rows: top.rows };
  }

  return {
    text: "Question comprise partiellement. Essayez: clients a relancer, paiements manquants, materiels non recus, poses demain.",
    rows: []
  };
}

function matchSearchV1(row, term) {
  const query = normalizeText(term);
  if (!query) return true;
  const references = (row.wattuneedReferences || []).join(" ");
  const itemRefs = (row.supplierOrders || []).flatMap((order) => (order.items || []).map((item) => `${item.supplierReference || ""} ${item.manufacturer || ""} ${item.productName || ""}`)).join(" ");
  const haystack = normalizeText([
    row.fullName,
    row.firstName,
    row.lastName,
    row.company,
    row.fullAddress,
    row.city,
    row.postalCode,
    row.email,
    row.clientReference,
    references,
    itemRefs
  ].join(" "));
  const phone = normalizePhone(row.phone);
  return haystack.includes(query) || (normalizePhone(query) && phone.includes(normalizePhone(query)));
}

export function createCrmClientsPageV1(options) {
  const debouncedFetch = debounce(() => fetchRows({ reset: true }), 180);
  const persistedPrefs = loadJsonStorage(CRM_VIEW_PREFS_KEY, {});
  const persistedLayout = loadJsonStorage(CRM_TABLE_LAYOUT_PREFS_KEY, {});

  const state = {
    page: 1,
    pageSize: 200,
    loadedCount: 0,
    total: 0,
    rows: [],
    displayedRows: [],
    loading: false,
    loadingMore: false,
    folder: null,
    installerDossier: null,
    installerHistory: [],
    installerMessage: "",
    installerError: false,
    sidePanel: {
      open: false,
      loading: false,
      row: null,
      folder: null,
      activeSection: "coordonnees"
    },
    statusQuickFilter: String(persistedPrefs.statusQuickFilter || options.initialStatusQuickFilter || ""),
    viewMode: String(persistedPrefs.viewMode || options.initialViewMode || "table"),
    search: "",
    searchName: String(persistedPrefs.searchName || ""),
    searchPhone: String(persistedPrefs.searchPhone || ""),
    searchAddress: String(persistedPrefs.searchAddress || ""),
    searchReference: String(persistedPrefs.searchReference || ""),
    searchWattuneedRef: String(persistedPrefs.searchWattuneedRef || ""),
    searchEmail: String(persistedPrefs.searchEmail || ""),
    statusFilter: String(persistedPrefs.statusFilter || ""),
    city: String(persistedPrefs.city || ""),
    department: String(persistedPrefs.department || ""),
    commercial: String(persistedPrefs.commercial || ""),
    poseur: String(persistedPrefs.poseur || ""),
    paymentStateFilter: String(persistedPrefs.paymentStateFilter || ""),
    minPowerKwc: String(persistedPrefs.minPowerKwc || ""),
    maxPowerKwc: String(persistedPrefs.maxPowerKwc || ""),
    installationDateFrom: String(persistedPrefs.installationDateFrom || ""),
    installationDateTo: String(persistedPrefs.installationDateTo || ""),
    battery: "",
    sortBy: String(persistedPrefs.sortBy || "updatedAt"),
    sortDir: String(persistedPrefs.sortDir || "desc"),
    pipelineDragClientId: "",
    columnOrder: Array.isArray(persistedLayout.columnOrder) ? persistedLayout.columnOrder : [],
    columnWidths: persistedLayout.columnWidths && typeof persistedLayout.columnWidths === "object" ? persistedLayout.columnWidths : {},
    aiQuestion: "",
    aiAnswer: "",
    aiRows: [],
    lastSyncAt: "-",
    message: "",
    error: false,
    columnsConfig: loadColumnConfigV1()
  };

  function persistPrefs() {
    saveJsonStorage(CRM_VIEW_PREFS_KEY, {
      statusQuickFilter: state.statusQuickFilter,
      searchName: state.searchName,
      searchPhone: state.searchPhone,
      searchAddress: state.searchAddress,
      searchReference: state.searchReference,
      searchWattuneedRef: state.searchWattuneedRef,
      searchEmail: state.searchEmail,
      statusFilter: state.statusFilter,
      city: state.city,
      department: state.department,
      commercial: state.commercial,
      poseur: state.poseur,
      paymentStateFilter: state.paymentStateFilter,
      minPowerKwc: state.minPowerKwc,
      maxPowerKwc: state.maxPowerKwc,
      installationDateFrom: state.installationDateFrom,
      installationDateTo: state.installationDateTo,
      sortBy: state.sortBy,
      sortDir: state.sortDir,
      viewMode: state.viewMode
    });
  }

  function persistTableLayout() {
    saveJsonStorage(CRM_TABLE_LAYOUT_PREFS_KEY, {
      columnOrder: state.columnOrder,
      columnWidths: state.columnWidths
    });
  }

  function setMessage(message, isError = false) {
    state.message = String(message || "");
    state.error = Boolean(isError);
  }

  function applyLocalPostFilters(inputRows) {
    let output = Array.isArray(inputRows) ? [...inputRows] : [];
    if (state.searchEmail) {
      const token = normalizeText(state.searchEmail);
      output = output.filter((row) => normalizeText(row.email).includes(token));
    }
    if (state.commercial) {
      const token = normalizeText(state.commercial);
      output = output.filter((row) => normalizeText(row.responsible || row.profile?.salesOwner || "").includes(token));
    }
    if (state.poseur) {
      const token = normalizeText(state.poseur);
      output = output.filter((row) => normalizeText(row.installerName || "").includes(token));
    }
    return output;
  }

  function mapQuickFilterToApi(quick) {
    if (quick === "commandes") return "order_waiting";
    if (quick === "poses") return "install_to_plan";
    if (quick === "paiements") return "payment_waiting";
    if (quick === "sav") return "sav_open";
    return "";
  }

  function mapQuickFilterToStatus(quick) {
    if (quick === "prospects") return "Prospect";
    if (quick === "etudes") return "Étude en cours";
    if (quick === "signes") return "Devis signé";
    return "";
  }

  function buildQueryParams() {
    state.loading = true;
    const params = new URLSearchParams();
    params.set("page", String(state.page));
    params.set("page_size", String(state.pageSize));
    params.set("search", state.search || state.searchEmail || "");

    if (state.searchName) params.set("search_name", state.searchName);
    if (state.searchPhone) params.set("search_phone", state.searchPhone);
    if (state.searchAddress) params.set("search_address", state.searchAddress);
    if (state.searchReference) params.set("search_dossier_ref", state.searchReference);
    if (state.searchWattuneedRef) params.set("search_wattuneed_ref", state.searchWattuneedRef);

    const quickStatus = mapQuickFilterToStatus(state.statusQuickFilter);
    const quickFilter = mapQuickFilterToApi(state.statusQuickFilter);

    const statusToApply = state.statusFilter || quickStatus;
    if (statusToApply) params.set("status_filter", statusToApply);
    if (state.city) params.set("city", state.city);
    if (state.department) params.set("department", state.department);
    if (state.battery === "with") params.set("with_battery", "true");
    if (state.battery === "without") params.set("with_battery", "false");
    if (state.minPowerKwc !== "") params.set("min_power_kwc", String(state.minPowerKwc));
    if (state.maxPowerKwc !== "") params.set("max_power_kwc", String(state.maxPowerKwc));
    if (state.poseur) params.set("installer", state.poseur);
    if (state.paymentStateFilter) params.set("payment_state", state.paymentStateFilter);
    if (state.installationDateFrom) params.set("installation_date_from", state.installationDateFrom);
    if (state.installationDateTo) params.set("installation_date_to", state.installationDateTo);
    if (quickFilter) params.set("quick_filter", quickFilter);
    params.set("sort_by", state.sortBy);
    params.set("sort_dir", state.sortDir);
    return params;
  }

  async function fetchRows(fetchOptions = {}) {
    const preserveMessage = fetchOptions.preserveMessage === true;
    const reset = fetchOptions.reset === true;
    const append = fetchOptions.append === true;

    if (append) {
      state.loadingMore = true;
    } else {
      state.loading = true;
    }
    render();
    try {
      if (reset) {
        state.page = 1;
        state.rows = [];
      }

      const params = buildQueryParams();

      const payload = await options.crmApi(`/api/crm/clients/v1?${params.toString()}`);
      const rawRows = Array.isArray(payload.rows) ? payload.rows : [];
      const merged = rawRows.map((row) => {
        const productionFromProfile = safeNumber(row?.profile?.annualConsumptionKwh);
        return {
          ...row,
          department: String(row.postalCode || "").slice(0, 2),
          annualProductionKwh: safeNumber(row.annualProductionKwh || productionFromProfile),
          localStatusGroup: localStatusForQuickFilter(row.status)
        };
      });

      state.rows = append ? state.rows.concat(merged) : merged;
      state.displayedRows = applyLocalPostFilters(state.rows).filter((row) => matchSearchV1(row, state.search));
      state.loadedCount = state.rows.length;
      state.total = Number(payload.total || state.displayedRows.length);
      state.lastSyncAt = payload.lastSyncAt ? new Date(payload.lastSyncAt).toLocaleString("fr-FR") : "-";
      if (!preserveMessage) {
        setMessage("");
      }
      persistPrefs();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Erreur chargement clients CRM.", true);
    } finally {
      state.loading = false;
      state.loadingMore = false;
      render();
    }
  }

  async function loadMoreRows() {
    if (state.loading || state.loadingMore) return;
    if (state.loadedCount >= state.total) return;
    state.page += 1;
    await fetchRows({ append: true, preserveMessage: true });
  }

  async function openFolder(clientId) {
    state.loading = true;
    render();
    try {
      const payload = await options.crmApi(`/api/crm/clients/v1/${clientId}`);
      state.folder = payload;
      state.installerDossier = await options.crmApi(`/api/crm/clients/v1/${clientId}/installer-dossier`);
      const historyPayload = await options.crmApi(`/api/crm/clients/v1/${clientId}/installer-dossier/history?limit=120`);
      state.installerHistory = Array.isArray(historyPayload?.rows) ? historyPayload.rows : [];
      state.installerMessage = "";
      state.installerError = false;
      setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Erreur dossier client.", true);
    } finally {
      state.loading = false;
      render();
    }
  }

  async function refreshInstallerDossier(clientId) {
    if (!clientId) return;
    state.installerDossier = await options.crmApi(`/api/crm/clients/v1/${clientId}/installer-dossier`);
    const historyPayload = await options.crmApi(`/api/crm/clients/v1/${clientId}/installer-dossier/history?limit=120`);
    state.installerHistory = Array.isArray(historyPayload?.rows) ? historyPayload.rows : [];
  }

  async function generateInstallerDossier(clientId, force = false) {
    if (!clientId) return;
    await options.crmApi(`/api/crm/clients/v1/${clientId}/installer-dossier/generate`, {
      method: "POST",
      body: {
        force: Boolean(force),
        actorUser: "crm-ui"
      }
    });
    await refreshInstallerDossier(clientId);
    state.installerMessage = "Dossier poseur généré.";
    state.installerError = false;
  }

  async function openSidePanel(row, section = "coordonnees") {
    state.sidePanel.open = true;
    state.sidePanel.loading = true;
    state.sidePanel.row = row;
    state.sidePanel.activeSection = section;
    render();
    try {
      const payload = await options.crmApi(`/api/crm/clients/v1/${row.clientId}`);
      state.sidePanel.folder = payload;
    } catch {
      state.sidePanel.folder = null;
    } finally {
      state.sidePanel.loading = false;
      render();
    }
  }

  function closeSidePanel() {
    state.sidePanel.open = false;
    state.sidePanel.folder = null;
    state.sidePanel.row = null;
    render();
  }

  function toggleColumns() {
    const keys = Object.keys(state.columnsConfig);
    const promptValue = window.prompt(`Colonnes disponibles: ${keys.join(", ")}\nTapez la colonne a basculer.`);
    const key = String(promptValue || "").trim();
    if (!key || !Object.prototype.hasOwnProperty.call(state.columnsConfig, key)) {
      return;
    }
    state.columnsConfig[key] = !state.columnsConfig[key];
    saveColumnConfigV1(state.columnsConfig);
    render();
  }

  function resetFilters() {
    state.statusQuickFilter = "";
    state.search = "";
    state.searchName = "";
    state.searchPhone = "";
    state.searchAddress = "";
    state.searchReference = "";
    state.searchWattuneedRef = "";
    state.searchEmail = "";
    state.statusFilter = "";
    state.city = "";
    state.department = "";
    state.commercial = "";
    state.poseur = "";
    state.paymentStateFilter = "";
    state.minPowerKwc = "";
    state.maxPowerKwc = "";
    state.installationDateFrom = "";
    state.installationDateTo = "";
    state.battery = "";
    state.page = 1;
    persistPrefs();
    fetchRows({ reset: true });
  }

  function renderStatsCards(container, rows) {
    const statsWrap = document.createElement("section");
    statsWrap.className = "crm-main-stats-grid-v2";
    summarizeStats(rows, state.total).forEach(([label, value]) => {
      const card = document.createElement("article");
      card.className = "crm-main-stat-card-v2";
      card.innerHTML = `<h4>${label}</h4><p>${value}</p>`;
      statsWrap.appendChild(card);
    });
    container.appendChild(statsWrap);
  }

  function renderAiPanel(container, rows) {
    const panel = document.createElement("section");
    panel.className = "crm-ai-inline-panel-v2";
    const title = document.createElement("h4");
    title.textContent = "Assistant IA CRM (dossiers affiches)";
    panel.appendChild(title);

    const bar = document.createElement("div");
    bar.className = "crm-ai-inline-bar-v2";
    const input = document.createElement("input");
    input.type = "text";
    input.className = "crm-search-input";
    input.placeholder = "Ex: Quels clients relancer ?";
    input.value = state.aiQuestion || "";
    input.addEventListener("input", () => {
      state.aiQuestion = input.value;
    });
    const ask = document.createElement("button");
    ask.type = "button";
    ask.className = "primary-action";
    ask.textContent = "Repondre";
    ask.addEventListener("click", () => {
      const answerPayload = aiAnswer(state.aiQuestion, rows);
      state.aiAnswer = answerPayload.text;
      state.aiRows = answerPayload.rows || [];
      render();
    });
    bar.appendChild(input);
    bar.appendChild(ask);
    panel.appendChild(bar);

    const answer = document.createElement("p");
    answer.className = "crm-ai-inline-answer-v2";
    answer.textContent = state.aiAnswer || "Questions supportees: clients a relancer, devis a signer, paiements manquants, materiels non recus, poses demain.";
    panel.appendChild(answer);

    if (Array.isArray(state.aiRows) && state.aiRows.length) {
      const links = document.createElement("div");
      links.className = "crm-ai-inline-links-v3";
      state.aiRows.forEach((row) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "secondary-action";
        button.textContent = `${row.clientReference || row.clientId} - ${row.fullName || "Client"}`;
        button.addEventListener("click", () => {
          openSidePanel(row, "coordonnees");
        });
        links.appendChild(button);
      });
      panel.appendChild(links);
    }

    container.appendChild(panel);
  }

  function mapRowToPipelineColumn(row) {
    const status = normalizeText(row?.status || "");
    if (status.includes("prospect")) return "Prospect";
    if (status.includes("etude")) return "Étude";
    if (status.includes("devis envoye")) return "Devis envoyé";
    if (status.includes("devis signe") || status.includes("signe")) return "Devis signé";
    if (status.includes("commande")) return "Commande fournisseur";
    if (status.includes("materiel recu") || status.includes("livre")) return "Matériel reçu";
    if (status.includes("pose")) return "Pose";
    if (status.includes("facture")) return "Facturation";
    if (status.includes("paiement") || status.includes("solde") || status.includes("paye")) return "Paiement";
    if (status.includes("termine")) return "Terminé";
    return "Prospect";
  }

  function mapPipelineColumnToCrmStatus(columnLabel) {
    const map = {
      "Prospect": "Prospect",
      "Étude": "Étude en cours",
      "Devis envoyé": "Devis envoyé",
      "Devis signé": "Devis signé",
      "Commande fournisseur": "Commande fournisseur passée",
      "Matériel reçu": "Matériel reçu",
      "Pose": "Pose planifiée",
      "Facturation": "Solde à encaisser",
      "Paiement": "Solde à encaisser",
      "Terminé": "Dossier terminé"
    };
    return map[columnLabel] || "Prospect";
  }

  async function updateClientStatusFromPipeline(row, nextColumn) {
    const status = mapPipelineColumnToCrmStatus(nextColumn);
    try {
      await options.crmApi(`/api/crm/clients/v1/${row.clientId}/status`, {
        method: "PATCH",
        body: { status, userName: "CRM Pipeline" }
      });
      setMessage(`Statut mis a jour: ${row.clientReference || row.clientId} -> ${nextColumn}`);
      await fetchRows({ reset: true, preserveMessage: true });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Echec deplacement pipeline.", true);
      render();
    }
  }

  function renderViewModeToggle(container) {
    const bar = document.createElement("div");
    bar.className = "crm-viewmode-toggle-v3";
    const tableBtn = document.createElement("button");
    tableBtn.type = "button";
    tableBtn.className = state.viewMode === "table" ? "primary-action" : "secondary-action";
    tableBtn.textContent = "Vue Tableau";
    tableBtn.addEventListener("click", () => {
      state.viewMode = "table";
      persistPrefs();
      render();
    });

    const pipelineBtn = document.createElement("button");
    pipelineBtn.type = "button";
    pipelineBtn.className = state.viewMode === "pipeline" ? "primary-action" : "secondary-action";
    pipelineBtn.textContent = "Vue Pipeline";
    pipelineBtn.addEventListener("click", () => {
      state.viewMode = "pipeline";
      persistPrefs();
      render();
    });

    bar.appendChild(tableBtn);
    bar.appendChild(pipelineBtn);
    container.appendChild(bar);
  }

  function renderPipelineBoard(container) {
    const board = document.createElement("section");
    board.className = "crm-pipeline-board-v3";

    PIPELINE_COLUMNS.forEach((column) => {
      const columnEl = document.createElement("article");
      columnEl.className = "crm-pipeline-column-v3";
      columnEl.dataset.pipelineColumn = column;

      const title = document.createElement("h4");
      const columnRows = state.displayedRows.filter((row) => mapRowToPipelineColumn(row) === column);
      title.textContent = `${column} (${columnRows.length})`;
      columnEl.appendChild(title);

      const lane = document.createElement("div");
      lane.className = "crm-pipeline-lane-v3";
      lane.addEventListener("dragover", (event) => {
        event.preventDefault();
      });
      lane.addEventListener("drop", (event) => {
        event.preventDefault();
        const clientId = String(event.dataTransfer?.getData("text/client-id") || "");
        const row = state.displayedRows.find((item) => item.clientId === clientId);
        if (row) {
          updateClientStatusFromPipeline(row, column);
        }
      });

      columnRows.forEach((row) => {
        const card = document.createElement("button");
        card.type = "button";
        card.className = "crm-pipeline-card-v3";
        card.draggable = true;
        card.addEventListener("dragstart", (event) => {
          state.pipelineDragClientId = row.clientId;
          event.dataTransfer?.setData("text/client-id", row.clientId);
        });
        card.addEventListener("click", () => openSidePanel(row, "etat"));
        card.addEventListener("dblclick", () => openFolder(row.clientId));
        card.innerHTML = `<strong>${row.fullName || row.clientReference}</strong><span>${row.clientReference || "-"}</span><small>${row.city || "-"} | ${row.phone || "-"}</small>`;
        lane.appendChild(card);
      });

      columnEl.appendChild(lane);
      board.appendChild(columnEl);
    });

    container.appendChild(board);
  }

  function renderSidePanel(container) {
    const aside = document.createElement("aside");
    aside.className = "crm-clients-sidepanel-v2";
    if (!state.sidePanel.open || !state.sidePanel.row) {
      aside.innerHTML = "<h4>Panneau dossier</h4><p>Selectionnez une ligne pour afficher coordonnees, etat, materiel, commande, paiement, planning et historique.</p>";
      container.appendChild(aside);
      return;
    }

    const row = state.sidePanel.row;
    const folder = state.sidePanel.folder;
    const sections = [
      ["coordonnees", "Coordonnees"],
      ["etat", "Etat"],
      ["materiel", "Materiel"],
      ["commande", "Commande"],
      ["paiement", "Paiement"],
      ["planning", "Planning"],
      ["historique", "Historique"]
    ];

    const title = document.createElement("h4");
    title.textContent = row.fullName || row.clientReference || "Dossier";
    aside.appendChild(title);

    const close = document.createElement("button");
    close.type = "button";
    close.className = "secondary-action";
    close.textContent = "Fermer";
    close.addEventListener("click", closeSidePanel);
    aside.appendChild(close);

    const tabs = document.createElement("div");
    tabs.className = "crm-sidepanel-tabs-v2";
    sections.forEach(([key, label]) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = state.sidePanel.activeSection === key ? "primary-action" : "secondary-action";
      btn.textContent = label;
      btn.addEventListener("click", () => {
        state.sidePanel.activeSection = key;
        render();
      });
      tabs.appendChild(btn);
    });
    aside.appendChild(tabs);

    if (state.sidePanel.loading) {
      const loading = document.createElement("p");
      loading.textContent = "Chargement dossier...";
      aside.appendChild(loading);
      container.appendChild(aside);
      return;
    }

    const body = document.createElement("div");
    body.className = "crm-sidepanel-body-v2";
    const section = state.sidePanel.activeSection;

    if (section === "coordonnees") {
      body.innerHTML = `<p><strong>Tel:</strong> ${row.phone || "-"}</p><p><strong>Email:</strong> ${row.email || "-"}</p><p><strong>Adresse:</strong> ${row.fullAddress || "-"}</p><p><strong>Commercial:</strong> ${row.responsible || row.profile?.salesOwner || "-"}</p>`;
    } else if (section === "etat") {
      body.innerHTML = `<p><strong>Statut:</strong> ${row.status || "-"}</p><p><strong>Facture:</strong> ${safeNumber(row.remainingToPay) <= 0 ? "Soldee" : "A facturer"}</p><p><strong>Paiement:</strong> ${row.paymentState || "-"}</p><p><strong>SAV:</strong> ${row.savState || "-"}</p>`;
    } else if (section === "materiel") {
      const planned = Number((folder?.equipment || []).length || 0);
      const delivered = (folder?.equipment || []).filter((item) => normalizeText(item.status).includes("livre") || normalizeText(item.status).includes("recu")).length;
      const installed = (folder?.planning || []).some((item) => normalizeText(item.status).includes("terminee") || normalizeText(item.status).includes("done")) ? delivered : 0;
      body.innerHTML = `<p><strong>Prevu:</strong> ${planned}</p><p><strong>Commande:</strong> ${planned}</p><p><strong>Livre:</strong> ${delivered}</p><p><strong>Pose:</strong> ${installed}</p><p><strong>Ecarts:</strong> ${Math.max(0, planned - delivered)}</p>`;
    } else if (section === "commande") {
      const order = (row.supplierOrders || [])[0] || null;
      body.innerHTML = `<p><strong>Reference:</strong> ${row.wattuneedOrderReference || order?.supplierOrderReference || "-"}</p><p><strong>Date:</strong> ${order?.orderDate ? new Date(order.orderDate).toLocaleDateString("fr-FR") : "-"}</p><p><strong>Montant:</strong> ${safeNumber(row.wattuneedOrderAmountTtc || row.supplierTotals?.ttc).toLocaleString("fr-FR")} EUR</p><p><strong>Etat:</strong> ${row.supplierOrderState || order?.status || "-"}</p><p><strong>Suivi:</strong> ${order?.shipment ? "Disponible" : "-"}</p><p><strong>Livraison:</strong> ${(normalizeText(row.supplierOrderState).includes("livre") || normalizeText(row.supplierOrderState).includes("recu")) ? "Oui" : "Non"}</p><p><strong>Reception:</strong> ${(normalizeText(row.supplierOrderState).includes("recu")) ? "Oui" : "Non"}</p>`;
    } else if (section === "paiement") {
      const payment = (folder?.payments || [])[0] || null;
      body.innerHTML = `<p><strong>Montant paye:</strong> ${payment ? safeNumber(payment.amount).toLocaleString("fr-FR") : "0"} EUR</p><p><strong>Date:</strong> ${payment?.receivedDate ? new Date(payment.receivedDate).toLocaleDateString("fr-FR") : "-"}</p><p><strong>Mode:</strong> ${payment?.method || "-"}</p><p><strong>Reference:</strong> ${payment?.reference || "-"}</p><p><strong>Statut:</strong> ${row.paymentState || payment?.status || "-"}</p><p><strong>Reste a payer:</strong> ${safeNumber(row.remainingToPay).toLocaleString("fr-FR")} EUR</p>`;
    } else if (section === "planning") {
      const plan = (folder?.planning || [])[0] || null;
      body.innerHTML = `<p><strong>Equipe:</strong> ${plan?.team || "-"}</p><p><strong>Date:</strong> ${plan?.date ? new Date(plan.date).toLocaleDateString("fr-FR") : "-"}</p><p><strong>Heure:</strong> ${plan?.time || "-"}</p><p><strong>Vehicule:</strong> ${plan?.vehicle || "-"}</p><p><strong>Duree:</strong> ${safeNumber(plan?.durationHours)} h</p><p><strong>Confirmation client:</strong> ${plan?.clientConfirmation ? "Oui" : "Non"}</p>`;
    } else if (section === "historique") {
      const historyRows = folder?.history || [];
      body.innerHTML = historyRows.length
        ? historyRows.slice(0, 10).map((line) => `<p>${line.date || "-"} | ${line.action || line.label || "Mise a jour"}</p>`).join("")
        : "<p>Aucun historique.</p>";
    }

    aside.appendChild(body);
    container.appendChild(aside);
  }

  function render() {
    const container = options.container;
    clearElement(container);

    if (state.message) {
      const msg = document.createElement("p");
      msg.className = state.error ? "crm-warning-line" : "crm-success-line";
      msg.textContent = state.message;
      container.appendChild(msg);
    }

    if (state.folder) {
      renderCrmClientFolderV1(container, state.folder, {
        closeFolder() {
          state.folder = null;
          state.installerDossier = null;
          state.installerHistory = [];
          state.installerMessage = "";
          state.installerError = false;
          render();
        },
        getInstallerState() {
          return {
            dossier: state.installerDossier,
            history: state.installerHistory,
            message: state.installerMessage,
            error: state.installerError
          };
        },
        async generateInstallerDossier() {
          try {
            state.loading = true;
            render();
            await generateInstallerDossier(state.folder?.clientId, true);
          } catch (error) {
            state.installerMessage = error instanceof Error ? error.message : "Generation dossier poseur impossible.";
            state.installerError = true;
          } finally {
            state.loading = false;
            render();
          }
        },
        async exportInstallerDossier(format) {
          try {
            state.loading = true;
            render();
            const payload = await options.crmApi(`/api/crm/clients/v1/${state.folder?.clientId}/installer-dossier/export`, {
              method: "POST",
              body: {
                format,
                device: "tablet",
                actorUser: "crm-ui"
              }
            });
            state.installerMessage = `Export ${String(payload.format || format).toUpperCase()} prêt: ${payload.filename || "fichier"}.`;
            state.installerError = false;
          } catch (error) {
            state.installerMessage = error instanceof Error ? error.message : "Export dossier impossible.";
            state.installerError = true;
          } finally {
            state.loading = false;
            render();
          }
        },
        async updateInstallerChecklist(checklist) {
          try {
            state.loading = true;
            render();
            state.installerDossier = await options.crmApi(`/api/crm/clients/v1/${state.folder?.clientId}/installer-dossier/checklist`, {
              method: "POST",
              body: {
                checklist,
                actorUser: "crm-ui"
              }
            });
            await refreshInstallerDossier(state.folder?.clientId);
            state.installerMessage = "Checklist dossier poseur mise à jour.";
            state.installerError = false;
          } catch (error) {
            state.installerMessage = error instanceof Error ? error.message : "Mise à jour checklist impossible.";
            state.installerError = true;
          } finally {
            state.loading = false;
            render();
          }
        },
        async queueInstallerOffline() {
          try {
            const payload = await options.crmApi(`/api/crm/clients/v1/${state.folder?.clientId}/installer-dossier/offline-queue`, {
              method: "POST",
              body: {
                action: "patch",
                payload: { source: "crm-ui", at: new Date().toISOString() },
                actorUser: "crm-ui"
              }
            });
            state.installerMessage = `Mode hors ligne: changement en file (${payload.syncId || "ok"}).`;
            state.installerError = false;
            await refreshInstallerDossier(state.folder?.clientId);
          } catch (error) {
            state.installerMessage = error instanceof Error ? error.message : "File hors ligne impossible.";
            state.installerError = true;
          } finally {
            render();
          }
        },
        async syncInstallerOffline() {
          try {
            const payload = await options.crmApi(`/api/crm/clients/v1/${state.folder?.clientId}/installer-dossier/offline-sync?actorUser=crm-ui`, {
              method: "POST"
            });
            state.installerMessage = `Synchronisation terminée: ${Number(payload.processed || 0)} action(s).`;
            state.installerError = false;
            await refreshInstallerDossier(state.folder?.clientId);
          } catch (error) {
            state.installerMessage = error instanceof Error ? error.message : "Synchronisation impossible.";
            state.installerError = true;
          } finally {
            render();
          }
        }
      });
      return;
    }

    renderStatsCards(container, state.displayedRows);

    renderCrmClientFiltersV1(container, state, {
      updateSearchName(value) {
        state.searchName = value;
        persistPrefs();
        debouncedFetch();
      },
      updateSearchPhone(value) {
        state.searchPhone = value;
        persistPrefs();
        debouncedFetch();
      },
      updateSearchAddress(value) {
        state.searchAddress = value;
        persistPrefs();
        debouncedFetch();
      },
      updateSearchReference(value) {
        state.searchReference = value;
        persistPrefs();
        debouncedFetch();
      },
      updateSearchWattuneedRef(value) {
        state.searchWattuneedRef = value;
        persistPrefs();
        debouncedFetch();
      },
      updateSearchEmail(value) {
        state.searchEmail = value;
        persistPrefs();
        state.displayedRows = applyLocalPostFilters(state.rows).filter((row) => matchSearchV1(row, state.search));
        render();
      },
      updateStatusQuickFilter(value) {
        state.statusQuickFilter = value;
        persistPrefs();
        debouncedFetch();
      },
      updateStatus(value) {
        state.statusFilter = value;
        persistPrefs();
        debouncedFetch();
      },
      updateCity(value) {
        state.city = value;
        persistPrefs();
        debouncedFetch();
      },
      updateDepartment(value) {
        state.department = value;
        persistPrefs();
        debouncedFetch();
      },
      updateCommercial(value) {
        state.commercial = value;
        persistPrefs();
        state.displayedRows = applyLocalPostFilters(state.rows).filter((row) => matchSearchV1(row, state.search));
        render();
      },
      updatePoseur(value) {
        state.poseur = value;
        persistPrefs();
        state.displayedRows = applyLocalPostFilters(state.rows).filter((row) => matchSearchV1(row, state.search));
        render();
      },
      updateMinPower(value) {
        state.minPowerKwc = value;
        persistPrefs();
        debouncedFetch();
      },
      updateMaxPower(value) {
        state.maxPowerKwc = value;
        persistPrefs();
        debouncedFetch();
      },
      updatePaymentState(value) {
        state.paymentStateFilter = value;
        persistPrefs();
        debouncedFetch();
      },
      updateDateFrom(value) {
        state.installationDateFrom = value;
        persistPrefs();
        debouncedFetch();
      },
      updateDateTo(value) {
        state.installationDateTo = value;
        persistPrefs();
        debouncedFetch();
      },
      updateBattery(value) {
        state.battery = value;
        persistPrefs();
        debouncedFetch();
      },
      updateSort(sortBy, sortDir) {
        state.sortBy = sortBy;
        state.sortDir = sortDir;
        persistPrefs();
        fetchRows({ reset: true });
      },
      resetFilters,
      newClient() {
        options.openStudyQuote?.();
      },
      importQuotes() {
        setMessage("Import devis: utilisez le module Facturation pour traiter les devis entrants.");
        render();
      },
      async importWattuneedOrders() {
        try {
          await options.crmApi("/api/integrations/wattuneed/sync", {
            method: "POST",
            body: { limit: 50, dryRun: true },
            timeoutMs: 180000
          });
          setMessage("Synchronisation Wattuneed lancee (apercu). Ouvrez le module Fournisseurs pour valider l'import.");
          fetchRows();
        } catch (error) {
          setMessage(error instanceof Error ? error.message : "Erreur sync Wattuneed.", true);
          render();
        }
      },
      importExcel() {
        setMessage("Import Excel: ouvrez Parametres et lancez une synchronisation SOURCE_1 / SOURCE_2.");
        render();
      },
      createInvoice() {
        setMessage("Creation facture: utilisez action rapide Facture sur une ligne client.");
        render();
      },
      createPlanning() {
        setMessage("Creation planning: utilisez action rapide Planning sur une ligne client.");
        render();
      },
      exportData() {
        try {
          exportClientsCsvV1(state.rows);
          exportClientsPdfPlaceholderV1();
          try {
            exportClientsXlsxPlaceholderV1();
          } catch {
            // Optional format.
          }
          setMessage("Export clients effectue (CSV + impression PDF). XLSX non disponible.");
        } catch (error) {
          setMessage(error instanceof Error ? error.message : "Erreur export.", true);
        }
        render();
      },
      toggleColumns
    });

    renderAiPanel(container, state.displayedRows);

    const tableLayout = document.createElement("section");
    tableLayout.className = "crm-main-table-layout-v2";

    renderViewModeToggle(container);
    if (state.viewMode === "table") {
      renderCrmClientsTableV1(tableLayout, state.displayedRows, state.columnsConfig, {
      viewState: {
        sortBy: state.sortBy,
        sortDir: state.sortDir,
        selectedClientId: state.sidePanel.row?.clientId || "",
        columnOrder: state.columnOrder,
        columnWidths: state.columnWidths
      },
      loadMore: loadMoreRows,
      onColumnOrderChange(nextOrder) {
        state.columnOrder = Array.isArray(nextOrder) ? nextOrder : [];
        persistTableLayout();
        render();
      },
      onColumnWidthChange(columnKey, widthPx) {
        state.columnWidths = { ...state.columnWidths, [columnKey]: widthPx };
        persistTableLayout();
      },
      updateSortFromHeader(sortKey) {
        const nextDir = state.sortBy === sortKey && state.sortDir === "asc" ? "desc" : "asc";
        state.sortBy = sortKey;
        state.sortDir = nextDir;
        persistPrefs();
        fetchRows({ reset: true });
      },
      selectRow(row) {
        openSidePanel(row, "coordonnees");
      },
      openFolder,
      editClient() {
        options.openStudyQuote?.();
      },
      exportClientPdf(clientId) {
        exportClientsPdfPlaceholderV1(clientId);
        setMessage("Generation PDF demandee (flux existant).", false);
        render();
      },
      openOrders(clientId) {
        const target = state.displayedRows.find((item) => item.clientId === clientId);
        if (target) openSidePanel(target, "commande");
      },
      openBilling(clientId) {
        const target = state.displayedRows.find((item) => item.clientId === clientId);
        if (target) openSidePanel(target, "etat");
      },
      openPayments(clientId) {
        const target = state.displayedRows.find((item) => item.clientId === clientId);
        if (target) openSidePanel(target, "paiement");
      },
      openPlanning(clientId) {
        const target = state.displayedRows.find((item) => item.clientId === clientId);
        if (target) openSidePanel(target, "planning");
      },
      openSav(clientId) {
        const target = state.displayedRows.find((item) => item.clientId === clientId);
        if (target) openSidePanel(target, "historique");
      },
      createInstallerDossier(clientId) {
        openFolder(clientId)
          .then(() => generateInstallerDossier(clientId, true))
          .then(() => {
            state.installerMessage = "Dossier poseur généré et chargé.";
            state.installerError = false;
            render();
          })
          .catch((error) => {
            state.installerMessage = error instanceof Error ? error.message : "Création dossier poseur impossible.";
            state.installerError = true;
            render();
          });
      },
      createTicketSav(clientId) {
        const target = state.displayedRows.find((item) => item.clientId === clientId);
        if (target) openSidePanel(target, "historique");
      },
      openStudyQuote() {
        options.openStudyQuote?.();
      },
      viewSignedQuotes(clientId) {
        state.folder = null;
        setMessage(`Devis signes: ouvrez le dossier client pour consulter les documents rattaches (${clientId}).`);
        render();
      },
      viewExcelSources(clientId) {
        setMessage(`Sources Excel: detail disponible apres synchronisation source par source (${clientId}).`);
        render();
      },
      async deleteClient(clientId, clientLabel) {
        if (!clientId) {
          setMessage("Suppression client impossible: identifiant client manquant.", true);
          render();
          return;
        }
        const label = String(clientLabel || "ce client");
        const confirmed = window.confirm(`Supprimer definitivement ${label} ?`);
        if (!confirmed) {
          return;
        }
        state.loading = true;
        render();
        try {
          await options.crmApi(`/api/crm/clients/v1/${clientId}`, {
            method: "DELETE"
          });
          setMessage(`Client supprime: ${label}`);
          await fetchRows({ preserveMessage: true });
        } catch (error) {
          setMessage(error instanceof Error ? error.message : "Suppression client impossible.", true);
          state.loading = false;
          render();
        }
      },
      more() {
        setMessage("Actions complementaires disponibles dans le dossier client.");
        render();
      }
    });
    } else {
      renderPipelineBoard(tableLayout);
    }

    renderSidePanel(tableLayout);
    container.appendChild(tableLayout);

    const pagination = document.createElement("div");
    pagination.className = "crm-clients-pagination-v1";
    const totalPages = Math.max(1, Math.ceil(state.total / state.pageSize));
    const previous = document.createElement("button");
    previous.type = "button";
    previous.className = "secondary-action";
    previous.textContent = "Page precedente";
    previous.disabled = state.page <= 1 || state.loading || state.loadingMore;
    previous.addEventListener("click", () => {
      state.page = Math.max(1, state.page - 1);
      fetchRows({ reset: true });
    });

    const next = document.createElement("button");
    next.type = "button";
    next.className = "secondary-action";
    next.textContent = "Page suivante";
    next.disabled = state.page >= totalPages || state.loading || state.loadingMore;
    next.addEventListener("click", () => {
      state.page += 1;
      fetchRows({ reset: true });
    });

    const loadMore = document.createElement("button");
    loadMore.type = "button";
    loadMore.className = "secondary-action";
    loadMore.textContent = state.loadingMore ? "Chargement..." : "Pagination auto: charger plus";
    loadMore.disabled = state.loading || state.loadingMore || state.loadedCount >= state.total;
    loadMore.addEventListener("click", () => {
      loadMoreRows();
    });

    const info = document.createElement("span");
    info.textContent = `Page ${state.page}/${totalPages} | ${state.loadedCount}/${state.total} dossier(s) charges`;
    pagination.appendChild(previous);
    pagination.appendChild(info);
    pagination.appendChild(next);
    pagination.appendChild(loadMore);
    container.appendChild(pagination);
  }

  return {
    mount() {
      fetchRows({ reset: true });
    },
    refresh() {
      fetchRows({ reset: true });
    }
  };
}
