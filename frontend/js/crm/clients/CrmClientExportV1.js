export function formatCurrencyCrmV1(value) {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR"
  }).format(Number(value || 0));
}

function escapeCsvCell(value) {
  const raw = String(value ?? "");
  if (/[";\n]/.test(raw)) {
    return `"${raw.replaceAll("\"", "\"\"")}"`;
  }
  return raw;
}

export function exportClientsCsvV1(rows) {
  const header = [
    "Nom",
    "Prenom",
    "Adresse",
    "Code postal",
    "Ville",
    "E-mail",
    "Telephone",
    "Montant devis HT",
    "TVA devis",
    "Montant devis TTC",
    "Reference Wattuneed",
    "Montant Wattuneed HT",
    "TVA Wattuneed",
    "Montant Wattuneed TTC",
    "Statut",
    "Materiel principal"
  ];

  const lines = [header.join(";")];
  rows.forEach((row) => {
    const references = Array.isArray(row.wattuneedReferences) ? row.wattuneedReferences.join(" | ") : "";
    lines.push(
      [
        row.lastName || "",
        row.firstName || "",
        row.address || "",
        row.postalCode || "",
        row.city || "",
        row.email || "",
        row.phone || "",
        Number(row.quotationTotals?.ht || 0).toFixed(2),
        Number(row.quotationTotals?.vat || 0).toFixed(2),
        Number(row.quotationTotals?.ttc || 0).toFixed(2),
        references,
        Number(row.supplierTotals?.ht || 0).toFixed(2),
        Number(row.supplierTotals?.vat || 0).toFixed(2),
        Number(row.supplierTotals?.ttc || 0).toFixed(2),
        row.status || "",
        row.equipmentSummary || ""
      ].map(escapeCsvCell).join(";")
    );
  });

  const csv = lines.join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `SCTD_CRM_CLIENTS_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function exportClientsPdfPlaceholderV1() {
  window.print();
}

export function exportClientsXlsxPlaceholderV1() {
  throw new Error("Export XLSX non disponible dans cette version.");
}
