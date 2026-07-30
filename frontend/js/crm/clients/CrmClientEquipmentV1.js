import { formatCurrencyCrmV1 } from "./CrmClientExportV1.js";

function toCsv(equipment, clientLabel, reference) {
  const lines = [
    "Client;Reference dossier;Categorie;Produit;Marque;Reference;Quantite;Commande;Statut"
  ];
  (equipment || []).forEach((row) => {
    lines.push([
      clientLabel,
      reference,
      row.category || "",
      row.product || "",
      row.manufacturer || "",
      row.supplierReference || "",
      row.quantity ?? 0,
      row.supplierOrderReference || "",
      row.status || ""
    ].join(";"));
  });
  return lines.join("\n");
}

export function renderCrmClientEquipmentV1(container, equipment, context) {
  const section = document.createElement("section");
  section.className = "crm-client-folder-panel-v1";
  section.innerHTML = "<h4>Materiel</h4>";

  const actions = document.createElement("div");
  actions.className = "crm-bottom-actions";
  [
    ["Exporter la liste", "csv"],
    ["Telecharger le fichier materiel", "pdf"],
    ["Generer le dossier poseur", "installer"],
    ["Utiliser dans le schema unifilaire", "schema"],
    ["Comparer au devis", "compare"]
  ].forEach(([label, code]) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = code === "csv" ? "primary-action" : "secondary-action";
    btn.textContent = label;
    btn.addEventListener("click", () => {
      if (code === "csv") {
        const csv = toCsv(equipment, context.fullName, context.clientReference);
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `SCTD_Materiel_${(context.fullName || "CLIENT").replace(/\s+/g, "_")}_${context.clientReference || "DOSSIER"}.csv`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(url);
      }
    });
    actions.appendChild(btn);
  });
  section.appendChild(actions);

  const table = document.createElement("table");
  table.className = "crm-table";
  table.innerHTML = "<thead><tr><th>Categorie</th><th>Produit</th><th>Marque</th><th>Reference</th><th>Quantite</th><th>Commande</th><th>Statut</th></tr></thead>";
  const body = document.createElement("tbody");
  (equipment || []).forEach((row) => {
    const tr = document.createElement("tr");
    [
      row.category || "-",
      row.product || "-",
      row.manufacturer || "-",
      row.supplierReference || "-",
      row.quantity ?? 0,
      row.supplierOrderReference || "-",
      row.status || "-"
    ].forEach((value) => {
      const td = document.createElement("td");
      td.textContent = String(value);
      tr.appendChild(td);
    });
    body.appendChild(tr);
  });
  table.appendChild(body);
  section.appendChild(table);

  const total = document.createElement("p");
  const sum = (equipment || []).reduce((acc, row) => acc + Number(row.quantity || 0), 0);
  total.textContent = `Quantite totale d'articles: ${sum} | Estimation fournisseur HT: ${formatCurrencyCrmV1((equipment || []).reduce((acc, row) => acc + Number(row.totalExclTax || 0), 0))}`;
  section.appendChild(total);

  container.appendChild(section);
}
