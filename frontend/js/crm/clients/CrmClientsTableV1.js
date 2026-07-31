import { formatCurrencyCrmV1 } from "./CrmClientExportV1.js";

const DEFAULT_COLUMNS = {
  statut: true,
  reference: true,
  client: true,
  telephone: true,
  commune: true,
  departement: true,
  commercial: true,
  puissance: true,
  batterie: true,
  productionAnnuelle: true,
  montantDevisTtc: true,
  commandeWattuneed: true,
  materielRecu: true,
  pose: true,
  facture: true,
  paiement: true,
  sav: true,
  derniereActivite: true,
  actions: true
};

function safeNumber(value) {
  return Number(value || 0);
}

function normalizeText(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

function statusClass(status) {
  const normalized = normalizeText(status);
  if (normalized.includes("prospect")) return "crm-status-prospect";
  if (normalized.includes("etude")) return "crm-status-etude";
  if (normalized.includes("devis envoye")) return "crm-status-devis-envoye";
  if (normalized.includes("devis signe") || normalized.includes("signe")) return "crm-status-signe";
  if (normalized.includes("commande")) return "crm-status-commande";
  if (normalized.includes("materiel recu") || normalized.includes("livre")) return "crm-status-materiel";
  if (normalized.includes("pose")) return "crm-status-pose";
  if (normalized.includes("facture")) return "crm-status-facture";
  if (normalized.includes("paye") || normalized.includes("recu")) return "crm-status-paye";
  if (normalized.includes("sav")) return "crm-status-sav";
  return "";
}

function toLocalDateTime(value) {
  if (!value) return "-";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "-";
  return parsed.toLocaleString("fr-FR");
}

function toLocalDate(value) {
  if (!value) return "-";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return String(value);
  return parsed.toLocaleDateString("fr-FR");
}

function isMaterialReceived(row) {
  const normalized = normalizeText(row?.supplierOrderState || "");
  return normalized.includes("livre") || normalized.includes("recu") || normalized.includes("received");
}

function departmentLabel(row) {
  return String(row?.department || row?.postalCode || "").slice(0, 2) || "-";
}

function annualProductionLabel(row) {
  const production = safeNumber(row?.productionAnnualKwh || row?.annualProductionKwh || row?.profile?.annualConsumptionKwh || 0);
  if (!production) return "-";
  return `${Math.round(production).toLocaleString("fr-FR")} kWh`;
}

function poseLabel(row) {
  const date = toLocalDate(row?.installationDate);
  const installer = String(row?.installerName || "").trim();
  if (date === "-" && !installer) {
    return "A planifier";
  }
  return `${date}${installer ? ` | ${installer}` : ""}`;
}

function factureLabel(row) {
  const quote = safeNumber(row?.quoteAmountTtc || row?.quotationTotals?.ttc || 0);
  const remaining = safeNumber(row?.remainingToPay || 0);
  if (quote <= 0) return "Sans devis";
  if (remaining <= 0) return "Soldee";
  if (remaining < quote) return "Partielle";
  return "A facturer";
}

function paymentLabel(row) {
  return String(row?.paymentState || "En attente");
}

function savLabel(row) {
  return String(row?.savState || "Ouvert");
}

function referenceLabel(refs) {
  const valid = (refs || []).filter(Boolean);
  if (!valid.length) return "-";
  if (valid.length === 1) return valid[0];
  return `${valid[0]} + ${valid.length - 1}`;
}

export function calculateClientQuotationTotalsV1(quotations) {
  const validQuotations = (quotations || []).filter((quotation) => {
    const status = String(quotation.status || "").toLowerCase();
    return status !== "cancelled" && status !== "replaced";
  });

  const byReference = new Map();
  validQuotations.forEach((quotation) => {
    const reference = String(quotation.reference || quotation.quoteReference || quotation.id || "").trim();
    if (!reference) {
      byReference.set(`auto-${byReference.size}`, quotation);
      return;
    }
    const existing = byReference.get(reference);
    if (!existing) {
      byReference.set(reference, quotation);
      return;
    }
    const currentDate = new Date(quotation.updatedAt || quotation.date || 0).getTime();
    const previousDate = new Date(existing.updatedAt || existing.date || 0).getTime();
    if (currentDate >= previousDate) {
      byReference.set(reference, quotation);
    }
  });

  return Array.from(byReference.values()).reduce(
    (totals, quotation) => {
      totals.ht += safeNumber(quotation.totalHt);
      totals.vat += safeNumber(quotation.totalVat);
      totals.ttc += safeNumber(quotation.totalTtc);
      return totals;
    },
    { ht: 0, vat: 0, ttc: 0 }
  );
}

export function calculateClientSupplierTotalsV1(supplierOrders) {
  return (supplierOrders || [])
    .filter((order) => String(order.status || "").toLowerCase() !== "cancelled")
    .reduce(
      (totals, order) => {
        totals.ht += safeNumber(order.totals?.subtotalExclTax);
        totals.vat += safeNumber(order.totals?.taxAmount);
        totals.ttc += safeNumber(order.totals?.totalInclTax);
        return totals;
      },
      { ht: 0, vat: 0, ttc: 0 }
    );
}

export function buildClientVatBreakdownV1(quotations) {
  const breakdown = new Map();

  (quotations || []).forEach((quotation) => {
    const vatLines = quotation.vatBreakdown || [];
    vatLines.forEach((line) => {
      const rate = Number(line.rate || 0);
      const current = breakdown.get(rate) || { rate, baseHt: 0, vatAmount: 0, totalTtc: 0 };
      current.baseHt += safeNumber(line.baseHt);
      current.vatAmount += safeNumber(line.vatAmount);
      current.totalTtc += safeNumber(line.totalTtc);
      breakdown.set(rate, current);
    });
  });

  return Array.from(breakdown.values()).sort((a, b) => a.rate - b.rate);
}

export function buildClientEquipmentSummaryV1(supplierOrders) {
  const counters = { panneaux: 0, onduleurs: 0, batteries: 0, coffrets: 0, autres: 0 };
  (supplierOrders || []).forEach((order) => {
    (order.items || []).forEach((item) => {
      const probe = String(item.productName || "").toLowerCase();
      const quantity = safeNumber(item.quantity);
      if (probe.includes("panneau")) counters.panneaux += quantity;
      else if (probe.includes("onduleur")) counters.onduleurs += quantity;
      else if (probe.includes("batter")) counters.batteries += quantity;
      else if (probe.includes("coffret")) counters.coffrets += quantity;
      else counters.autres += quantity;
    });
  });

  const lines = [];
  if (counters.panneaux) lines.push(`${counters.panneaux} panneaux`);
  if (counters.onduleurs) lines.push(`${counters.onduleurs} onduleur`);
  if (counters.batteries) lines.push(`${counters.batteries} batterie`);
  if (counters.coffrets) lines.push(`${counters.coffrets} coffrets`);
  if (!lines.length) lines.push("Materiel non renseigne");
  return lines.join(" | ");
}

export function calculateClientGlobalStatusV1(client, quotations, supplierOrders) {
  if (client.projectCompleted) {
    return "Termine";
  }
  if ((supplierOrders || []).some((order) => String(order.status || "").toLowerCase() === "delivered")) {
    return "Livre";
  }
  if ((supplierOrders || []).some((order) => String(order.status || "").toLowerCase() === "shipped")) {
    return "Expedie";
  }
  if ((supplierOrders || []).length > 0) {
    return "Commande";
  }
  if ((quotations || []).some((quotation) => String(quotation.status || "").toLowerCase() === "signed")) {
    return "Devis signe";
  }
  if ((quotations || []).length > 0) {
    return "Devis en cours";
  }
  return "Prospect";
}

export function getLatestClientUpdateV1(client, quotations, supplierOrders, documents) {
  const values = [client.updatedAt]
    .concat((quotations || []).map((item) => item.updatedAt || item.date))
    .concat((supplierOrders || []).map((item) => item.updatedAt || item.orderDate))
    .concat((documents || []).map((item) => item.date));
  return values.filter(Boolean).sort().at(-1) || client.updatedAt || null;
}

export function aggregateCrmClientRowV1(client, quotations, supplierOrders, documents) {
  return {
    clientId: client.id,
    fullName: [client.firstName, client.lastName].filter(Boolean).join(" "),
    firstName: client.firstName || "",
    lastName: client.lastName || "",
    company: client.company || "",
    fullAddress: [client.address, client.postalCode, client.city].filter(Boolean).join(", "),
    address: client.address || "",
    postalCode: client.postalCode || "",
    city: client.city || "",
    email: client.email || "",
    phone: client.phone || "",
    quotationTotals: calculateClientQuotationTotalsV1(quotations),
    supplierTotals: calculateClientSupplierTotalsV1(supplierOrders),
    vatBreakdown: buildClientVatBreakdownV1(quotations),
    wattuneedReferences: (supplierOrders || [])
      .filter((order) => String(order.supplier || "").toLowerCase() === "wattuneed")
      .map((order) => order.supplierOrderReference),
    equipmentSummary: buildClientEquipmentSummaryV1(supplierOrders),
    documentCount: (documents || []).length,
    status: calculateClientGlobalStatusV1(client, quotations, supplierOrders),
    updatedAt: getLatestClientUpdateV1(client, quotations, supplierOrders, documents),
    quotations,
    supplierOrders,
    documents,
    clientReference: client.clientReference || client.reference || "",
    responsible: client.responsible || "",
    marginHt: calculateClientQuotationTotalsV1(quotations).ht - calculateClientSupplierTotalsV1(supplierOrders).ht
  };
}

function createVatLabel(vatBreakdown, fallbackValue) {
  if (!Array.isArray(vatBreakdown) || !vatBreakdown.length) {
    return formatCurrencyCrmV1(fallbackValue);
  }
  return vatBreakdown.map((line) => `${line.rate} %: ${formatCurrencyCrmV1(line.vatAmount)}`).join(" | ");
}

function statusBadge(value) {
  const span = document.createElement("span");
  span.className = `crm-client-status-badge-v1 ${statusClass(value)}`.trim();
  span.textContent = value || "Prospect";
  return span;
}

export function loadColumnConfigV1(storageKey = "crm-clients-columns-v1") {
  try {
    const parsed = JSON.parse(localStorage.getItem(storageKey) || "{}");
    return { ...DEFAULT_COLUMNS, ...parsed };
  } catch {
    return { ...DEFAULT_COLUMNS };
  }
}

export function saveColumnConfigV1(config, storageKey = "crm-clients-columns-v1") {
  localStorage.setItem(storageKey, JSON.stringify(config));
}

export function renderCrmClientsTableV1(container, rows, columnsConfig, actions) {
  const viewState = actions?.viewState || {};
  const wrapper = document.createElement("div");
  wrapper.className = "crm-clients-table-wrapper-v1";
  wrapper.dataset.role = "crm-virtual-table";

  const table = document.createElement("table");
  table.className = "crm-clients-table-v1";

  const headers = [
    { key: "status", label: "Statut", visible: columnsConfig.statut, sortable: true },
    { key: "clientReference", label: "Reference SCTD", visible: columnsConfig.reference, sortable: true },
    { key: "fullName", label: "Client", visible: columnsConfig.client, sortable: true },
    { key: "phone", label: "Telephone", visible: columnsConfig.telephone, sortable: true },
    { key: "city", label: "Commune", visible: columnsConfig.commune, sortable: true },
    { key: "department", label: "Departement", visible: columnsConfig.departement, sortable: true },
    { key: "responsible", label: "Commercial", visible: columnsConfig.commercial, sortable: true },
    { key: "installationPowerKwc", label: "Puissance", visible: columnsConfig.puissance, sortable: true },
    { key: "batteryLabel", label: "Batterie", visible: columnsConfig.batterie, sortable: true },
    { key: "annualProductionKwh", label: "Production annuelle", visible: columnsConfig.productionAnnuelle, sortable: true },
    { key: "quoteAmountTtc", label: "Montant devis TTC", visible: columnsConfig.montantDevisTtc, sortable: true },
    { key: "wattuneedOrderReference", label: "Commande Wattuneed", visible: columnsConfig.commandeWattuneed, sortable: true },
    { key: "materialReceived", label: "Materiel recu", visible: columnsConfig.materielRecu, sortable: true },
    { key: "installationDate", label: "Pose", visible: columnsConfig.pose, sortable: true },
    { key: "invoiceState", label: "Facture", visible: columnsConfig.facture, sortable: true },
    { key: "paymentState", label: "Paiement", visible: columnsConfig.paiement, sortable: true },
    { key: "savState", label: "SAV", visible: columnsConfig.sav, sortable: true },
    { key: "updatedAt", label: "Derniere activite", visible: columnsConfig.derniereActivite, sortable: true },
    { key: "actions", label: "Actions", visible: columnsConfig.actions, sortable: false }
  ];
  const headerByKey = Object.fromEntries(headers.map((item) => [item.key, item]));
  const preferredOrder = Array.isArray(viewState.columnOrder) ? viewState.columnOrder : [];
  const orderedHeaders = preferredOrder
    .map((key) => headerByKey[key])
    .filter(Boolean)
    .concat(headers.filter((item) => !preferredOrder.includes(item.key)));
  const visibleHeaders = orderedHeaders.filter((item) => item.visible);

  const thead = document.createElement("thead");
  const hRow = document.createElement("tr");
  let draggedHeaderKey = "";
  visibleHeaders.forEach((header) => {
    const th = document.createElement("th");
    th.dataset.columnKey = header.key;
    th.draggable = true;
    const storedWidth = Number(viewState.columnWidths?.[header.key] || 0);
    if (storedWidth > 80) {
      th.style.width = `${storedWidth}px`;
      th.style.minWidth = `${storedWidth}px`;
    }
    th.addEventListener("dragstart", () => {
      draggedHeaderKey = header.key;
    });
    th.addEventListener("dragover", (event) => {
      event.preventDefault();
    });
    th.addEventListener("drop", (event) => {
      event.preventDefault();
      const targetKey = header.key;
      if (!draggedHeaderKey || draggedHeaderKey === targetKey) return;
      const currentOrder = visibleHeaders.map((item) => item.key);
      const from = currentOrder.indexOf(draggedHeaderKey);
      const to = currentOrder.indexOf(targetKey);
      if (from < 0 || to < 0) return;
      currentOrder.splice(to, 0, currentOrder.splice(from, 1)[0]);
      actions.onColumnOrderChange?.(currentOrder);
    });

    if (header.sortable) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "crm-table-sort-button-v1";
      const active = viewState.sortBy === header.key;
      const arrow = active ? (viewState.sortDir === "asc" ? "▲" : "▼") : "↕";
      button.textContent = `${header.label} ${arrow}`;
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        actions.updateSortFromHeader?.(header.key);
      });
      th.appendChild(button);
    } else {
      th.textContent = header.label;
    }

    const resizer = document.createElement("span");
    resizer.className = "crm-column-resizer-v3";
    let startX = 0;
    let startWidth = 0;
    const onMove = (event) => {
      const nextWidth = Math.max(90, startWidth + (event.clientX - startX));
      th.style.width = `${nextWidth}px`;
      th.style.minWidth = `${nextWidth}px`;
      actions.onColumnWidthChange?.(header.key, nextWidth);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    resizer.addEventListener("mousedown", (event) => {
      event.preventDefault();
      startX = event.clientX;
      startWidth = th.getBoundingClientRect().width;
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    });
    th.appendChild(resizer);

    hRow.appendChild(th);
  });
  thead.appendChild(hRow);
  table.appendChild(thead);

  const tbody = document.createElement("tbody");
  table.appendChild(tbody);
  wrapper.appendChild(table);
  container.appendChild(wrapper);

  const rowHeight = 52;
  const overscan = 10;

  let contextMenu = null;

  function closeContextMenu() {
    if (contextMenu && contextMenu.parentNode) {
      contextMenu.parentNode.removeChild(contextMenu);
    }
    contextMenu = null;
  }

  function openContextMenu(event, row) {
    closeContextMenu();
    const menu = document.createElement("div");
    menu.className = "crm-row-context-menu-v3";
    const items = [
      ["Ouvrir", () => actions.openFolder(row.clientId)],
      ["Modifier", () => actions.editClient(row.clientId)],
      ["PDF", () => actions.exportClientPdf(row.clientId)],
      ["Creer facture", () => actions.openBilling(row.clientId)],
      ["Creer dossier poseur", () => actions.createInstallerDossier?.(row.clientId)],
      ["Creer commande", () => actions.openOrders(row.clientId)],
      ["Planifier pose", () => actions.openPlanning(row.clientId)],
      ["Creer ticket SAV", () => actions.createTicketSav?.(row.clientId)]
    ];
    items.forEach(([label, handler]) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.addEventListener("click", () => {
        closeContextMenu();
        handler();
      });
      menu.appendChild(button);
    });
    menu.style.left = `${event.clientX}px`;
    menu.style.top = `${event.clientY}px`;
    document.body.appendChild(menu);
    contextMenu = menu;
  }

  function buildRow(row) {
    const tr = document.createElement("tr");
    tr.className = row.clientId && row.clientId === viewState.selectedClientId ? "crm-row-active-v1" : "";

    const addCell = (text, cls = "") => {
      const td = document.createElement("td");
      if (cls) td.className = cls;
      td.textContent = text;
      tr.appendChild(td);
      return td;
    };

    visibleHeaders.forEach((header) => {
      if (header.key === "status") {
        const td = document.createElement("td");
        td.appendChild(statusBadge(row.status));
        tr.appendChild(td);
        return;
      }
      if (header.key === "clientReference") {
        addCell(row.clientReference || row.dossierReference || "-");
        return;
      }
      if (header.key === "fullName") {
        addCell(row.fullName || row.company || "Client a identifier");
        return;
      }
      if (header.key === "phone") {
        addCell(row.phone || "-");
        return;
      }
      if (header.key === "city") {
        addCell(row.city || "-");
        return;
      }
      if (header.key === "department") {
        addCell(departmentLabel(row));
        return;
      }
      if (header.key === "responsible") {
        addCell(row.responsible || row.profile?.salesOwner || "-");
        return;
      }
      if (header.key === "installationPowerKwc") {
        const value = safeNumber(row.installationPowerKwc);
        addCell(value > 0 ? `${value.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} kWc` : "-", "crm-money-v1");
        return;
      }
      if (header.key === "batteryLabel") {
        addCell(row.batteryLabel || "Sans batterie");
        return;
      }
      if (header.key === "annualProductionKwh") {
        addCell(annualProductionLabel(row), "crm-money-v1");
        return;
      }
      if (header.key === "quoteAmountTtc") {
        addCell(formatCurrencyCrmV1(row.quoteAmountTtc || row.quotationTotals?.ttc || 0), "crm-money-v1");
        return;
      }
      if (header.key === "wattuneedOrderReference") {
        addCell(row.wattuneedOrderReference || referenceLabel(row.wattuneedReferences));
        return;
      }
      if (header.key === "materialReceived") {
        addCell(isMaterialReceived(row) ? "Oui" : "Non");
        return;
      }
      if (header.key === "installationDate") {
        addCell(poseLabel(row));
        return;
      }
      if (header.key === "invoiceState") {
        addCell(factureLabel(row));
        return;
      }
      if (header.key === "paymentState") {
        addCell(paymentLabel(row));
        return;
      }
      if (header.key === "savState") {
        addCell(savLabel(row));
        return;
      }
      if (header.key === "updatedAt") {
        addCell(toLocalDateTime(row.updatedAt));
        return;
      }
      if (header.key === "actions") {
        const actionTd = document.createElement("td");
        actionTd.className = "crm-client-actions-v1";
        [
          ["Ouvrir", () => actions.openFolder(row.clientId)],
          ["Modifier", () => actions.editClient(row.clientId)],
          ["PDF", () => actions.exportClientPdf(row.clientId)],
          ["Commande", () => actions.openOrders(row.clientId)],
          ["Facture", () => actions.openBilling(row.clientId)],
          ["Paiement", () => actions.openPayments(row.clientId)],
          ["Planning", () => actions.openPlanning(row.clientId)],
          ["SAV", () => actions.openSav(row.clientId)]
        ].forEach(([label, handler]) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "secondary-action";
          btn.textContent = label;
          btn.addEventListener("click", (event) => {
            event.stopPropagation();
            handler();
          });
          actionTd.appendChild(btn);
        });
        tr.appendChild(actionTd);
      }
    });

    tr.addEventListener("click", () => actions.selectRow?.(row));
    tr.addEventListener("dblclick", () => actions.openFolder(row.clientId));
    tr.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      openContextMenu(event, row);
    });
    return tr;
  }

  function paintRows() {
    const scrollTop = wrapper.scrollTop;
    const viewportHeight = wrapper.clientHeight || 640;
    const startIndex = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
    const visibleCount = Math.ceil(viewportHeight / rowHeight) + overscan * 2;
    const endIndex = Math.min(rows.length, startIndex + visibleCount);

    tbody.textContent = "";
    const topSpacerHeight = startIndex * rowHeight;
    if (topSpacerHeight > 0) {
      const spacerTop = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = visibleHeaders.length;
      td.style.height = `${topSpacerHeight}px`;
      td.style.padding = "0";
      td.style.border = "0";
      spacerTop.appendChild(td);
      tbody.appendChild(spacerTop);
    }

    for (let index = startIndex; index < endIndex; index += 1) {
      tbody.appendChild(buildRow(rows[index]));
    }

    const bottomSpacerHeight = Math.max(0, (rows.length - endIndex) * rowHeight);
    if (bottomSpacerHeight > 0) {
      const spacerBottom = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = visibleHeaders.length;
      td.style.height = `${bottomSpacerHeight}px`;
      td.style.padding = "0";
      td.style.border = "0";
      spacerBottom.appendChild(td);
      tbody.appendChild(spacerBottom);
    }

    const nearBottom = wrapper.scrollTop + wrapper.clientHeight >= wrapper.scrollHeight - rowHeight * 4;
    if (nearBottom) {
      actions.loadMore?.();
    }
  }

  wrapper.addEventListener("scroll", paintRows);
  wrapper.addEventListener("click", closeContextMenu);
  window.addEventListener("scroll", closeContextMenu, { once: true });
  paintRows();
}
