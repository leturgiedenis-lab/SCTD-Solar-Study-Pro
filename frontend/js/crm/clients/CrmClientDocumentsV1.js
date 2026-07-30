export function renderCrmClientDocumentsV1(container, documents) {
  const section = document.createElement("section");
  section.className = "crm-client-folder-panel-v1";
  section.innerHTML = "<h4>Documents</h4>";

  const table = document.createElement("table");
  table.className = "crm-table";
  table.innerHTML = "<thead><tr><th>Document</th><th>Type</th><th>Date</th><th>Reference</th><th>Actions</th></tr></thead>";

  const body = document.createElement("tbody");
  (documents || []).forEach((doc) => {
    const tr = document.createElement("tr");
    const action = "Ouvrir | Telecharger | Renommer | Classer | Archiver";
    [
      doc.filename || "-",
      doc.documentType || "autre",
      doc.date ? new Date(doc.date).toLocaleDateString("fr-FR") : "-",
      doc.reference || "-",
      action
    ].forEach((value) => {
      const td = document.createElement("td");
      td.textContent = String(value);
      tr.appendChild(td);
    });
    body.appendChild(tr);
  });
  table.appendChild(body);
  section.appendChild(table);
  container.appendChild(section);
}
