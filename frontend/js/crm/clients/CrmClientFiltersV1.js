function option(label, value) {
  const opt = document.createElement("option");
  opt.textContent = label;
  opt.value = value;
  return opt;
}

function emitInstant(handler, value) {
  if (typeof handler === "function") {
    handler(value);
  }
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
    { key: "importQuotes", label: "Importer devis" },
    { key: "importWattuneedOrders", label: "Importer commande Wattuneed" },
    { key: "importExcel", label: "Importer Excel" },
    { key: "createInvoice", label: "Creer facture" },
    { key: "createPlanning", label: "Creer planning" },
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

  const searchName = document.createElement("input");
  searchName.type = "search";
  searchName.className = "crm-search-input";
  searchName.placeholder = "Nom client";
  searchName.value = state.searchName || "";
  searchName.addEventListener("input", () => emitInstant(actions.updateSearchName, searchName.value));
  filters.appendChild(searchName);

  const searchPhone = document.createElement("input");
  searchPhone.type = "search";
  searchPhone.className = "crm-search-input";
  searchPhone.placeholder = "Telephone";
  searchPhone.value = state.searchPhone || "";
  searchPhone.addEventListener("input", () => emitInstant(actions.updateSearchPhone, searchPhone.value));
  filters.appendChild(searchPhone);

  const searchAddress = document.createElement("input");
  searchAddress.type = "search";
  searchAddress.className = "crm-search-input";
  searchAddress.placeholder = "Adresse";
  searchAddress.value = state.searchAddress || "";
  searchAddress.addEventListener("input", () => emitInstant(actions.updateSearchAddress, searchAddress.value));
  filters.appendChild(searchAddress);

  const searchReference = document.createElement("input");
  searchReference.type = "search";
  searchReference.className = "crm-search-input";
  searchReference.placeholder = "Reference SCTD";
  searchReference.value = state.searchReference || "";
  searchReference.addEventListener("input", () => emitInstant(actions.updateSearchReference, searchReference.value));
  filters.appendChild(searchReference);

  const searchWattuneedRef = document.createElement("input");
  searchWattuneedRef.type = "search";
  searchWattuneedRef.className = "crm-search-input";
  searchWattuneedRef.placeholder = "Reference Wattuneed";
  searchWattuneedRef.value = state.searchWattuneedRef || "";
  searchWattuneedRef.addEventListener("input", () => emitInstant(actions.updateSearchWattuneedRef, searchWattuneedRef.value));
  filters.appendChild(searchWattuneedRef);

  const searchEmail = document.createElement("input");
  searchEmail.type = "search";
  searchEmail.className = "crm-search-input";
  searchEmail.placeholder = "Email";
  searchEmail.value = state.searchEmail || "";
  searchEmail.addEventListener("input", () => emitInstant(actions.updateSearchEmail, searchEmail.value));
  filters.appendChild(searchEmail);

  const statusQuickFilter = document.createElement("select");
  statusQuickFilter.className = "crm-search-input";
  [
    ["Tous", ""],
    ["Prospects", "prospects"],
    ["Etudes", "etudes"],
    ["Signes", "signes"],
    ["Commandes", "commandes"],
    ["Poses", "poses"],
    ["Paiements", "paiements"],
    ["SAV", "sav"]
  ].forEach(([label, value]) => statusQuickFilter.appendChild(option(label, value)));
  statusQuickFilter.value = state.statusQuickFilter || "";
  statusQuickFilter.addEventListener("change", () => actions.updateStatusQuickFilter(statusQuickFilter.value));
  filters.appendChild(statusQuickFilter);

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
    "Termine",
    "SAV ouvert"
  ].forEach((item) => statusSelect.appendChild(option(item, item)));
  statusSelect.value = state.statusFilter || "";
  statusSelect.addEventListener("change", () => actions.updateStatus(statusSelect.value));
  filters.appendChild(statusSelect);

  const department = document.createElement("input");
  department.type = "text";
  department.className = "crm-search-input";
  department.placeholder = "Departement (ex: 75)";
  department.value = state.department || "";
  department.addEventListener("input", () => emitInstant(actions.updateDepartment, department.value));
  filters.appendChild(department);

  const city = document.createElement("input");
  city.type = "text";
  city.className = "crm-search-input";
  city.placeholder = "Commune";
  city.value = state.city || "";
  city.addEventListener("input", () => emitInstant(actions.updateCity, city.value));
  filters.appendChild(city);

  const commercial = document.createElement("input");
  commercial.type = "text";
  commercial.className = "crm-search-input";
  commercial.placeholder = "Commercial";
  commercial.value = state.commercial || "";
  commercial.addEventListener("input", () => emitInstant(actions.updateCommercial, commercial.value));
  filters.appendChild(commercial);

  const poseur = document.createElement("input");
  poseur.type = "text";
  poseur.className = "crm-search-input";
  poseur.placeholder = "Poseur";
  poseur.value = state.poseur || "";
  poseur.addEventListener("input", () => emitInstant(actions.updatePoseur, poseur.value));
  filters.appendChild(poseur);

  const minPower = document.createElement("input");
  minPower.type = "number";
  minPower.step = "0.1";
  minPower.className = "crm-search-input";
  minPower.placeholder = "Puissance min (kWc)";
  minPower.value = state.minPowerKwc ?? "";
  minPower.addEventListener("input", () => emitInstant(actions.updateMinPower, minPower.value));
  filters.appendChild(minPower);

  const maxPower = document.createElement("input");
  maxPower.type = "number";
  maxPower.step = "0.1";
  maxPower.className = "crm-search-input";
  maxPower.placeholder = "Puissance max (kWc)";
  maxPower.value = state.maxPowerKwc ?? "";
  maxPower.addEventListener("input", () => emitInstant(actions.updateMaxPower, maxPower.value));
  filters.appendChild(maxPower);

  const paymentState = document.createElement("select");
  paymentState.className = "crm-search-input";
  [
    ["Paiement: tous", ""],
    ["A demander", "À demander"],
    ["En attente", "En attente"],
    ["Partiel", "Partiel"],
    ["Recu", "Reçu"],
    ["Refuse", "Refusé"],
    ["Rembourse", "Remboursé"]
  ].forEach(([label, value]) => paymentState.appendChild(option(label, value)));
  paymentState.value = state.paymentStateFilter || "";
  paymentState.addEventListener("change", () => actions.updatePaymentState(paymentState.value));
  filters.appendChild(paymentState);

  const dateFrom = document.createElement("input");
  dateFrom.type = "date";
  dateFrom.className = "crm-search-input";
  dateFrom.value = state.installationDateFrom || "";
  dateFrom.addEventListener("change", () => emitInstant(actions.updateDateFrom, dateFrom.value));
  filters.appendChild(dateFrom);

  const dateTo = document.createElement("input");
  dateTo.type = "date";
  dateTo.className = "crm-search-input";
  dateTo.value = state.installationDateTo || "";
  dateTo.addEventListener("change", () => emitInstant(actions.updateDateTo, dateTo.value));
  filters.appendChild(dateTo);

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
    ["status:asc", "Statut"],
    ["installationPowerKwc:desc", "Puissance"],
    ["remainingToPay:desc", "Reste a payer"],
    ["installationDate:asc", "Date pose"],
    ["name:asc", "Nom"],
    ["city:asc", "Ville"],
    ["quotationTtc:desc", "Montant devis"],
    ["supplierTtc:desc", "Montant Wattuneed"],
    ["vat:desc", "TVA"],
    ["orderDate:desc", "Date commande"]
  ].forEach(([value, label]) => sort.appendChild(option(label, value)));
  sort.value = `${state.sortBy || "updatedAt"}:${state.sortDir || "desc"}`;
  sort.addEventListener("change", () => {
    const [sortBy, sortDir] = String(sort.value || "updatedAt:desc").split(":");
    actions.updateSort(sortBy, sortDir);
  });
  filters.appendChild(sort);

  const clearFiltersBtn = document.createElement("button");
  clearFiltersBtn.type = "button";
  clearFiltersBtn.className = "secondary-action";
  clearFiltersBtn.textContent = "Reinitialiser filtres";
  clearFiltersBtn.addEventListener("click", () => actions.resetFilters());
  filters.appendChild(clearFiltersBtn);

  const counters = document.createElement("div");
  counters.className = "crm-clients-counters-v1";
  counters.innerHTML = `<span>${Number(state.total || 0)} client(s)</span><span>Derniere synchronisation: ${state.lastSyncAt || "-"}</span>`;
  filters.appendChild(counters);

  bar.appendChild(filters);
  container.appendChild(bar);
}
