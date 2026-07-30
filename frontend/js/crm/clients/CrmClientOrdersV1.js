import { formatCurrencyCrmV1 } from "./CrmClientExportV1.js";

export function renderCrmClientOrdersV1(container, supplierOrders) {
  const section = document.createElement("section");
  section.className = "crm-client-folder-panel-v1";
  section.innerHTML = "<h4>Commandes fournisseur</h4>";

  const table = document.createElement("table");
  table.className = "crm-table crm-client-orders-table-v1";
  table.innerHTML = "<thead><tr><th>Fournisseur</th><th>Reference</th><th>Date</th><th>Statut</th><th>HT</th><th>TVA</th><th>TTC</th><th>Documents</th><th>Actions</th></tr></thead>";
  const tbody = document.createElement("tbody");

  (supplierOrders || []).forEach((order) => {
    const row = document.createElement("tr");
    const refs = Array.isArray(order.documents) ? order.documents.length : 0;
    [
      order.supplier || "wattuneed",
      order.supplierOrderReference || "-",
      order.orderDate ? new Date(order.orderDate).toLocaleDateString("fr-FR") : "-",
      order.status || "-",
      formatCurrencyCrmV1(order.totals?.subtotalExclTax || 0),
      formatCurrencyCrmV1(order.totals?.taxAmount || 0),
      formatCurrencyCrmV1(order.totals?.totalInclTax || 0),
      `${refs} doc(s)`,
      "Ouvrir"
    ].forEach((value) => {
      const td = document.createElement("td");
      td.textContent = String(value);
      row.appendChild(td);
    });
    tbody.appendChild(row);

    const detailsRow = document.createElement("tr");
    const detailsTd = document.createElement("td");
    detailsTd.colSpan = 9;
    detailsTd.className = "crm-client-order-details-v1";

    const details = document.createElement("details");
    details.innerHTML = `<summary>Detail commande Wattuneed ${order.supplierOrderReference || ""}</summary>`;

    const info = document.createElement("p");
    info.textContent = `HT ${formatCurrencyCrmV1(order.totals?.subtotalExclTax || 0)} | TVA ${formatCurrencyCrmV1(order.totals?.taxAmount || 0)} | TTC ${formatCurrencyCrmV1(order.totals?.totalInclTax || 0)}`;
    details.appendChild(info);

    const itemTable = document.createElement("table");
    itemTable.className = "crm-table";
    itemTable.innerHTML = "<thead><tr><th>Designation</th><th>Marque</th><th>Reference</th><th>Quantite</th><th>Prix unitaire HT</th><th>Total HT</th></tr></thead>";
    const itemBody = document.createElement("tbody");
    (order.items || []).forEach((item) => {
      const tr = document.createElement("tr");
      [
        item.productName || "-",
        item.manufacturer || "-",
        item.supplierReference || "-",
        item.quantity ?? 0,
        formatCurrencyCrmV1(item.unitPriceExclTax || 0),
        formatCurrencyCrmV1(item.totalExclTax || 0)
      ].forEach((value) => {
        const td = document.createElement("td");
        td.textContent = String(value);
        tr.appendChild(td);
      });
      itemBody.appendChild(tr);
    });
    itemTable.appendChild(itemBody);
    details.appendChild(itemTable);

    detailsTd.appendChild(details);
    detailsRow.appendChild(detailsTd);
    tbody.appendChild(detailsRow);
  });

  table.appendChild(tbody);
  section.appendChild(table);
  container.appendChild(section);
}
