function option(label, value) {
  const opt = document.createElement("option");
  opt.textContent = label;
  opt.value = value;
  return opt;
}

export function renderCrmClientFiltersV1(container, state, actions) {
  const bar = document.createElement("section");
  bar.className = "crm-clients-toolbar-v1";

  const titleWrap = document.createElement("div");
  titleWrap.className = "crm-clients-title-v1";
  titleWrap.innerHTML = "<h3>CLIENTS</h3><p>Retrouvez les coordonnees, devis, commandes fournisseur, materiel et documents de chaque client.</p>";
  bar.appendChild(titleWrap);

  const topActions = document.createElement("div");
  topActions.className = "crm-clients-actions-v1";

  [
    { key: "newClient", label: "Nouveau client" },
    { key: "syncWattuneed", label: "Synchroniser Wattuneed" },
    { key: "importData", label: "Importer" },
    { key: "exportData", label: "Exporter" },
    { key: "toggleColumns", label: "Colonnes" }
  ].forEach((item) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = item.key === "newClient" || item.key === "syncWattuneed" ? "primary-action" : "secondary-action";
    btn.textContent = item.label;
    btn.addEventListener("click", () => actions[item.key]?.());
    topActions.appendChild(btn);
  });

  bar.appendChild(topActions);

  const filters = document.createElement("div");
  filters.className = "crm-clients-filters-v1";

  const search = document.createElement("input");
  search.type = "search";
  search.className = "crm-search-input";
  search.placeholder = "Recherche clients, refs, materiel, ville, email, telephone...";
  search.value = state.search || "";
  search.addEventListener("input", () => actions.updateSearch(search.value));
  filters.appendChild(search);

  const statusSelect = document.createElement("select");
  statusSelect.className = "crm-search-input";
  statusSelect.appendChild(option("Tous les clients", ""));
  [
    "Prospect",
    "Devis en cours",
    "Devis signe",
    "Commande",
    "En preparation",
    "Expedie",
    "Livre",
    "Termine"
  ].forEach((item) => statusSelect.appendChild(option(item, item)));
  statusSelect.value = state.statusFilter || "";
  statusSelect.addEventListener("change", () => actions.updateStatus(statusSelect.value));
  filters.appendChild(statusSelect);

  const city = document.createElement("input");
  city.type = "text";
  city.className = "crm-search-input";
  city.placeholder = "Ville";
  city.value = state.city || "";
  city.addEventListener("input", () => actions.updateCity(city.value));
  filters.appendChild(city);

  const battery = document.createElement("select");
  battery.className = "crm-search-input";
  battery.appendChild(option("Batterie: tous", ""));
  battery.appendChild(option("Avec batterie", "with"));
  battery.appendChild(option("Sans batterie", "without"));
  battery.value = state.battery || "";
  battery.addEventListener("change", () => actions.updateBattery(battery.value));
  filters.appendChild(battery);

  const sort = document.createElement("select");
  sort.className = "crm-search-input";
  [
    ["updatedAt:desc", "Derniere mise a jour"],
    ["name:asc", "Nom"],
    ["city:asc", "Ville"],
    ["quotationTtc:desc", "Montant devis"],
    ["supplierTtc:desc", "Montant Wattuneed"],
    ["vat:desc", "TVA"],
    ["orderDate:desc", "Date commande"],
    ["status:asc", "Statut"]
  ].forEach(([value, label]) => sort.appendChild(option(label, value)));
  sort.value = `${state.sortBy || "updatedAt"}:${state.sortDir || "desc"}`;
  sort.addEventListener("change", () => {
    const [sortBy, sortDir] = String(sort.value || "updatedAt:desc").split(":");
    actions.updateSort(sortBy, sortDir);
  });
  filters.appendChild(sort);

  const counters = document.createElement("div");
  counters.className = "crm-clients-counters-v1";
  counters.innerHTML = `<span>${Number(state.total || 0)} client(s)</span><span>Derniere synchronisation: ${state.lastSyncAt || "-"}</span>`;
  filters.appendChild(counters);

  bar.appendChild(filters);
  container.appendChild(bar);
}
