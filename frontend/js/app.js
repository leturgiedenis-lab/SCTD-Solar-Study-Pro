"use strict";

const projectId = new URLSearchParams(window.location.search).get("project_id");
let project = null;
let savedGps = null;
const elements = {
  address: document.querySelector("#address-search"), client: document.querySelector("#project-client"), heading: document.querySelector("#project-heading"), siteAddress: document.querySelector("#site-address"), status: document.querySelector("#gps-status"), state: document.querySelector("#gps-state"), latitude: document.querySelector("#latitude"), longitude: document.querySelector("#longitude"), validationDate: document.querySelector("#validation-date"), marker: document.querySelector("#gps-marker"), mapEmpty: document.querySelector("#map-empty"), message: document.querySelector("#screen-message"), correct: document.querySelector("#correct-button"), validate: document.querySelector("#validate-button"), cancel: document.querySelector("#cancel-button")
};

function setMessage(message, isError = false) { elements.message.textContent = message; elements.message.classList.toggle("error", isError); }
function addressText(address) { return [address.ligne_principale, address.complement, address.code_postal, address.commune, address.pays].filter(Boolean).join(", ") || "Aucune adresse chantier n'est renseignée pour ce Projet."; }
function formatDate(value) { return value ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short" }).format(new Date(value)) : "--/--/---- --:--"; }
function statusLabel(status) { return { NON_RENSEIGNE: "NON RENSEIGNÉ", NON_VALIDE: "NON VALIDÉ", VALIDE: "VALIDÉ" }[status] || status; }

function renderProject() {
  const address = addressText(project.adresse_site); const gps = project.point_gps;
  savedGps = { latitude: gps.latitude, longitude: gps.longitude };
  elements.heading.textContent = project.reference; elements.client.textContent = `Client : ${project.client_nom} (${project.client_reference})`; elements.siteAddress.textContent = address; elements.address.value = address;
  elements.latitude.value = gps.latitude ?? ""; elements.longitude.value = gps.longitude ?? ""; elements.state.value = statusLabel(gps.statut); elements.validationDate.value = formatDate(gps.date_validation); elements.status.textContent = statusLabel(gps.statut);
  elements.status.className = `status-pill ${gps.statut === "VALIDE" ? "status-valid" : gps.statut === "NON_VALIDE" ? "status-pending" : "status-empty"}`; elements.marker.hidden = gps.latitude === null || gps.longitude === null; elements.mapEmpty.hidden = !elements.marker.hidden; elements.validate.disabled = gps.latitude === null || gps.longitude === null;
  setMessage(gps.statut === "VALIDE" ? "Le GPS officiel est validé." : gps.statut === "NON_VALIDE" ? "Le point doit être contrôlé puis validé explicitement." : "Aucun GPS officiel n'est renseigné pour ce Projet.");
}
function setGpsEditing(editing) { elements.latitude.readOnly = !editing; elements.longitude.readOnly = !editing; elements.latitude.classList.toggle("editable", editing); elements.longitude.classList.toggle("editable", editing); elements.correct.textContent = editing ? "Enregistrer la correction" : "Corriger"; }
async function loadProject() {
  if (!projectId) { setMessage("Ouvrez cet écran avec l'identifiant d'un Projet.", true); return; }
  try { const response = await fetch(`/api/projets/${encodeURIComponent(projectId)}`); if (!response.ok) throw new Error(); project = await response.json(); renderProject(); } catch { setMessage("Impossible de charger ce Projet. Vérifiez votre accès puis réessayez.", true); }
}
async function saveCorrection() {
  const latitude = Number(elements.latitude.value); const longitude = Number(elements.longitude.value);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) { setMessage("La latitude ou la longitude saisie n'est pas valide.", true); return; }
  if (project.point_gps.statut === "VALIDE" && !window.confirm("Ce GPS est validé. Confirmez explicitement sa correction.")) return;
  const response = await fetch(`/api/projets/${encodeURIComponent(projectId)}/gps/correction`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ latitude, longitude }) });
  if (!response.ok) throw new Error(); project = await response.json(); renderProject(); setGpsEditing(false); setMessage("La correction est enregistrée. Le GPS doit encore être validé explicitement.");
}
elements.correct.addEventListener("click", async () => { if (elements.correct.textContent === "Enregistrer la correction") { try { await saveCorrection(); } catch { setMessage("La correction du GPS est impossible pour le moment.", true); } return; } setGpsEditing(true); setMessage("Mode correction actif. Confirmez l'enregistrement pour modifier le GPS officiel."); });
document.querySelector("#gps-form").addEventListener("submit", async (event) => { event.preventDefault(); if (!window.confirm("Valider définitivement le GPS officiel de ce Projet ?")) return; try { const response = await fetch(`/api/projets/${encodeURIComponent(projectId)}/gps/validation`, { method: "POST" }); if (!response.ok) throw new Error(); project = await response.json(); renderProject(); setGpsEditing(false); setMessage("Le GPS officiel du Projet a été validé."); } catch { setMessage("La validation du GPS est impossible pour le moment.", true); } });
elements.cancel.addEventListener("click", () => { if (!savedGps) return; elements.latitude.value = savedGps.latitude ?? ""; elements.longitude.value = savedGps.longitude ?? ""; setGpsEditing(false); setMessage("Les modifications du GPS ont été annulées."); });
document.querySelector("#search-button").addEventListener("click", () => setMessage("La recherche cartographique sera disponible avec une source autorisée. Le GPS officiel n'a pas été modifié."));
document.querySelector("#recenter-button").addEventListener("click", () => setMessage(project?.point_gps.latitude == null ? "Aucun GPS officiel n'est renseigné pour ce Projet." : "La vue est recentrée sur le GPS officiel."));
document.querySelector("#reset-view-button").addEventListener("click", () => setMessage("La vue de démonstration a été réinitialisée."));
document.querySelectorAll("[data-tool]").forEach((button) => button.addEventListener("click", () => setMessage(`${button.dataset.tool} est disponible dans le wireframe, sans traitement cartographique dans cette version.`)));
document.querySelector("#zoom-out").addEventListener("click", () => { const level = document.querySelector("#zoom-level"); level.textContent = Math.max(1, Number(level.textContent) - 1); });
document.querySelector("#zoom-in").addEventListener("click", () => { const level = document.querySelector("#zoom-level"); level.textContent = Math.min(22, Number(level.textContent) + 1); });
document.querySelector("#fullscreen-button").addEventListener("click", () => document.querySelector("#map-placeholder").requestFullscreen?.());
document.querySelector("#help-button").addEventListener("click", () => setMessage("Contrôlez le point, corrigez-le si nécessaire, puis validez explicitement le GPS officiel."));
document.querySelector("#back-button").addEventListener("click", () => window.history.back());
loadProject();
