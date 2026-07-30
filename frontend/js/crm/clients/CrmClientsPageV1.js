import { renderCrmClientFiltersV1 } from "./CrmClientFiltersV1.js";
import { renderCrmClientsTableV1, aggregateCrmClientRowV1, loadColumnConfigV1, saveColumnConfigV1 } from "./CrmClientsTableV1.js";
import { renderCrmClientFolderV1 } from "./CrmClientFolderV1.js";
import { exportClientsCsvV1, exportClientsPdfPlaceholderV1, exportClientsXlsxPlaceholderV1 } from "./CrmClientExportV1.js";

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
  const state = {
    page: 1,
    pageSize: 50,
    total: 0,
    rows: [],
    loading: false,
    folder: null,
    search: "",
    statusFilter: "",
    city: "",
    battery: "",
    sortBy: "updatedAt",
    sortDir: "desc",
    lastSyncAt: "-",
    message: "",
    error: false,
    columnsConfig: loadColumnConfigV1()
  };

  function setMessage(message, isError = false) {
    state.message = String(message || "");
    state.error = Boolean(isError);
  }

  async function fetchRows(options = {}) {
    const preserveMessage = options.preserveMessage === true;
    state.loading = true;
    render();
    try {
      const params = new URLSearchParams();
      params.set("page", String(state.page));
      params.set("page_size", String(state.pageSize));
      params.set("search", state.search || "");
      if (state.statusFilter) params.set("status_filter", state.statusFilter);
      if (state.city) params.set("city", state.city);
      if (state.battery === "with") params.set("with_battery", "true");
      if (state.battery === "without") params.set("with_battery", "false");
      params.set("sort_by", state.sortBy);
      params.set("sort_dir", state.sortDir);

      const payload = await options.crmApi(`/api/crm/clients/v1?${params.toString()}`);
      const rawRows = Array.isArray(payload.rows) ? payload.rows : [];

      const merged = rawRows.map((row) => {
        const quotations = Array.isArray(row.quotations) ? row.quotations : [];
        return aggregateCrmClientRowV1(
          {
            id: row.clientId,
            reference: row.clientReference,
            firstName: row.firstName,
            lastName: row.lastName,
            company: row.company,
            address: row.address,
            postalCode: row.postalCode,
            city: row.city,
            email: row.email,
            phone: row.phone,
            projectCompleted: false,
            updatedAt: row.updatedAt,
            responsible: row.responsible
          },
          quotations,
          row.supplierOrders || [],
          row.documents || []
        );
      });

      state.rows = merged.filter((row) => matchSearchV1(row, state.search));
      state.total = Number(payload.total || merged.length);
      state.lastSyncAt = payload.lastSyncAt ? new Date(payload.lastSyncAt).toLocaleString("fr-FR") : "-";
      if (!preserveMessage) {
        setMessage("");
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Erreur chargement clients CRM.", true);
    } finally {
      state.loading = false;
      render();
    }
  }

  async function openFolder(clientId) {
    state.loading = true;
    render();
    try {
      const payload = await options.crmApi(`/api/crm/clients/v1/${clientId}`);
      state.folder = payload;
      setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Erreur dossier client.", true);
    } finally {
      state.loading = false;
      render();
    }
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
          render();
        }
      });
      return;
    }

    renderCrmClientFiltersV1(container, state, {
      updateSearch(value) {
        state.search = value;
        state.page = 1;
        fetchRows();
      },
      updateStatus(value) {
        state.statusFilter = value;
        state.page = 1;
        fetchRows();
      },
      updateCity(value) {
        state.city = value;
        state.page = 1;
        fetchRows();
      },
      updateBattery(value) {
        state.battery = value;
        state.page = 1;
        fetchRows();
      },
      updateSort(sortBy, sortDir) {
        state.sortBy = sortBy;
        state.sortDir = sortDir;
        fetchRows();
      },
      newClient() {
        options.openStudyQuote?.();
      },
      async syncWattuneed() {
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
      importData() {
        setMessage("Import manuel a finaliser dans l'onglet Fournisseurs > Wattuneed.");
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

    renderCrmClientsTableV1(container, state.rows, state.columnsConfig, {
      openFolder,
      editClient() {
        options.openStudyQuote?.();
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

    const pagination = document.createElement("div");
    pagination.className = "crm-clients-pagination-v1";
    const totalPages = Math.max(1, Math.ceil(state.total / state.pageSize));
    const previous = document.createElement("button");
    previous.type = "button";
    previous.className = "secondary-action";
    previous.textContent = "Page precedente";
    previous.disabled = state.page <= 1 || state.loading;
    previous.addEventListener("click", () => {
      state.page = Math.max(1, state.page - 1);
      fetchRows();
    });

    const next = document.createElement("button");
    next.type = "button";
    next.className = "secondary-action";
    next.textContent = "Page suivante";
    next.disabled = state.page >= totalPages || state.loading;
    next.addEventListener("click", () => {
      state.page += 1;
      fetchRows();
    });

    const info = document.createElement("span");
    info.textContent = `Page ${state.page}/${totalPages} | ${state.total} client(s)`;
    pagination.appendChild(previous);
    pagination.appendChild(info);
    pagination.appendChild(next);
    container.appendChild(pagination);
  }

  return {
    mount() {
      fetchRows();
    },
    refresh() {
      fetchRows();
    }
  };
}
