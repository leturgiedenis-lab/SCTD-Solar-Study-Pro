function clearElement(element) {
  while (element.firstChild) {
    element.removeChild(element.firstChild);
  }
}

function safeText(value, fallback = "") {
  const text = String(value ?? "").trim();
  return text || fallback;
}

function normalizeText(value) {
  return String(value || "").toLowerCase().trim();
}

const SIMULATOR_STUDY_SENT_STORAGE_KEY_V1 = "sctd.crm.simulator.studySent.v1";

function readSimulatorStudySentMapV1() {
  try {
    const raw = window.localStorage.getItem(SIMULATOR_STUDY_SENT_STORAGE_KEY_V1);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeSimulatorStudySentMapV1(map = {}) {
  try {
    window.localStorage.setItem(SIMULATOR_STUDY_SENT_STORAGE_KEY_V1, JSON.stringify(map || {}));
  } catch {
    // stockage local non bloquant
  }
}

function getSimulatorStudySentKeyV1(row = {}) {
  return String(row?.sctd_client_id || row?.clientId || row?.id || "").trim();
}

function rememberSimulatorStudySentV1(row = {}) {
  const key = getSimulatorStudySentKeyV1(row);
  if (!key) {
    return;
  }
  const map = readSimulatorStudySentMapV1();
  map[key] = true;
  writeSimulatorStudySentMapV1(map);
}

function applySimulatorStudySentMemoryV1(rows = []) {
  const memory = readSimulatorStudySentMapV1();
  return (Array.isArray(rows) ? rows : []).map((row) => {
    const key = getSimulatorStudySentKeyV1(row);
    const remembered = key ? memory[key] === true : false;
    const persisted = row?.study_sent_to_client === true || row?.simulation_snapshot?.studySentToClient === true;
    if (!remembered && !persisted) {
      return row;
    }
    return {
      ...row,
      study_sent_to_client: true,
      simulation_snapshot: {
        ...(row?.simulation_snapshot || {}),
        studySentToClient: true
      }
    };
  });
}

function formatDateFr(value) {
  const text = safeText(value);
  if (!text) {
    return "-";
  }
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) {
    return text;
  }
  return date.toLocaleString("fr-FR");
}

function buildDisplayName(row) {
  const first = safeText(row?.first_name || row?.firstName || row?.prenom);
  const last = safeText(row?.last_name || row?.lastName || row?.nom || row?.name);
  const full = `${first} ${last}`.trim();
  return full || safeText(row?.full_name || row?.fullName, "Prospect");
}

function buildDisplayAddress(row) {
  const line1 = safeText(row?.address || row?.street || row?.address_line);
  const line2 = [safeText(row?.postal_code || row?.postcode || row?.zip), safeText(row?.city)].filter(Boolean).join(" ");
  return [line1, line2].filter(Boolean).join(", ") || "-";
}

function statusTone(status) {
  const key = normalizeText(status).replaceAll("_", " ");
  if (["converti", "etude creee", "converted", "convertie"].includes(key)) return "ok";
  if (["a rappeler", "a rappelee", "etude a creer", "new", "nouveau"].includes(key)) return "warn";
  if (["sans suite", "archive", "archived"].includes(key)) return "error";
  return "neutral";
}

function statusLabel(status) {
  const key = normalizeText(status).replaceAll("_", " ");
  const map = {
    "new": "Nouveau",
    "nouveau": "Nouveau",
    "in progress": "Contacté",
    "inprogress": "Contacté",
    "in_progress": "Contacté",
    "converted": "Converti",
    "converti": "Converti",
    "convertie": "Convertie",
    "a rappeler": "À rappeler",
    "a rappelee": "À rappeler",
    "contacte": "Contacté",
    "contacted": "Contacté",
    "etude a creer": "Étude à créer",
    "etude creee": "Étude créée",
    "sans suite": "Sans suite",
    "archive": "Sans suite",
    "archived": "Sans suite"
  };
  return map[key] || safeText(status, "Nouveau");
}

function formatConsumption(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return "-";
  return `${Math.round(num)} kWh`;
}

function formatRoofType(value) {
  const key = normalizeText(value).replaceAll("_", " ").replaceAll("-", " ");
  if (!key || key === "unknown") return "-";
  if (key.includes("tuile") || key === "tile") return "Tuile";
  if (key.includes("ardoise") || key === "slate") return "Ardoise";
  if (key.includes("bac acier") || key.includes("acier") || key.includes("metal")) return "Bac acier";
  if (key.includes("fibro")) return "Fibrociment";
  if (key.includes("toit plat") || key.includes("terrasse") || key.includes("flat")) return "Toit plat";
  if (key.includes("sol") || key.includes("ground")) return "Pose au sol";
  return safeText(value, "-");
}

function formatElectricalPhase(value) {
  const key = normalizeText(value).replaceAll("_", " ");
  if (!key || key === "unknown") return "-";
  if (key.includes("mono") || key.includes("single") || key === "1") return "Monophasé";
  if (key.includes("tri") || key.includes("three") || key === "3") return "Triphasé";
  return safeText(value, "-");
}

function buildRoofMapUrl(row = {}, sim = {}) {
  const roofLat = toFiniteNumber(sim?.roofLatitude ?? sim?.latitude ?? row?.roof_latitude ?? row?.latitude);
  const roofLng = toFiniteNumber(sim?.roofLongitude ?? sim?.longitude ?? row?.roof_longitude ?? row?.longitude);
  if (!Number.isFinite(roofLat) || !Number.isFinite(roofLng)) {
    return "";
  }
  return `https://www.google.com/maps?q=${roofLat},${roofLng}`;
}

function normalizeProspectsApiError(error, fallbackMessage) {
  const raw = String(error?.message || fallbackMessage || "").trim();
  if (!raw) {
    return "Google Sheets est temporairement limite. Nouvelle tentative dans quelques instants.";
  }
  const key = raw.toLowerCase();
  if (key.includes("429") || key.includes("rate_limit") || key.includes("quota") || key.includes("google sheets")) {
    return "Google Sheets est temporairement limite. Nouvelle tentative dans quelques instants.";
  }
  return raw;
}

function toFiniteNumber(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function formatCoord(value) {
  const numeric = toFiniteNumber(value);
  if (!Number.isFinite(numeric)) {
    return "-";
  }
  return numeric.toFixed(6);
}

function extractLegacySimulatorComment(notesText) {
  const text = safeText(notesText);
  if (!text) {
    return "";
  }
  const match = text.match(/(?:^|\n)Projet:\s*(.+?)(?:\n|$)/i);
  if (!match) {
    return "";
  }
  const extracted = String(match[1] || "").trim();
  if (!extracted || /^non communiqu[eé]$/i.test(extracted)) {
    return "";
  }
  return extracted;
}

function resolveSimulatorClientComment(selected, sim) {
  const direct = safeText(
    sim?.clientComment
      || sim?.comment
      || selected?.client_comment
      || selected?.clientComment
      || ""
  );
  if (direct) {
    return direct;
  }
  return extractLegacySimulatorComment(selected?.comment || selected?.notes || "");
}

function mapTileLayerCandidates() {
  return [
    {
      url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
      options: {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        maxZoom: 19,
      },
    },
    {
      url: "https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png",
      options: {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        maxZoom: 19,
      },
    },
    {
      url: "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png",
      options: {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
        subdomains: "abcd",
        maxZoom: 20,
      },
    },
  ];
}

function mapTileLayerFromLeaflet(leaflet, candidateIndex = 0) {
  const candidates = mapTileLayerCandidates();
  const safeIndex = Math.max(0, Math.min(candidates.length - 1, Number(candidateIndex) || 0));
  const candidate = candidates[safeIndex];
  return leaflet.tileLayer(candidate.url, candidate.options);
}
function enforceMiniMapTileStyles(map) {
  const tilePane = map?.getPane?.("tilePane");
  if (!tilePane) {
    return;
  }

  const tiles = tilePane.querySelectorAll("img.leaflet-tile");
  tiles.forEach((tile) => {
    tile.style.maxWidth = "none";
    tile.style.maxHeight = "none";
    tile.style.width = "256px";
    tile.style.height = "256px";
    tile.style.opacity = "1";
    tile.style.visibility = "visible";
    tile.style.display = "block";
  });
}

function mountRoofMiniMap(container, options = {}) {
  const leaflet = window?.L;
  if (!leaflet || !container) {
    return null;
  }

  const lat = toFiniteNumber(options.lat);
  const lng = toFiniteNumber(options.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }

  const zoom = Number.isFinite(Number(options.zoom)) && Number(options.zoom) > 0 ? Number(options.zoom) : 19;
  // Utiliser options.centerLat seulement s'il n'est pas null/undefined (toFiniteNumber(null) retourne 0, qui est falsy-safe avec != null).
  const centerLat = options.centerLat != null && Number.isFinite(Number(options.centerLat)) ? Number(options.centerLat) : lat;
  const centerLng = options.centerLng != null && Number.isFinite(Number(options.centerLng)) ? Number(options.centerLng) : lng;
  const mapZoom = Math.max(16, Math.min(19, Math.round(zoom)));

  const previousMap = container.__crmRoofMiniMapInstance;
  if (previousMap && typeof previousMap.remove === "function") {
    previousMap.remove();
  }
  container.__crmRoofMiniMapInstance = null;

  container.innerHTML = "";
  const map = leaflet.map(container, {
    zoomControl: true,
    attributionControl: true,
    scrollWheelZoom: false,
  });
  container.__crmRoofMiniMapInstance = map;

  const tileCandidates = mapTileLayerCandidates();
  let tileLayer = null;
  let tileCandidateIndex = 0;
  let tileErrorCount = 0;
  let tileLoaded = false;

  const attachTileLayer = () => {
    if (tileLayer) {
      map.removeLayer(tileLayer);
    }
    tileLayer = mapTileLayerFromLeaflet(leaflet, tileCandidateIndex);
    tileErrorCount = 0;
    tileLoaded = false;

    tileLayer.on("tileload", () => {
      tileLoaded = true;
      enforceMiniMapTileStyles(map);
    });

    tileLayer.on("tileerror", () => {
      tileErrorCount += 1;
      if (!tileLoaded && tileErrorCount >= 3 && tileCandidateIndex < tileCandidates.length - 1) {
        tileCandidateIndex += 1;
        attachTileLayer();
      }
    });

    tileLayer.addTo(map);
  };

  attachTileLayer();
  leaflet.circleMarker([lat, lng], {
    color: "#1565c0",
    fillColor: "#42a5f5",
    fillOpacity: 0.95,
    radius: 8,
    weight: 2,
  }).addTo(map);

  map.setView([centerLat, centerLng], mapZoom);
  map.panTo([centerLat, centerLng], { animate: false });

  // Plusieurs invalidations pour les conteneurs réinjectés dynamiquement.
  window.setTimeout(() => map.invalidateSize({ animate: false, pan: false }), 0);
  window.setTimeout(() => map.invalidateSize({ animate: false, pan: false }), 120);
  window.setTimeout(() => map.invalidateSize({ animate: false, pan: false }), 350);
  window.setTimeout(() => enforceMiniMapTileStyles(map), 200);
  window.setTimeout(() => enforceMiniMapTileStyles(map), 500);

  return map;
}

function computeCountsFromRows(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const counts = {
    total: list.length,
    imported: 0,
    new: 0,
    in_progress: 0,
    converted: 0,
    to_call: 0,
    contacted: 0,
    study_created: 0,
    without_follow_up: 0,
  };

  list.forEach((row) => {
    const statusKey = normalizeText(row?.status).replaceAll("_", " ");
    if (row?.imported_into_sctd) counts.imported += 1;
    if (["nouveau", "new", ""].includes(statusKey)) counts.new += 1;
    if (["a rappeler", "a rappelee", "en cours", "in progress", "inprogress"].includes(statusKey)) counts.in_progress += 1;
    if (["converti", "converted", "etude creee", "convertie"].includes(statusKey)) counts.converted += 1;
    if (["a rappeler", "a rappelee"].includes(statusKey)) counts.to_call += 1;
    if (["contacte", "contacted"].includes(statusKey)) counts.contacted += 1;
    if (["converti", "etude creee", "study created", "convertie"].includes(statusKey)) counts.study_created += 1;
    if (["sans suite", "archive", "archived"].includes(statusKey)) counts.without_follow_up += 1;
  });

  return counts;
}

export function createCrmProspectsPageV1(options = {}) {
  const AUTO_READ_COOLDOWN_MS = 60_000;
  const REFRESH_LOCK_MS = 4_000;

  const container = options.container;
  const crmApi = typeof options.crmApi === "function" ? options.crmApi : null;
  const openProjectById = typeof options.openProjectById === "function" ? options.openProjectById : (() => false);

  if (!container) {
    throw new Error("CrmProspectsPageV1: container missing");
  }
  if (!crmApi) {
    throw new Error("CrmProspectsPageV1: crmApi missing");
  }

  const state = {
    loading: false,
    syncing: false,
    simulatorSyncing: false,
    error: "",
    message: "",
    rows: [],
    simRows: [],  // prospects du simulateur (source DB)
    counts: { total: 0, imported: 0, new: 0, in_progress: 0, converted: 0, to_call: 0, contacted: 0, study_created: 0, without_follow_up: 0 },
    selectedId: "",
    statusFilter: "",
    activeTab: "simulator", // "sheets" | "simulator" — onglet simulateur par défaut
    lastSyncedAt: "",
    lastSimulatorSyncAt: "",
    sheetInfo: null,
    lastLoadAtMs: 0,
    refreshLockedUntilMs: 0,
  };

  function setMessage(message, isError = false) {
    state.message = safeText(message);
    state.error = isError ? safeText(message) : "";
  }

  function resolveSelected() {
    const activeRows = state.activeTab === "simulator" ? state.simRows : state.rows;
    return activeRows.find((row) => String(row?.id || "") === state.selectedId) || null;
  }

  function mergeUpdatedRow(updated) {
    if (!updated || !updated.id) {
      return;
    }
    const targetId = String(updated.id);
    const index = state.rows.findIndex((row) => String(row?.id || "") === targetId);
    if (index >= 0) {
      state.rows[index] = { ...state.rows[index], ...updated };
    } else {
      state.rows = [updated, ...state.rows];
    }
    state.selectedId = targetId;
    state.counts = computeCountsFromRows(state.rows);
  }

  function removeRowById(id) {
    const targetId = String(id || "").trim();
    if (!targetId) {
      return;
    }
    state.rows = state.rows.filter((row) => String(row?.id || "") !== targetId);
    if (state.selectedId === targetId) {
      state.selectedId = state.rows[0] ? String(state.rows[0].id || "") : "";
    }
    state.counts = computeCountsFromRows(state.rows);
  }

  function buildProspectPrefillPayload(row) {
    if (!row || typeof row !== "object") {
      return null;
    }
    const sim = row?.simulation_snapshot || {};
    return {
      firstName: row?.first_name || row?.firstName || row?.prenom || "",
      lastName: row?.last_name || row?.lastName || row?.nom || "",
      address: row?.address || sim?.address || "",
      postalCode: row?.postal_code || row?.postcode || sim?.postalCode || "",
      city: row?.city || sim?.city || "",
      phone: row?.phone || "",
      email: row?.email || "",
      annualConsumptionKwh: row?.annual_consumption_kwh || sim?.annualConsumptionKwh,
      roofType: row?.roof_type || sim?.roofType || "",
      electricalPhase: row?.electrical_phase || (sim?.phasing === "mono" ? "Monophasee" : sim?.phasing === "tri" ? "Triphasee" : ""),
      comment: row?.comment || row?.notes || "",
      // Données simulateur pour pré-remplissage étude
      latitude: sim?.latitude,
      longitude: sim?.longitude,
      roofLatitude: sim?.roofLatitude || sim?.latitude,
      roofLongitude: sim?.roofLongitude || sim?.longitude,
      azimuthDeg: sim?.azimuthDeg,
      azimuthLabel: sim?.azimuthLabel,
      tiltDeg: sim?.tiltDeg,
      powerKwc: sim?.powerKwc,
      batteryEnabled: sim?.batteryEnabled,
      panelCount: sim?.panelCount,
      annualProductionKwh: sim?.annualProductionKwh,
      potentialAnnualSavingEur: sim?.saving,
      priceTtc: sim?.priceTtc,
      pdlPrm: row?.pdl_prm || sim?.pdlPrm || "",
      enedisConsent: Boolean(row?.enedis_consent || sim?.enedisConsent),
    };
  }

  function buildEditionPayload(row) {
    const prefill = buildProspectPrefillPayload(row) || {};
    const isSimulator = row?.source === "simulateur-solaire";
    return {
      sourceType: isSimulator ? "simulateur" : "formulaire",
      sourceProspectId: String(row?.sctd_client_id || row?.clientId || row?.id || ""),
      firstName: prefill.firstName || "",
      lastName: prefill.lastName || "",
      phone: prefill.phone || "",
      email: prefill.email || "",
      address: prefill.address || "",
      postalCode: prefill.postalCode || "",
      city: prefill.city || "",
      annualConsumptionKwh: prefill.annualConsumptionKwh || null,
      electricalPhase: prefill.electricalPhase || "",
      batteryRequired: prefill.batteryEnabled === true ? "Avec batterie" : prefill.batteryEnabled === false ? "Sans batterie" : "",
      desiredPowerKwc: prefill.powerKwc || null,
      roofType: prefill.roofType || "",
      roofOrientation: prefill.azimuthLabel || row?.roof_orientation || "",
      roofSlope: prefill.tiltDeg ? `${prefill.tiltDeg}°` : "",
      notes: prefill.comment || "",
      status: row?.callback_requested ? "À rappeler" : "Nouveau"
    };
  }

  async function addSelectedToEdition() {
    const selected = resolveSelected();
    if (!selected) return;
    try {
      const created = await crmApi("/api/crm/edition/from-prospect", {
        method: "POST",
        body: buildEditionPayload(selected)
      });
      setMessage(`Ajouté à Édition: ${buildDisplayName(created)}`);
      render();
    } catch (error) {
      setMessage(normalizeProspectsApiError(error, "Ajout à Édition impossible."), true);
      render();
    }
  }

  async function loadSimulatorProspects() {
    try {
      const data = await crmApi("/api/simulator/prospects");
      state.simRows = applySimulatorStudySentMemoryV1(Array.isArray(data?.rows) ? data.rows : []);
      state.lastSimulatorSyncAt = safeText(data?.lastSimulatorSyncAt || data?.syncedAt || state.lastSimulatorSyncAt);
    } catch {
      // Preserve previous rows if local reload fails temporarily.
    }
  }

  async function syncSimulatorProspects(options = {}) {
    const silent = Boolean(options?.silent);
    if (state.simulatorSyncing) {
      return;
    }

    state.simulatorSyncing = true;
    if (!silent) {
      setMessage("Synchronisation des prospects...");
      render();
    }

    try {
      const payload = await crmApi("/api/crm/simulator/sync", {
        method: "POST",
        timeoutMs: 120000,
        timeoutMessage: "La synchronisation simulateur est trop lente (timeout). Verifiez la connexion API Render puis recommencez."
      });
      state.simRows = applySimulatorStudySentMemoryV1(Array.isArray(payload?.rows) ? payload.rows : state.simRows);
      state.lastSimulatorSyncAt = safeText(payload?.syncedAt || payload?.lastSimulatorSyncAt || state.lastSimulatorSyncAt);
      const imported = Number(payload?.created ?? payload?.imported ?? 0);
      const updated = Number(payload?.updated || 0);
      if (imported > 0) {
        setMessage(`${imported} nouveau${imported > 1 ? "x" : ""} prospect${imported > 1 ? "s" : ""} importé${imported > 1 ? "s" : ""}`);
      } else if (updated > 0) {
        setMessage(`${updated} prospect${updated > 1 ? "s" : ""} mis à jour`);
      } else {
        setMessage("Prospects à jour");
      }

      const activeRows = state.activeTab === "simulator" ? state.simRows : state.rows;
      if (!state.selectedId && activeRows[0]?.id) {
        state.selectedId = String(activeRows[0].id);
      }
      if (state.selectedId && !activeRows.some((row) => String(row?.id || "") === state.selectedId)) {
        state.selectedId = activeRows[0] ? String(activeRows[0].id) : "";
      }
    } catch (error) {
      setMessage(normalizeProspectsApiError(error, "Echec synchronisation prospects simulateur."), true);
    } finally {
      state.simulatorSyncing = false;
      render();
    }
  }

  function isRefreshLocked() {
    return Date.now() < Number(state.refreshLockedUntilMs || 0);
  }

  function lockRefreshWindow() {
    state.refreshLockedUntilMs = Date.now() + REFRESH_LOCK_MS;
  }

  async function loadProspects(options = {}) {
    const force = Boolean(options?.force);
    const now = Date.now();
    if (!force && state.lastLoadAtMs > 0 && now - state.lastLoadAtMs < AUTO_READ_COOLDOWN_MS) {
      return;
    }
    if (state.loading) {
      return;
    }

    state.loading = true;
    state.error = "";
    lockRefreshWindow();
    render();
    try {
      // L'onglet Simulateur doit rester autonome: ne pas dépendre du flux Sheets/Email.
      if (state.activeTab === "simulator") {
        await loadSimulatorProspects();
        if (!state.error) {
          state.message = `Prospects simulateur charges: ${state.simRows.length}`;
        }
        state.lastLoadAtMs = Date.now();
        void syncSimulatorProspects({ silent: false });

        const activeRows = state.simRows;
        if (!state.selectedId && activeRows[0]?.id) {
          state.selectedId = String(activeRows[0].id);
        }
        if (state.selectedId && !activeRows.some((row) => String(row?.id || "") === state.selectedId)) {
          state.selectedId = activeRows[0] ? String(activeRows[0].id) : "";
        }
        return;
      }

      const params = new URLSearchParams();
      if (state.statusFilter) {
        params.set("status_filter", state.statusFilter);
      }
      params.set("limit", "200");
      const [listPayload, countsPayload] = await Promise.all([
        crmApi(`/api/prospects?${params.toString()}`),
        crmApi("/api/prospects/counts")
      ]);
      state.rows = Array.isArray(listPayload?.rows) ? listPayload.rows : [];
      state.counts = countsPayload?.counts || state.counts;
      state.lastSyncedAt = safeText(countsPayload?.syncedAt || listPayload?.syncedAt || state.lastSyncedAt);
      state.sheetInfo = countsPayload?.sheet || listPayload?.sheet || state.sheetInfo;
      if (!state.error) {
        state.message = `Prospects charges: ${state.rows.length}`;
      }
      state.lastLoadAtMs = Date.now();
      // Chargement local des prospects simulateur, puis synchronisation distante en tâche légère.
      await loadSimulatorProspects();
      if (state.activeTab === "simulator") {
        void syncSimulatorProspects({ silent: false });
      }
      // Auto-sélection : onglet simulateur si prospects présents
      const activeRows = state.activeTab === "simulator" ? state.simRows : state.rows;
      if (!state.selectedId && activeRows[0]?.id) {
        state.selectedId = String(activeRows[0].id);
      }
      if (state.selectedId && !activeRows.some((row) => String(row?.id || "") === state.selectedId)) {
        state.selectedId = activeRows[0] ? String(activeRows[0].id) : "";
      }
    } catch (error) {
      setMessage(normalizeProspectsApiError(error, "Impossible de charger les prospects."), true);
    } finally {
      state.loading = false;
      lockRefreshWindow();
      render();
    }
  }

  async function syncProspects() {
    if (state.syncing || state.loading || isRefreshLocked()) {
      setMessage("Synchronisation en cours...");
      render();
      return;
    }

    state.syncing = true;
    lockRefreshWindow();
    setMessage("Synchronisation en cours...");
    render();
    try {
      const payload = await crmApi("/api/prospects/sync", { method: "POST" });
      const counts = payload?.counts || {};
      const recent = Array.isArray(payload?.recent) ? payload.recent : [];
      state.rows = state.statusFilter
        ? recent.filter((row) => normalizeText(row?.status).replaceAll("_", " ") === normalizeText(state.statusFilter).replaceAll("_", " "))
        : recent;
      state.counts = Object.keys(counts).length > 0 ? counts : computeCountsFromRows(state.rows);
      state.lastSyncedAt = safeText(payload?.syncedAt || state.lastSyncedAt);
      if (!state.selectedId && state.rows[0]?.id) {
        state.selectedId = String(state.rows[0].id);
      }
      if (state.selectedId && !state.rows.some((row) => String(row?.id || "") === state.selectedId)) {
        state.selectedId = state.rows[0] ? String(state.rows[0].id) : "";
      }
      setMessage(
        `Synchronisation terminee. Total: ${Number(counts.total || 0)} | Nouveaux: ${Number(counts.new || 0)} | Convertis: ${Number(counts.converted || 0)}`
      );
      state.lastLoadAtMs = Date.now();
    } catch (error) {
      setMessage(normalizeProspectsApiError(error, "Echec synchronisation prospects."), true);
    } finally {
      state.syncing = false;
      lockRefreshWindow();
      render();
    }
  }

  function isSimulatorProspect(row) {
    return row?.source === "simulateur-solaire";
  }

  function isStudySentToClient(row) {
    return row?.study_sent_to_client === true || row?.simulation_snapshot?.studySentToClient === true;
  }

  async function markStudySentToClient(row) {
    const clientId = row?.sctd_client_id || row?.clientId;
    if (!clientId || isStudySentToClient(row)) {
      return;
    }
    try {
      await crmApi("/api/simulator/prospect/status", {
        method: "POST",
        body: {
          clientId,
          status: String(row?.status || "Nouveau"),
          studySentToClient: true
        }
      });
      const index = state.simRows.findIndex((item) => String(item?.id || "") === String(row?.id || ""));
      if (index >= 0) {
        const current = state.simRows[index] || {};
        state.simRows[index] = {
          ...current,
          study_sent_to_client: true,
          simulation_snapshot: {
            ...(current.simulation_snapshot || {}),
            studySentToClient: true
          }
        };
      }
      rememberSimulatorStudySentV1(row);
      setMessage("Étude marquée comme envoyée au client.");
      render();
    } catch (error) {
      setMessage(normalizeProspectsApiError(error, "Impossible d'enregistrer l'envoi de l'étude."), true);
      render();
    }
  }

  async function updateStatus(nextStatus) {
    const selected = resolveSelected();
    if (!selected) return;
    try {
      if (isSimulatorProspect(selected)) {
        // endpoint dédié simulateur — pas de merge dans state.rows
        await crmApi("/api/simulator/prospect/status", {
          method: "POST",
          body: { clientId: selected.sctd_client_id || selected.clientId, status: nextStatus }
        });
        if (String(nextStatus || "").toUpperCase() === "CONVERTIE") {
          // Une fois convertie, le dossier sort de la liste active (archive disponible dans Devis enregistres).
          state.simRows = state.simRows.filter((r) => String(r?.id || "") !== String(selected.id));
        } else {
          const idx = state.simRows.findIndex((r) => String(r?.id || "") === String(selected.id));
          if (idx >= 0) state.simRows[idx] = { ...state.simRows[idx], status: nextStatus };
        }
        setMessage(`Statut mis a jour: ${statusLabel(nextStatus)}`);
      } else {
        const updated = await crmApi(`/api/prospects/${encodeURIComponent(selected.id)}/status`, {
          method: "POST",
          body: { status: nextStatus, note: "Mise a jour manuelle depuis le CRM" }
        });
        if (String(nextStatus || "").toUpperCase() === "CONVERTIE") {
          state.rows = state.rows.filter((r) => String(r?.id || "") !== String(selected.id));
        } else {
          mergeUpdatedRow(updated);
        }
        setMessage(`Statut mis a jour: ${statusLabel(nextStatus)}`);
      }
      render();
    } catch (error) {
      setMessage(normalizeProspectsApiError(error, "Impossible de mettre a jour le statut."), true);
      render();
    }
  }

  async function convertSelected(forceCreate = false) {
    const selected = resolveSelected();
    if (!selected) return;

    // Pour les prospects simulateur : le client CRM existe déjà (sctd_client_id)
    // → on cherche le projectId existant via l'API clients, puis on l'ouvre
    if (isSimulatorProspect(selected)) {
      const clientId = selected.sctd_client_id || selected.clientId;
      if (!clientId) {
        setMessage("Impossible de créer l'étude : client non trouvé.", true);
        return;
      }
      setMessage("Chargement du dossier...");
      try {
        const clientData = await crmApi(`/api/clients/${encodeURIComponent(clientId)}`);
        const projectId = clientData?.etudes?.[0]?.projet?.id || clientData?.projet?.id || null;
        if (projectId) {
          openProjectById(projectId, buildProspectPrefillPayload(selected));
          setMessage("Dossier client ouvert.");
        } else {
          setMessage("Aucun projet trouvé pour ce client.", true);
        }
      } catch (e) {
        setMessage("Impossible d'ouvrir le dossier client.", true);
      }
      render();
      return;
    }

    try {
      const payload = await crmApi(`/api/prospects/${encodeURIComponent(selected.id)}/convert`, {
        method: "POST",
        body: { forceCreate }
      });

      if (payload?.requiresDecision) {
        const duplicates = Array.isArray(payload?.duplicates) ? payload.duplicates : [];
        if (duplicates.length > 0) {
          const first = duplicates[0];
          const openExisting = window.confirm(
            "Doublon detecte. Cliquez OK pour ouvrir le dossier existant, Annuler pour proposer une creation forcee."
          );
          if (openExisting) {
            if (first?.projectId) openProjectById(first.projectId, buildProspectPrefillPayload(payload?.prospect || selected));
            return;
          }
          if (window.confirm("Creer quand meme un nouveau client a partir du prospect ?")) {
            await convertSelected(true);
          }
        }
        return;
      }

      if (payload?.ok && payload?.client?.projectId) {
        mergeUpdatedRow(payload?.prospect);
        setMessage("Prospect converti avec succes. Ouverture de l'etude...");
        openProjectById(payload.client.projectId, buildProspectPrefillPayload(payload?.prospect || selected));
      } else {
        mergeUpdatedRow(payload?.prospect);
        setMessage("Prospect converti avec succes.");
      }
      render();
    } catch (error) {
      setMessage(normalizeProspectsApiError(error, "Conversion du prospect impossible."), true);
      render();
    }
  }

  async function deleteSelected() {
    const selected = resolveSelected();
    if (!selected || !selected.id) return;
    if (!window.confirm("Supprimer cette demande prospect de la liste ?")) return;

    try {
      if (isSimulatorProspect(selected)) {
        // Suppression côté simulateur : endpoint dédié (tombstone remote + masquage local)
        const cid = selected.sctd_client_id || selected.clientId;
        let deleteResult = null;
        if (cid) {
          deleteResult = await crmApi(`/api/simulator/prospect/${encodeURIComponent(cid)}`, { method: "DELETE" });
        }
        state.simRows = state.simRows.filter((r) => String(r?.id || "") !== String(selected.id));
        state.selectedId = state.simRows[0] ? String(state.simRows[0].id) : "";
        setMessage(
          deleteResult?.scope === "local"
            ? "Prospect supprimé du CRM."
            : "Prospect simulateur supprimé définitivement du CRM (ne sera plus réimporté)."
        );
      } else {
        await crmApi(`/api/prospects/${encodeURIComponent(selected.id)}`, { method: "DELETE" });
        removeRowById(selected.id);
        setMessage("Demande prospect supprimee de la liste.");
      }
      render();
    } catch (error) {
      setMessage(normalizeProspectsApiError(error, "Suppression du prospect impossible."), true);
      render();
    }
  }

  function renderSummary(root) {
    const summary = document.createElement("div");
    summary.className = "crm-billing-summary";
    summary.innerHTML = [
      `<p>Nouveaux: <strong>${Number(state.counts.new || 0)}</strong></p>`,
      `<p>À rappeler: <strong>${Number(state.counts.to_call || 0)}</strong></p>`,
      `<p>Contactés: <strong>${Number(state.counts.contacted || state.counts.in_progress || 0)}</strong></p>`,
      `<p>Étude créée: <strong>${Number(state.counts.study_created || state.counts.converted || 0)}</strong></p>`,
      `<p>Sans suite: <strong>${Number(state.counts.without_follow_up || 0)}</strong></p>`,
      `<p>Total prospects: <strong>${Number(state.counts.total || 0)}</strong></p>`
    ].join("");
    root.appendChild(summary);
  }

  function renderControls(root) {
    const controls = document.createElement("div");
    controls.className = "crm-bottom-actions";

    const refreshButton = document.createElement("button");
    refreshButton.type = "button";
    refreshButton.className = "secondary-action";
    refreshButton.textContent = state.loading || state.syncing || state.simulatorSyncing ? "Synchronisation en cours..." : "Actualiser";
    refreshButton.disabled = state.loading || state.syncing || state.simulatorSyncing;
    refreshButton.addEventListener("click", () => {
      if (state.syncing || state.simulatorSyncing || state.loading || isRefreshLocked()) {
        setMessage("Synchronisation en cours...");
        render();
        return;
      }
      loadProspects({ force: true });
    });

    const syncButton = document.createElement("button");
    syncButton.type = "button";
    syncButton.className = "secondary-action";
    if (state.activeTab === "simulator") {
      syncButton.textContent = state.simulatorSyncing ? "Synchronisation en cours..." : "🔄 Synchroniser";
      syncButton.disabled = state.simulatorSyncing || state.loading;
      syncButton.addEventListener("click", () => {
        syncSimulatorProspects({ silent: false });
      });
    } else {
      syncButton.textContent = state.syncing ? "Synchronisation en cours..." : "Synchroniser Google Sheets";
      syncButton.disabled = state.syncing || state.loading;
      syncButton.addEventListener("click", () => {
        syncProspects();
      });
    }

    const filterSelect = document.createElement("select");
    ["", "Nouveau", "À rappeler", "Contacté", "Étude à créer", "Converti", "Convertie", "Sans suite"].forEach((value) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = value ? `Statut: ${value}` : "Tous les statuts";
      if (value === state.statusFilter) {
        option.selected = true;
      }
      filterSelect.appendChild(option);
    });
    filterSelect.addEventListener("change", () => {
      state.statusFilter = normalizeText(filterSelect.value);
      loadProspects({ force: true });
    });

    controls.appendChild(refreshButton);
    controls.appendChild(syncButton);
    controls.appendChild(filterSelect);
    root.appendChild(controls);
  }

  function renderList(root) {
    const activeRows = state.activeTab === "simulator" ? state.simRows : state.rows;
    if (!activeRows.length) {
      const empty = document.createElement("p");
      empty.className = "crm-empty-state";
      empty.textContent = state.loading ? "Chargement des prospects..." : "Aucun prospect disponible.";
      root.appendChild(empty);
      return;
    }

    const tableWrap = document.createElement("div");
    tableWrap.className = "crm-table-wrap";
    const table = document.createElement("table");
    table.className = "crm-table";

    if (state.activeTab === "simulator") {
      const head = document.createElement("thead");
      head.innerHTML = "<tr><th>Date</th><th>Nom</th><th>Téléphone</th><th>Adresse</th><th>Toiture</th><th>Compteur</th><th>Consommation</th><th>Toiture</th><th>Statut</th><th>Actions</th></tr>";
      table.appendChild(head);
      const body = document.createElement("tbody");
      activeRows.forEach((row) => {
        const sim = row?.simulation_snapshot || {};
        const roofMapUrl = buildRoofMapUrl(row, sim);
        const hasExistingStudy = Boolean(row?.sctd_project_id);
        const tr = document.createElement("tr");
        if (String(row?.id || "") === state.selectedId) tr.classList.add("is-selected");
        if (row?.callback_requested) tr.style.borderLeft = "4px solid #e53935";
        tr.innerHTML = [
          `<td>${formatDateFr(row?.created_at)}</td>`,
          `<td><strong>${safeText(buildDisplayName(row), "-")}</strong></td>`,
          `<td>${safeText(row?.phone, "-")}</td>`,
          `<td style="max-width:160px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${safeText(sim.address || row?.address, "-")}</td>`,
          `<td>${formatRoofType(row?.roof_type || sim?.roofType)}</td>`,
          `<td>${formatElectricalPhase(row?.electrical_phase || sim?.phasing)}</td>`,
          `<td>${formatConsumption(row?.annual_consumption_kwh || sim?.annualConsumptionKwh)}</td>`,
          `<td>${roofMapUrl ? `<a href="${roofMapUrl}" target="_blank" rel="noopener" data-action="roof-link">Voir</a>` : "-"}</td>`,
          `<td><span class="crm-status-badge crm-status-${statusTone(row?.status)}">${statusLabel(row?.status)}</span></td>`,
          `<td class="crm-row-actions"><button type="button" class="secondary-action" data-action="open" data-id="${safeText(row?.id)}">${hasExistingStudy ? "\uD83D\uDCC2 Ouvrir l'\u00e9tude" : "\uD83C\uDFD7 Cr\u00e9er l'\u00e9tude"}</button><button type="button" class="secondary-action" data-action="delete" data-id="${safeText(row?.id)}">Supprimer</button><button type="button" class="primary-action" data-action="mark-converted" data-id="${safeText(row?.id)}">Convertie</button></td>`,
        ].join("");
        tr.addEventListener("click", (event) => {
          const action = event.target?.getAttribute?.("data-action");
          state.selectedId = String(row?.id || "");
          if (action === "roof-link") {
            return;
          }
          if (action === "open") {
            if (hasExistingStudy) {
              openProjectById(row.sctd_project_id, buildProspectPrefillPayload(row));
            } else {
              convertSelected(false);
            }
            return;
          }
          if (action === "delete") {
            deleteSelected();
            return;
          }
          if (action === "mark-converted") {
            updateStatus("CONVERTIE");
            return;
          }
          render();
        });
        body.appendChild(tr);
      });
      table.appendChild(body);
    } else {
      const head = document.createElement("thead");
      head.innerHTML = "<tr><th>Date</th><th>Nom</th><th>Prénom</th><th>Adresse</th><th>Ville</th><th>Téléphone</th><th>E-mail</th><th>Consommation</th><th>Toiture</th><th>Phase</th><th>Statut</th><th>Actions</th></tr>";
      table.appendChild(head);
      const body = document.createElement("tbody");
      activeRows.forEach((row) => {
        const tr = document.createElement("tr");
        if (String(row?.id || "") === state.selectedId) {
          tr.classList.add("is-selected");
        }

        const status = statusLabel(row?.status);
        const actionButtons = `
          <button type="button" class="secondary-action" data-action="open" data-id="${safeText(row?.id)}">Ouvrir</button>
          <button type="button" class="secondary-action" data-action="add-edition" data-id="${safeText(row?.id)}">Ajouter à Édition</button>
          ${normalizeText(status) === "converti" || normalizeText(status) === "étude créée"
            ? `<button type="button" class="secondary-action" data-action="open-study" data-id="${safeText(row?.id)}">Ouvrir l'étude</button>`
            : `<button type="button" class="primary-action" data-action="start-study" data-id="${safeText(row?.id)}">Démarrer l'étude</button>`}
          <button type="button" class="secondary-action" data-action="delete" data-id="${safeText(row?.id)}">Supprimer</button>
          <button type="button" class="primary-action" data-action="mark-converted" data-id="${safeText(row?.id)}">Convertie</button>
        `;

        tr.innerHTML = [
          `<td>${formatDateFr(row?.created_at || row?.createdAt)}</td>`,
          `<td>${safeText(row?.last_name || row?.lastName || row?.nom, "-")}</td>`,
          `<td>${safeText(row?.first_name || row?.firstName || row?.prenom, "-")}</td>`,
          `<td>${safeText(row?.address, "-")}</td>`,
          `<td>${safeText(row?.city, "-")}</td>`,
          `<td>${safeText(row?.phone, "-")}</td>`,
          `<td>${safeText(row?.email, "-")}</td>`,
          `<td>${formatConsumption(row?.annual_consumption_kwh)}</td>`,
          `<td>${safeText(row?.roof_type, "-")}</td>`,
          `<td>${safeText(row?.electrical_phase, "-")}</td>`,
          `<td><span class="crm-status-badge crm-status-${statusTone(status)}">${status}</span></td>`,
          `<td>${actionButtons}</td>`
        ].join("");

        tr.addEventListener("click", (event) => {
          const action = event.target?.getAttribute?.("data-action");
          if (!action) {
            state.selectedId = String(row?.id || "");
            render();
            return;
          }
          state.selectedId = String(row?.id || "");
          if (action === "open") { render(); return; }
          if (action === "add-edition") { addSelectedToEdition(); return; }
          if (action === "start-study") { convertSelected(false); return; }
          if (action === "open-study") {
            if (row?.sctd_project_id) openProjectById(row.sctd_project_id, buildProspectPrefillPayload(row));
            return;
          }
          if (action === "delete") deleteSelected();
          if (action === "mark-converted") updateStatus("CONVERTIE");
        });
        body.appendChild(tr);
      });
      table.appendChild(body);
    }

    tableWrap.appendChild(table);
    root.appendChild(tableWrap);
  }

  function renderDetails(root) {
    const activeRows = state.activeTab === "simulator" ? state.simRows : state.rows;
    const selected = activeRows.find((row) => String(row?.id || "") === state.selectedId) || null;
    const block = document.createElement("div");
    block.className = "crm-module-view";
    if (!selected) {
      block.innerHTML = "<p class=\"crm-empty-state\">Selectionnez un prospect pour afficher les details.</p>";
      root.appendChild(block);
      return;
    }

    const title = document.createElement("h3");
    title.textContent = `Prospect: ${buildDisplayName(selected)}`;
    block.appendChild(title);

    // ── RÉSUMÉ SIMULATION (visible en premier pour les prospects simulateur) ──
    const sim = selected?.simulation_snapshot || {};
    const isSimulator = selected?.source === "simulateur-solaire";
    if (isSimulator && (sim.powerKwc || sim.annualProductionKwh)) {
      const callbackBadge = selected?.callback_requested
        ? `<div style="background:#e53935;color:white;padding:6px 12px;border-radius:6px;font-weight:700;font-size:13px;margin-bottom:12px;">📞 RAPPEL DEMANDÉ</div>`
        : "";
      const simHistory = Array.isArray(sim.simulations) && sim.simulations.length > 1
        ? `<details style="margin-top:10px;"><summary style="cursor:pointer;font-size:12px;color:#555;">Historique (${sim.simulations.length} simulation(s))</summary>${sim.simulations.map((s, i) => `<div style="font-size:11px;padding:4px 0;border-bottom:1px solid #eee;">${i+1}. ${s.powerKwc||"?"}kWc — ${s.annualProductionKwh||"?"}kWh/an — ${s.priceTtc||"?"}€ TTC — ${s.createdAt ? new Date(s.createdAt).toLocaleString("fr-FR") : "date ?"}</div>`).join("")}</details>`
        : "";

      const simBlock = document.createElement("div");
      simBlock.style.cssText = "background:#e8f5e9;border:2px solid #4caf50;border-radius:8px;padding:14px;margin-bottom:14px;";
      simBlock.innerHTML = `
        ${callbackBadge}
        <div style="font-size:12px;font-weight:700;color:#2e7d32;text-transform:uppercase;letter-spacing:.5px;margin-bottom:10px;">🌞 Résumé de la simulation</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px 12px;font-size:13px;">
          <div>Puissance proposée</div><div><strong>${sim.powerKwc || "?"}kWc — ${sim.panelCount || "?"}panneaux (${sim.panelWp||500}Wc)</strong></div>
          <div>Production estimée</div><div><strong>${sim.annualProductionKwh ? Number(sim.annualProductionKwh).toLocaleString("fr-FR") + " kWh/an" : "—"}</strong></div>
          <div>Économie potentielle</div><div><strong>${sim.saving ? Number(sim.saving).toLocaleString("fr-FR") + " €/an" : "—"}</strong></div>
          <div>Estimation TTC</div><div><strong>${sim.priceTtc ? Number(sim.priceTtc).toLocaleString("fr-FR") + " €" : "—"}</strong></div>
          <div>Orientation</div><div><strong>${sim.roofOrientation || sim.azimuthLabel || "—"}</strong></div>
          <div>Azimut</div><div><strong>${sim.roofAzimuth || sim.azimuthDeg || "—"}°</strong></div>
          <div>Inclinaison</div><div><strong>${sim.tiltDeg || "—"}°</strong></div>
          <div>Installation</div><div><strong>${sim.phasing === "mono" ? "Monophasé" : sim.phasing === "tri" ? "Triphasé" : sim.phasing || "—"}</strong></div>
          <div>Batterie</div><div><strong>${sim.batteryEnabled ? "Oui — 15,36 kWh" : "Non"}</strong></div>
          <div>Toiture</div><div><strong>${sim.roofType || "—"}</strong></div>
          <div>Consommation</div><div><strong>${sim.annualConsumptionKwh ? Number(sim.annualConsumptionKwh).toLocaleString("fr-FR") + " kWh/an" : "—"}</strong></div>
          <div>PDL / PRM</div><div><strong>${safeText(selected?.pdl_prm || sim.pdlPrm, "—")}</strong></div>
          <div>Autorisation Enedis</div><div><strong>${(selected?.enedis_consent || sim.enedisConsent) ? "OUI" : "NON"}</strong></div>
          <div>GPS adresse</div><div><strong>${sim.latitude ? `${Number(sim.latitude).toFixed(5)}, ${Number(sim.longitude).toFixed(5)}` : "—"}</strong></div>
          <div>Point toiture</div><div><strong>${sim.roofLatitude ? `Latitude : ${Number(sim.roofLatitude).toFixed(5)} | Longitude : ${Number(sim.roofLongitude).toFixed(5)}` : "—"}</strong></div>
          <div>Source calcul</div><div><strong>${sim.productionSource || "PVGIS"}</strong></div>
        </div>
        ${simHistory}
      `;
      block.appendChild(simBlock);
    }

    if (isSimulator) {
      const roofLat = toFiniteNumber(sim.roofLatitude);
      const roofLng = toFiniteNumber(sim.roofLongitude);
      const fallbackLat = toFiniteNumber(sim.latitude);
      const fallbackLng = toFiniteNumber(sim.longitude);
      const hasRoofCoords = Number.isFinite(roofLat) && Number.isFinite(roofLng);
      const mapLat = hasRoofCoords ? roofLat : fallbackLat;
      const mapLng = hasRoofCoords ? roofLng : fallbackLng;
      const mapZoom = toFiniteNumber(sim.roofMapZoom);
      const mapCenterLat = toFiniteNumber(sim.roofMapCenterLatitude);
      const mapCenterLng = toFiniteNumber(sim.roofMapCenterLongitude);

      const roofSection = document.createElement("section");
      roofSection.style.cssText = "background:#f4f7fb;border:1px solid #d4deea;border-radius:8px;padding:14px;margin-bottom:14px;";
      roofSection.innerHTML = `
        <div style="font-size:12px;font-weight:700;color:#0d47a1;text-transform:uppercase;letter-spacing:.4px;margin-bottom:10px;">📍 Toiture sélectionnée</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px 12px;font-size:13px;margin-bottom:10px;">
          <div>Adresse</div><div><strong>${safeText(sim.address || selected.address || "-", "-")}</strong></div>
          <div>Latitude</div><div><strong>${formatCoord(mapLat)}</strong>${hasRoofCoords ? "" : ' <small style="color:#666;">(fallback adresse)</small>'}</div>
          <div>Longitude</div><div><strong>${formatCoord(mapLng)}</strong>${hasRoofCoords ? "" : ' <small style="color:#666;">(fallback adresse)</small>'}</div>
          <div>Orientation</div><div><strong>${safeText(sim.roofOrientation || sim.azimuthLabel, "-")}</strong></div>
          <div>Azimut</div><div><strong>${safeText(sim.roofAzimuth ?? sim.azimuthDeg, "-")}${sim.roofAzimuth || sim.azimuthDeg ? "°" : ""}</strong></div>
        </div>
        <p style="margin:8px 0 0;font-size:12px;color:#5f6e7a;">Mini-carte désactivée (instabilité d’affichage locale).</p>
      `;

      const mapOpenButton = document.createElement("button");
      mapOpenButton.type = "button";
      mapOpenButton.className = "secondary-action";
      mapOpenButton.style.marginTop = "10px";
      mapOpenButton.textContent = "VOIR LA TOITURE SUR LA CARTE";
      mapOpenButton.addEventListener("click", () => {
        if (!Number.isFinite(mapLat) || !Number.isFinite(mapLng)) {
          setMessage("Coordonnées toiture indisponibles pour ce prospect.", true);
          render();
          return;
        }
        const mapsUrl = `https://www.google.com/maps?q=${mapLat},${mapLng}`;
        window.open(mapsUrl, "_blank", "noopener");
      });

      if (!Number.isFinite(mapLat) || !Number.isFinite(mapLng)) {
        const mapMissing = document.createElement("p");
        mapMissing.className = "crm-empty-state";
        mapMissing.style.marginTop = "8px";
        mapMissing.textContent = "Coordonnées GPS indisponibles pour ce prospect.";
        roofSection.appendChild(mapMissing);
      }

      roofSection.appendChild(mapOpenButton);
      block.appendChild(roofSection);
    }

    const info = document.createElement("div");
    info.className = "crm-billing-summary";
    info.innerHTML = [
      `<p>ID: <strong>${safeText(selected.id, "-")}</strong></p>`,
      `<p>Source: <strong>${isSimulator ? "🌞 Simulateur solaire" : safeText(selected.source, "google_sheets")}</strong></p>`,
      `<p>Email: <strong>${safeText(selected.email, "-")}</strong></p>`,
      `<p>Telephone: <strong>${safeText(selected.phone, "-")}</strong></p>`,
      `<p>Adresse: <strong>${safeText(buildDisplayAddress(isSimulator ? {...selected, address: sim.address, city: sim.city} : selected), "-")}</strong></p>`,
      `<p>Soumis le: <strong>${formatDateFr(selected.created_at || selected.createdAt)}</strong></p>`,
          `<p>Consommation annuelle: <strong>${formatConsumption(selected.annual_consumption_kwh ?? sim.annualConsumptionKwh ?? 0)}</strong></p><p>Facture mensuelle: <strong>${Number(selected.monthly_electricity_bill_euro ?? sim.monthlyElectricityBillEuro ?? 0).toLocaleString("fr-FR")} EUR</strong></p>`,
      !isSimulator ? `<p>Toiture: <strong>${safeText(selected.roof_type, "-")}</strong></p>` : "",
      !isSimulator ? `<p>Phase: <strong>${safeText(selected.electrical_phase, "-")}</strong></p>` : "",
      !isSimulator ? `<p>Commentaire: <strong>${safeText(selected.comment, "-")}</strong></p>` : "",
      isSimulator ? `<p>Commentaire client: <strong>${safeText(resolveSimulatorClientComment(selected, sim), "-")}</strong></p>` : "",
      isSimulator ? `<p>Étude envoyée: <strong>${isStudySentToClient(selected) ? "Oui" : "Non"}</strong></p>` : "",
      `<p>Statut: <strong>${statusLabel(selected.status)}</strong></p>`,
      `<p>Importe SCTD: <strong>${selected.imported_into_sctd ? "Oui" : "Non"}</strong></p>`,
      isSimulator && selected.callback_requested ? `<p style="color:#e53935;font-weight:700;">📞 Rappel demandé</p>` : ""
    ].join("");
    block.appendChild(info);

    const actions = document.createElement("div");
    actions.className = "crm-bottom-actions";

    const addEditionButton = document.createElement("button");
    addEditionButton.type = "button";
    addEditionButton.className = "secondary-action";
    addEditionButton.textContent = "AJOUTER À ÉDITION";
    addEditionButton.addEventListener("click", () => {
      addSelectedToEdition();
    });

    // Bouton principal : ouvre l'étude existante si connue, sinon tente de la retrouver côté client.
    const convertButton = document.createElement("button");
    convertButton.type = "button";
    convertButton.className = "primary-action";
    convertButton.textContent = isSimulator
      ? (selected?.sctd_project_id ? "📂 Ouvrir l'étude" : "🏗 Créer l'étude")
      : "Démarrer l'étude";
    convertButton.addEventListener("click", () => {
      convertSelected(false);
    });

    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.className = "secondary-action";
    deleteButton.textContent = "Supprimer la demande";
    deleteButton.addEventListener("click", () => { deleteSelected(); });

    const roofLat = Number(sim.roofLatitude ?? sim.latitude);
    const roofLng = Number(sim.roofLongitude ?? sim.longitude);
    if (isSimulator && Number.isFinite(roofLat) && Number.isFinite(roofLng)) {
      const roofButton = document.createElement("button");
      roofButton.type = "button";
      roofButton.className = "secondary-action";
      roofButton.textContent = "VOIR LA TOITURE";
      roofButton.addEventListener("click", () => {
        const mapsUrl = `https://www.google.com/maps?q=${roofLat},${roofLng}`;
        window.open(mapsUrl, "_blank", "noopener");
      });
      actions.appendChild(roofButton);
    }

    actions.appendChild(addEditionButton);

    if (isSimulator && !isStudySentToClient(selected)) {
      const studySentButton = document.createElement("button");
      studySentButton.type = "button";
      studySentButton.className = "secondary-action";
      studySentButton.textContent = "Marquer étude envoyée";
      studySentButton.addEventListener("click", () => {
        void markStudySentToClient(selected);
      });
      actions.appendChild(studySentButton);
    }

    const statusButtons = [
      ["Étude à créer", "Étude à créer"],
      ["Converti", "Converti"]
    ];
    statusButtons.forEach(([statusValue, label]) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "secondary-action";
      button.textContent = label;
      button.addEventListener("click", () => {
        if (isSimulator) {
          // Mise à jour statut simulateur via endpoint dédié
          crmApi("/api/simulator/prospect/status", { method: "POST", body: { clientId: selected.sctd_client_id || selected.clientId, status: statusValue } })
            .then(() => { loadProspects({ force: true }); })
            .catch(() => setMessage("Mise à jour statut impossible.", true));
        } else {
          updateStatus(statusValue);
        }
      });
      actions.appendChild(button);
    });

    actions.appendChild(convertButton);

    const markConvertedButton = document.createElement("button");
    markConvertedButton.type = "button";
    markConvertedButton.className = "primary-action";
    markConvertedButton.textContent = "Convertie";
    markConvertedButton.addEventListener("click", () => {
      updateStatus("CONVERTIE");
    });
    actions.appendChild(markConvertedButton);

    actions.appendChild(deleteButton);
    block.appendChild(actions);

    root.appendChild(block);
  }

  function renderFeedback(root) {
    if (!state.message && !state.error) {
      return;
    }
    const feedback = document.createElement("p");
    feedback.className = state.error ? "crm-status-error" : "crm-success-line";
    feedback.textContent = state.error || state.message;
    root.appendChild(feedback);
  }

  function render() {
    clearElement(container);

    const root = document.createElement("section");
    root.className = "crm-clients-page";

    const title = document.createElement("h2");
    title.textContent = "Prospects";
    root.appendChild(title);

    // ── ONGLETS : Simulateur / Formulaire ──
    const tabBar = document.createElement("div");
    tabBar.style.cssText = "display:flex;gap:8px;margin-bottom:12px;border-bottom:2px solid #e0e0e0;padding-bottom:4px;";
    const tabs = [
      { key: "simulator", label: `🌞 Simulateur (${state.simRows.length})` },
      { key: "sheets",    label: `📋 Formulaire (${state.rows.length})` },
    ];
    tabs.forEach(({ key, label }) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = label;
      btn.style.cssText = `padding:6px 16px;border:none;border-radius:6px 6px 0 0;cursor:pointer;font-weight:${state.activeTab === key ? "700" : "400"};background:${state.activeTab === key ? "#1565c0" : "#e8eaf6"};color:${state.activeTab === key ? "#fff" : "#333"};`;
      btn.addEventListener("click", () => {
        state.activeTab = key;
        state.selectedId = "";
        render();
        if (key === "simulator") {
          void syncSimulatorProspects({ silent: false });
        }
      });
      tabBar.appendChild(btn);
    });
    root.appendChild(tabBar);

    if (state.activeTab === "sheets") {
      const subtitle = document.createElement("p");
      subtitle.className = "crm-empty-state";
      subtitle.textContent = "Réponses reçues depuis le formulaire SCTD";
      root.appendChild(subtitle);

      const syncInfo = document.createElement("p");
      syncInfo.className = "crm-empty-state";
      const sheetTitle = safeText(state.sheetInfo?.title, "-");
      syncInfo.textContent = `Dernière synchronisation : ${formatDateFr(state.lastSyncedAt)} | Onglet : ${sheetTitle}`;
      root.appendChild(syncInfo);

      renderSummary(root);
      renderControls(root);
    } else {
      const subtitle = document.createElement("p");
      subtitle.className = "crm-empty-state";
      subtitle.textContent = "Prospects ayant utilisé le simulateur solaire public";
      root.appendChild(subtitle);

      const syncInfo = document.createElement("p");
      syncInfo.className = "crm-empty-state";
      syncInfo.textContent = `Dernière synchronisation simulateur : ${formatDateFr(state.lastSimulatorSyncAt)}`;
      root.appendChild(syncInfo);

      renderControls(root);
    }

    renderFeedback(root);
    renderList(root);
    renderDetails(root);

    container.appendChild(root);
  }

  return {
    mount() {
      render();
      loadProspects({ force: true });
    },
    refresh() {
      loadProspects({ force: true });
    }
  };
}
