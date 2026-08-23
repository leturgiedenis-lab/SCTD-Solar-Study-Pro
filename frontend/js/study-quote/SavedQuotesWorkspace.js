import { isQuoteVisibleInMainLists, quoteStatusLabelFromLifecycle } from "../shared/quoteStatus.js";
import { getBatteryQuoteNumber } from "./QuoteSectionRoutingV1.js";

function clearElement(element) {
  while (element.firstChild) {
    element.removeChild(element.firstChild);
  }
}

function safeText(value, fallback = "-") {
  const text = String(value ?? "").trim();
  return text || fallback;
}

function safeNumber(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

function normalizeText(value) {
  return String(value || "").toLowerCase().trim();
}

function formatMoneyFr(value) {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(safeNumber(value));
}

function formatKwc(value) {
  return `${safeNumber(value).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kWc`;
}

function formatPanels(value) {
  return `${Math.max(0, Math.round(safeNumber(value))).toLocaleString("fr-FR")}`;
}

function formatDateFr(value) {
  if (!value) return "-";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return safeText(value, "-");
  return parsed.toLocaleDateString("fr-FR");
}

function statusLabel(status, quote) {
  return quoteStatusLabelFromLifecycle(quote?.signed === true ? "signed" : status);
}

function buildQuoteSearchBlob(row) {
  return [
    row.quoteNumber,
    row.clientLabel,
    row.projectReference,
    row.address,
    row.statusLabel,
    row.layoutLabel
  ].map((value) => normalizeText(value)).join(" ");
}

function uniqueQuotes(quoteRows) {
  const seen = new Set();
  return quoteRows.filter((row) => {
    const key = `${row.quoteId || "-"}:${row.quoteVersion || 0}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function normalizeQuoteRecord(rawQuote, context) {
  const quoteVersion = Number(rawQuote?.quoteVersion || rawQuote?.version || 1);
  const totals = rawQuote?.totals || {};
  const summary = rawQuote?.summary || {};
  const powerKwc = safeNumber(summary.powerKwc || rawQuote?.powerKwc);
  const panelCount = safeNumber(summary.panelCount || rawQuote?.panelCount);
  const withBattery = summary.withBattery === true
    || Array.isArray(rawQuote?.items) && rawQuote.items.some((item) => normalizeText(item?.designation).includes("batter"));

  const isConvertieClient = normalizeText(context.workflowStatus) === "convertie";
  const hasPdfGenerated = Boolean(context.lastPdfGeneratedAt);

  return {
    quoteId: rawQuote?.quoteId || rawQuote?.id || "",
    quoteNumber: rawQuote?.quoteNumber || rawQuote?.reference || "DEV",
    quoteVersion,
    clientId: rawQuote?.clientId || context.clientId || "",
    projectId: rawQuote?.projectId || context.projectId || "",
    clientLabel: context.clientLabel,
    projectReference: context.projectReference,
    address: context.address,
    date: rawQuote?.updatedAt || rawQuote?.validatedAt || rawQuote?.createdAt || null,
    statusRaw: rawQuote?.status || "draft",
    statusLabel: statusLabel(rawQuote?.status, rawQuote),
    totalHt: safeNumber(totals.totalHt),
    totalVat: safeNumber(totals.totalVat),
    totalTtc: safeNumber(totals.totalTtc),
    powerKwc,
    panelCount,
    layoutId: summary.layoutId || rawQuote?.layoutId || "",
    layoutVersion: Number(summary.layoutVersion || rawQuote?.layoutVersion || 1),
    withBattery,
    dpLinked: context.dpLinked === true,
    lastPdfGeneratedAt: context.lastPdfGeneratedAt || null,
    archived: isConvertieClient || hasPdfGenerated,
    archiveReason: isConvertieClient ? "Convertie" : (hasPdfGenerated ? "PDF genere" : ""),
    rawQuote,
    history: context.history || []
  };
}

// Le devis batterie est un document independant du meme projet: meme quoteId
// racine (donc memes actions Ouvrir/Modifier/Dupliquer/PDF) mais son propre
// numero SCTD-XXXX-B et ses propres totaux (splitTotals.battery*).
function normalizeBatteryQuoteRecord(solarRow, rawQuote) {
  const splitTotals = rawQuote?.splitTotals || {};
  return {
    ...solarRow,
    quoteNumber: getBatteryQuoteNumber(solarRow.quoteNumber),
    totalHt: safeNumber(splitTotals.batteryTotalHT),
    totalVat: safeNumber(splitTotals.batteryVAT),
    totalTtc: safeNumber(splitTotals.batteryTotalTTC),
    isBatteryQuote: true
  };
}

export function createSavedQuotesWorkspace(options = {}) {
  const pageRoot = options.pageRoot;
  if (!pageRoot) {
    throw new Error("SavedQuotesWorkspace: pageRoot missing");
  }

  const apiRequestJson = typeof options.apiRequestJson === "function"
    ? options.apiRequestJson
    : async () => ({ rows: [] });

  const onOpenQuote = typeof options.onOpenQuote === "function" ? options.onOpenQuote : async () => {};
  const onEditQuote = typeof options.onEditQuote === "function" ? options.onEditQuote : async () => {};
  const onDuplicateQuote = typeof options.onDuplicateQuote === "function" ? options.onDuplicateQuote : async () => {};
  const onUseQuoteForDp = typeof options.onUseQuoteForDp === "function" ? options.onUseQuoteForDp : async () => {};
  const onDownloadQuote = typeof options.onDownloadQuote === "function" ? options.onDownloadQuote : async () => {};

  const state = {
    loading: true,
    error: "",
    info: "",
    rows: [],
    filteredRows: [],
    filters: {
      query: "",
      client: "",
      number: "",
      address: "",
      status: "all",
      year: "all",
      power: "all",
      battery: "all",
      validatedOnly: false,
      dpLink: "all",
      includeDrafts: false,
      view: "active"
    }
  };

  function computeIndicators(rows) {
    return {
      total: rows.length,
      drafts: rows.filter((row) => row.statusLabel === "Brouillon").length,
      validated: rows.filter((row) => row.statusLabel === "Valide").length,
      signed: rows.filter((row) => row.statusLabel === "Signe").length,
      rejected: rows.filter((row) => row.statusLabel === "Refuse").length,
      usedInDp: rows.filter((row) => row.dpLinked).length,
      totalTtc: rows.reduce((sum, row) => sum + safeNumber(row.totalTtc), 0)
    };
  }

  function filterRows() {
    const globalQuery = normalizeText(state.filters.query);
    const clientQuery = normalizeText(state.filters.client);
    const numberQuery = normalizeText(state.filters.number);
    const addressQuery = normalizeText(state.filters.address);

    state.filteredRows = state.rows.filter((row) => {
      // Vue Actifs = dossiers pas encore classes (ni PDF genere, ni prospect Convertie).
      // Vue Archives = uniquement les dossiers deja traites.
      if (state.filters.view === "archived" && !row.archived) return false;
      if (state.filters.view !== "archived" && row.archived) return false;

      if (globalQuery) {
        const searchBlob = buildQuoteSearchBlob(row);
        if (!searchBlob.includes(globalQuery)) return false;
      }

      // Brouillons inclus si : Statut=Tous, Statut=Brouillon, ou case "Afficher aussi les brouillons" cochée.
      const effectiveIncludeDrafts =
        state.filters.status === "all" ||
        state.filters.status === "Brouillon" ||
        state.filters.includeDrafts === true;
      if (!isQuoteVisibleInMainLists(row.statusRaw, effectiveIncludeDrafts)) return false;
      if (clientQuery && !normalizeText(row.clientLabel).includes(clientQuery)) return false;
      if (numberQuery && !normalizeText(row.quoteNumber).includes(numberQuery)) return false;
      if (addressQuery && !normalizeText(row.address).includes(addressQuery)) return false;
      if (state.filters.status !== "all" && normalizeText(row.statusLabel) !== normalizeText(state.filters.status)) return false;

      const year = row.date ? new Date(row.date).getFullYear() : null;
      if (state.filters.year !== "all" && String(year || "") !== String(state.filters.year)) return false;

      if (state.filters.power !== "all") {
        const targetPower = Number(state.filters.power);
        if (!Number.isFinite(targetPower) || Math.abs(safeNumber(row.powerKwc) - targetPower) > 0.001) return false;
      }

      if (state.filters.battery === "with" && row.withBattery !== true) return false;
      if (state.filters.battery === "without" && row.withBattery === true) return false;

      if (state.filters.validatedOnly && row.statusLabel !== "Valide" && row.statusLabel !== "Signe") return false;

      if (state.filters.dpLink === "linked" && row.dpLinked !== true) return false;
      if (state.filters.dpLink === "unlinked" && row.dpLinked === true) return false;

      return true;
    });
  }

  async function loadRows() {
    state.loading = true;
    state.error = "";
    state.info = "";
    render();

    try {
      const query = normalizeText(state.filters.query);

      const loadingArchived = state.filters.view === "archived";
      const pageSize = loadingArchived ? 200 : 30;
      const clientRows = [];
      let page = 1;
      let total = null;
      while (true) {
        const params = new URLSearchParams();
        params.set("page", String(page));
        params.set("page_size", String(pageSize));
        params.set("sort_by", "updatedAt");
        params.set("sort_dir", "desc");
        params.set("include_archived", loadingArchived ? "true" : "false");
        if (loadingArchived) {
          params.set("status_filter", "CONVERTIE");
        }
        if (query) {
          params.set("search", state.filters.query);
        }

        const clientsPayload = await apiRequestJson(`/api/crm/clients/v1?${params.toString()}`);
        const rows = Array.isArray(clientsPayload?.rows) ? clientsPayload.rows : [];
        clientRows.push(...rows);
        total = Number.isFinite(Number(clientsPayload?.total)) ? Number(clientsPayload.total) : total;
        if (rows.length < pageSize || (Number.isFinite(total) && clientRows.length >= total)) {
          break;
        }
        page += 1;
      }
      if (!clientRows.length) {
        state.rows = [];
        state.filteredRows = [];
        state.loading = false;
        state.info = "Aucun devis trouvé pour cette recherche.";
        render();
        return;
      }
      const quoteRows = [];

      const folderPayloads = await Promise.all(
        clientRows
          .filter((clientRow) => Boolean(clientRow?.clientId))
          .map(async (clientRow) => ({
            clientRow,
            folder: await apiRequestJson(`/api/crm/clients/v1/${encodeURIComponent(clientRow.clientId)}`)
          }))
      );

      for (const { clientRow, folder } of folderPayloads) {
        const projectState = folder?.projectState && typeof folder.projectState === "object" ? folder.projectState : {};
        const quotation = projectState?.quotation && typeof projectState.quotation === "object" ? projectState.quotation : {};
        const savedQuotes = Array.isArray(quotation.savedQuotes) ? quotation.savedQuotes : [];
        const mergedQuotes = savedQuotes.length
          ? savedQuotes
          : (quotation.quoteId ? [quotation] : []);

        const normalized = uniqueQuotes(mergedQuotes).flatMap((quote) => {
          const solarRow = normalizeQuoteRecord(quote, {
            clientId: folder?.clientId || clientRow.clientId,
            // Prioritize quote/client row project id so we reopen the exact study bound to the quote.
            projectId: quote?.projectId || clientRow?.projectId || folder?.projectId || "",
            clientLabel: safeText(folder?.header?.fullName || clientRow.fullName || clientRow.clientReference, "Client"),
            projectReference: safeText(folder?.projectReference || clientRow.projectReference || clientRow.clientReference, "-"),
            address: safeText(folder?.header?.address || clientRow.fullAddress || clientRow.address, "-"),
            dpLinked: Boolean(projectState?.dpMairieV1 && Object.keys(projectState.dpMairieV1).length),
            lastPdfGeneratedAt: folder?.lastPdfGeneratedAt || null,
            workflowStatus: folder?.profile?.workflowStatus || clientRow?.status || "",
            history: savedQuotes
          });
          const batteryTotalTtc = safeNumber(quote?.splitTotals?.batteryTotalTTC);
          if (!solarRow.withBattery || batteryTotalTtc <= 0) {
            return [solarRow];
          }
          return [solarRow, normalizeBatteryQuoteRecord(solarRow, quote)];
        });

        quoteRows.push(...normalized);
      }

      state.rows = quoteRows.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
      filterRows();
      state.loading = false;
      state.info = query
        ? `${state.filteredRows.length} devis trouvé${state.filteredRows.length > 1 ? "s" : ""} pour "${state.filters.query}".`
        : `${state.filteredRows.length} devis chargé${state.filteredRows.length > 1 ? "s" : ""}.`;
      render();
    } catch (error) {
      state.loading = false;
      state.error = error instanceof Error ? error.message : "Impossible de charger les devis enregistres.";
      render();
    }
  }

  function setFilter(key, value) {
    state.filters[key] = value;
    filterRows();
    render();
  }

  function buildIndicatorCard(label, value) {
    const card = document.createElement("article");
    card.className = "saved-quotes-kpi-card";
    const labelNode = document.createElement("span");
    labelNode.className = "saved-quotes-kpi-label";
    labelNode.textContent = label;
    const valueNode = document.createElement("strong");
    valueNode.className = "saved-quotes-kpi-value";
    valueNode.textContent = value;
    card.appendChild(labelNode);
    card.appendChild(valueNode);
    return card;
  }

  function createActionButton(label, className, handler) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = label;
    button.addEventListener("click", handler);
    return button;
  }

  function buildTableRow(row) {
    const tr = document.createElement("tr");

    const columns = [
      row.quoteNumber,
      `V${row.quoteVersion}`,
      row.clientLabel,
      row.projectReference,
      row.address,
      formatDateFr(row.date),
      row.statusLabel,
      formatMoneyFr(row.totalHt),
      formatMoneyFr(row.totalVat),
      formatMoneyFr(row.totalTtc),
      formatKwc(row.powerKwc),
      formatPanels(row.panelCount),
      `${safeText(row.layoutId, "-")} V${safeText(row.layoutVersion, 1)}`
    ];

    if (state.filters.view === "archived") {
      columns.push(safeText(row.archiveReason, "-"));
    }

    columns.forEach((value) => {
      const td = document.createElement("td");
      td.textContent = value;
      tr.appendChild(td);
    });

    const actions = document.createElement("td");
    actions.className = "saved-quotes-actions-cell";

    actions.appendChild(createActionButton("Ouvrir", "secondary-action", async () => onOpenQuote(row)));
    actions.appendChild(createActionButton("\u270F Modifier l'\u00e9tude", "primary-action saved-quotes-edit-btn", async () => onEditQuote(row)));
    actions.appendChild(createActionButton("Dupliquer", "secondary-action", async () => onDuplicateQuote(row)));
    actions.appendChild(createActionButton("Utiliser pour DP", "primary-action", async () => onUseQuoteForDp(row)));
    actions.appendChild(createActionButton("Telecharger PDF", "secondary-action", async () => onDownloadQuote(row)));
    actions.appendChild(createActionButton("Historique", "secondary-action", async () => {
      const lines = (Array.isArray(row.history) ? row.history : [])
        .sort((a, b) => Number(b?.quoteVersion || 0) - Number(a?.quoteVersion || 0))
        .map((entry) => `${safeText(entry.quoteNumber, row.quoteNumber)} - V${safeText(entry.quoteVersion, 1)} - ${statusLabel(entry.status, entry)} - ${formatMoneyFr(entry?.totals?.totalTtc || 0)} - ${formatDateFr(entry.updatedAt || entry.createdAt)}`);
      window.alert(lines.length ? lines.join("\n") : "Aucun historique disponible.");
    }));

    tr.appendChild(actions);
    return tr;
  }

  function render() {
    clearElement(pageRoot);

    const shell = document.createElement("section");
    shell.className = "saved-quotes-workspace";

    const header = document.createElement("header");
    header.className = "saved-quotes-header";
    header.innerHTML = `
      <h2>DEVIS ENREGISTRES</h2>
      <p>Recherche, filtrage, ouverture, duplication, telechargement et liaison vers DP Mairie depuis les devis persistants backend.</p>
    `;

    const topActions = document.createElement("div");
    topActions.className = "saved-quotes-top-actions";
    topActions.appendChild(createActionButton("Actualiser", "secondary-action", loadRows));
    header.appendChild(topActions);

    const archiveCount = state.rows.filter((row) => row.archived).length;
    const activeCount = state.rows.length - archiveCount;
    const viewTabs = document.createElement("div");
    viewTabs.className = "saved-quotes-view-tabs";
    viewTabs.innerHTML = `
      <button type="button" id="saved-quotes-view-active" class="${state.filters.view !== "archived" ? "primary-action" : "secondary-action"}">Actifs (${activeCount})</button>
      <button type="button" id="saved-quotes-view-archived" class="${state.filters.view === "archived" ? "primary-action" : "secondary-action"}">Archives (${archiveCount})</button>
    `;
    header.appendChild(viewTabs);

    const quickSearch = document.createElement("div");
    quickSearch.className = "saved-quotes-quick-search";
    quickSearch.innerHTML = `
      <input id="saved-quotes-quick-search-input" type="search" placeholder="Rechercher un devis (numéro, client, projet, adresse)" value="${state.filters.query}">
      <button id="saved-quotes-quick-search-button" type="button" class="primary-action">Rechercher</button>
    `;
    header.appendChild(quickSearch);
    shell.appendChild(header);

    if (state.loading) {
      const loading = document.createElement("p");
      loading.className = "crm-warning-line";
      loading.textContent = "Chargement des devis enregistres...";
      shell.appendChild(loading);
      pageRoot.appendChild(shell);
      return;
    }

    if (state.error) {
      const error = document.createElement("p");
      error.className = "crm-warning-line";
      error.textContent = `Erreur: ${state.error}`;
      shell.appendChild(error);
      pageRoot.appendChild(shell);
      return;
    }

    if (state.info) {
      const info = document.createElement("p");
      info.className = "saved-quotes-info-line";
      info.textContent = state.info;
      shell.appendChild(info);
    }

    const indicators = computeIndicators(state.rows);
    const indicatorsGrid = document.createElement("div");
    indicatorsGrid.className = "saved-quotes-kpi-grid";
    indicatorsGrid.appendChild(buildIndicatorCard("Nombre total de devis", String(indicators.total)));
    indicatorsGrid.appendChild(buildIndicatorCard("Brouillons", String(indicators.drafts)));
    indicatorsGrid.appendChild(buildIndicatorCard("Valides", String(indicators.validated)));
    indicatorsGrid.appendChild(buildIndicatorCard("Signes", String(indicators.signed)));
    indicatorsGrid.appendChild(buildIndicatorCard("Refuses", String(indicators.rejected)));
    indicatorsGrid.appendChild(buildIndicatorCard("Utilises dans une DP", String(indicators.usedInDp)));
    indicatorsGrid.appendChild(buildIndicatorCard("Montant total TTC", formatMoneyFr(indicators.totalTtc)));
    shell.appendChild(indicatorsGrid);

    const filters = document.createElement("section");
    filters.className = "saved-quotes-filters";

    const years = Array.from(new Set(state.rows.map((row) => row.date ? new Date(row.date).getFullYear() : null).filter(Boolean))).sort((a, b) => b - a);

    filters.innerHTML = `
      <label class="saved-quotes-filter-search"><span>Recherche devis globale</span><input id="saved-quotes-filter-query" type="text" value="${state.filters.query}" placeholder="Numero, client, projet, adresse, statut..."></label>
      <label><span>Recherche client</span><input id="saved-quotes-filter-client" type="text" value="${state.filters.client}"></label>
      <label><span>Recherche numero de devis</span><input id="saved-quotes-filter-number" type="text" value="${state.filters.number}"></label>
      <label><span>Recherche adresse</span><input id="saved-quotes-filter-address" type="text" value="${state.filters.address}"></label>
      <label><span>Statut</span>
        <select id="saved-quotes-filter-status">
          <option value="all">Tous</option>
          <option value="Brouillon" ${state.filters.status === "Brouillon" ? "selected" : ""}>Brouillons</option>
          <option value="Valide" ${state.filters.status === "Valide" ? "selected" : ""}>Valides</option>
          <option value="Signe" ${state.filters.status === "Signe" ? "selected" : ""}>Signes</option>
          <option value="Refuse" ${state.filters.status === "Refuse" ? "selected" : ""}>Refuses</option>
        </select>
      </label>
      <label><span>Annee</span>
        <select id="saved-quotes-filter-year">
          <option value="all">Toutes</option>
          ${years.map((year) => `<option value="${year}" ${String(state.filters.year) === String(year) ? "selected" : ""}>${year}</option>`).join("")}
        </select>
      </label>
      <label><span>Puissance</span>
        <select id="saved-quotes-filter-power">
          <option value="all">Toutes</option>
          <option value="6" ${state.filters.power === "6" ? "selected" : ""}>6,00 kWc</option>
          <option value="9" ${state.filters.power === "9" ? "selected" : ""}>9,00 kWc</option>
        </select>
      </label>
      <label><span>Batterie</span>
        <select id="saved-quotes-filter-battery">
          <option value="all">Tous</option>
          <option value="with" ${state.filters.battery === "with" ? "selected" : ""}>Avec batterie</option>
          <option value="without" ${state.filters.battery === "without" ? "selected" : ""}>Sans batterie</option>
        </select>
      </label>
      <label><span>Liaison DP</span>
        <select id="saved-quotes-filter-dp-link">
          <option value="all">Tous</option>
          <option value="linked" ${state.filters.dpLink === "linked" ? "selected" : ""}>Lies a une DP</option>
          <option value="unlinked" ${state.filters.dpLink === "unlinked" ? "selected" : ""}>Non lies a une DP</option>
        </select>
      </label>
      <label class="saved-quotes-checkbox"><input id="saved-quotes-filter-validated-only" type="checkbox" ${state.filters.validatedOnly ? "checked" : ""}><span>Devis valides uniquement</span></label>
      <label class="saved-quotes-checkbox"><input id="saved-quotes-filter-include-drafts" type="checkbox" ${state.filters.includeDrafts ? "checked" : ""}><span>Afficher aussi les brouillons</span></label>
    `;

    shell.appendChild(filters);

    const tableWrap = document.createElement("div");
    tableWrap.className = "saved-quotes-table-wrap";
    const table = document.createElement("table");
    table.className = "saved-quotes-table";
    table.innerHTML = `
      <thead>
        <tr>
          <th>Numero</th>
          <th>Version</th>
          <th>Client</th>
          <th>Projet</th>
          <th>Adresse chantier</th>
          <th>Date</th>
          <th>Statut</th>
          <th>Montant HT</th>
          <th>TVA</th>
          <th>Montant TTC</th>
          <th>Puissance</th>
          <th>Panneaux</th>
          <th>Calepinage</th>
          ${state.filters.view === "archived" ? "<th>Motif archivage</th>" : ""}
          <th>Actions</th>
        </tr>
      </thead>
      <tbody></tbody>
    `;

    const tbody = table.querySelector("tbody");
    state.filteredRows.forEach((row) => {
      tbody.appendChild(buildTableRow(row));
    });

    if (!state.filteredRows.length) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = state.filters.view === "archived" ? 15 : 14;
      td.className = "saved-quotes-empty";
      td.textContent = state.filters.view === "archived"
        ? "Aucun dossier archive (PDF genere ou prospect converti) ne correspond aux filtres."
        : "Aucun devis ne correspond aux filtres.";
      tr.appendChild(td);
      tbody.appendChild(tr);
    }

    tableWrap.appendChild(table);
    shell.appendChild(tableWrap);
    pageRoot.appendChild(shell);

    const quickSearchInput = pageRoot.querySelector("#saved-quotes-quick-search-input");
    const runSearch = () => {
      setFilter("query", quickSearchInput?.value || "");
      loadRows();
    };
    pageRoot.querySelector("#saved-quotes-quick-search-button")?.addEventListener("click", runSearch);
    quickSearchInput?.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        runSearch();
      }
    });

    pageRoot.querySelector("#saved-quotes-filter-client")?.addEventListener("input", (event) => setFilter("client", event.target.value));
    pageRoot.querySelector("#saved-quotes-filter-query")?.addEventListener("input", (event) => {
      setFilter("query", event.target.value);
      const quickInput = pageRoot.querySelector("#saved-quotes-quick-search-input");
      if (quickInput && quickInput.value !== event.target.value) {
        quickInput.value = event.target.value;
      }
    });
    pageRoot.querySelector("#saved-quotes-filter-number")?.addEventListener("input", (event) => setFilter("number", event.target.value));
    pageRoot.querySelector("#saved-quotes-filter-address")?.addEventListener("input", (event) => setFilter("address", event.target.value));
    pageRoot.querySelector("#saved-quotes-filter-status")?.addEventListener("change", (event) => setFilter("status", event.target.value));
    pageRoot.querySelector("#saved-quotes-filter-year")?.addEventListener("change", (event) => setFilter("year", event.target.value));
    pageRoot.querySelector("#saved-quotes-filter-power")?.addEventListener("change", (event) => setFilter("power", event.target.value));
    pageRoot.querySelector("#saved-quotes-filter-battery")?.addEventListener("change", (event) => setFilter("battery", event.target.value));
    pageRoot.querySelector("#saved-quotes-filter-dp-link")?.addEventListener("change", (event) => setFilter("dpLink", event.target.value));
    pageRoot.querySelector("#saved-quotes-filter-validated-only")?.addEventListener("change", (event) => setFilter("validatedOnly", event.target.checked));
    pageRoot.querySelector("#saved-quotes-filter-include-drafts")?.addEventListener("change", (event) => setFilter("includeDrafts", event.target.checked));
    pageRoot.querySelector("#saved-quotes-view-active")?.addEventListener("click", () => {
      state.filters.view = "active";
      loadRows();
    });
    pageRoot.querySelector("#saved-quotes-view-archived")?.addEventListener("click", () => {
      state.filters.view = "archived";
      loadRows();
    });
  }

  return {
    mount() {
      loadRows();
    },
    refresh() {
      loadRows();
    }
  };
}
