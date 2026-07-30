import { formatCurrencyCrmV1 } from "./CrmClientExportV1.js";

const DEFAULT_COLUMNS = {
  address: true,
  email: true,
  phone: true,
  quotation: true,
  vat: true,
  wattuneedRef: true,
  wattuneedAmount: true,
  material: true,
  status: true,
  updatedAt: true,
  documents: true
};

function safeNumber(value) {
  return Number(value || 0);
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

function referenceLabel(refs) {
  const valid = (refs || []).filter(Boolean);
  if (!valid.length) return "-";
  if (valid.length === 1) return valid[0];
  return `${valid[0]} + ${valid.length - 1} autres`;
}

function statusBadge(value) {
  const span = document.createElement("span");
  span.className = "crm-client-status-badge-v1";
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
  const wrapper = document.createElement("div");
  wrapper.className = "crm-clients-table-wrapper-v1";

  const table = document.createElement("table");
  table.className = "crm-clients-table-v1";

  const headers = [
    ["Nom", true],
    ["Prenom", true],
    ["Societe", true],
    ["Adresse", columnsConfig.address],
    ["Code postal", columnsConfig.address],
    ["Ville", columnsConfig.address],
    ["E-mail", columnsConfig.email],
    ["Telephone", columnsConfig.phone],
    ["Montant devis TTC", columnsConfig.quotation],
    ["TVA", columnsConfig.vat],
    ["Ref. Wattuneed", columnsConfig.wattuneedRef],
    ["Montant Wattuneed", columnsConfig.wattuneedAmount],
    ["Materiel", columnsConfig.material],
    ["Statut", columnsConfig.status],
    ["Derniere mise a jour", columnsConfig.updatedAt],
    ["Documents", columnsConfig.documents],
    ["Actions", true]
  ];

  const thead = document.createElement("thead");
  const hRow = document.createElement("tr");
  headers.forEach(([label, visible]) => {
    if (!visible) return;
    const th = document.createElement("th");
    th.textContent = label;
    hRow.appendChild(th);
  });
  thead.appendChild(hRow);
  table.appendChild(thead);

  const tbody = document.createElement("tbody");

  rows.forEach((row) => {
    const tr = document.createElement("tr");

    const addCell = (text, cls = "") => {
      const td = document.createElement("td");
      if (cls) td.className = cls;
      td.textContent = text;
      tr.appendChild(td);
      return td;
    };

    const displayName = row.fullName || "Client a identifier";
    addCell(displayName);
    addCell(row.firstName || "-");
    addCell(row.company || "-");
    if (columnsConfig.address) addCell(row.address || "-");
    if (columnsConfig.address) addCell(row.postalCode || "-");
    if (columnsConfig.address) addCell(row.city || "-");
    if (columnsConfig.email) addCell(row.email || "-");
    if (columnsConfig.phone) addCell(row.phone || "-");
    if (columnsConfig.quotation) addCell(formatCurrencyCrmV1(row.quotationTotals?.ttc || 0), "crm-money-v1");
    if (columnsConfig.vat) addCell(createVatLabel(row.vatBreakdown, row.quotationTotals?.vat || 0), "crm-money-v1");
    if (columnsConfig.wattuneedRef) addCell(referenceLabel(row.wattuneedReferences));
    if (columnsConfig.wattuneedAmount) addCell(formatCurrencyCrmV1(row.supplierTotals?.ttc || 0), "crm-money-v1");
    if (columnsConfig.material) addCell(row.equipmentSummary || "-");
    if (columnsConfig.status) {
      const td = document.createElement("td");
      td.appendChild(statusBadge(row.status));
      tr.appendChild(td);
    }
    if (columnsConfig.updatedAt) addCell(row.updatedAt ? new Date(row.updatedAt).toLocaleString("fr-FR") : "-");
    if (columnsConfig.documents) addCell(`${row.documentCount || 0} fichiers`);

    const actionTd = document.createElement("td");
    actionTd.className = "crm-client-actions-v1";
    [
      ["Ouvrir", () => actions.openFolder(row.clientId)],
      ["Modifier", () => actions.editClient(row.clientId)],
      ["Ouvrir ETUDE DEVIS", () => actions.openStudyQuote(row.clientId)],
      ["Voir devis signes", () => actions.viewSignedQuotes(row.clientId)],
      ["Voir sources Excel", () => actions.viewExcelSources(row.clientId)],
      ["Supprimer", () => actions.deleteClient(row.clientId, row.fullName || row.company || row.clientReference || row.clientId)],
      ["Plus", () => actions.more(row.clientId)]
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

    tr.addEventListener("click", () => actions.openFolder(row.clientId));
    tbody.appendChild(tr);
  });

  table.appendChild(tbody);
  wrapper.appendChild(table);
  container.appendChild(wrapper);
}
