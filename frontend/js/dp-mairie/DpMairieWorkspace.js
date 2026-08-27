import { isQuoteVisibleInMainLists } from "../shared/quoteStatus.js";
import {
  auditDpStorageV1,
  deleteProjectMedia,
  primeDpMediaCacheV1,
  readDpStateV1,
  writeDpStateV1
} from "./DpMediaStoreV1.js?cb=20260826-dp-media-store-v1";

const DP_STORAGE_PREFIX = "dp-mairie-v1";
const DP_LAST_KEY = `${DP_STORAGE_PREFIX}:last`;
const DP_QUICK_MONTAGE_TEMP_KEY = `${DP_STORAGE_PREFIX}:quick-photomontage-temp`;

const DP_TABS = [
  { key: "information", label: "Informations" },
  { key: "quote", label: "Devis lié" },
  { key: "location", label: "Localisation GPS" },
  { key: "cadastre", label: "Cadastre" },
  { key: "layout", label: "Calepinage" },
  { key: "photos", label: "Photos" },
  { key: "cerfa", label: "CERFA" },
  { key: "pieces", label: "Pièces DP" },
  { key: "preview", label: "Aperçu" },
  { key: "validation", label: "Validation" },
  { key: "history", label: "Historique" }
];

const PIECE_LABELS = ["DP1", "DP2", "DP3", "DP4", "DP5", "DP6", "DP7", "DP8", "DP11"];
const REQUIRED_PIECES = ["DP1", "DP2", "DP4", "DP5", "DP6", "DP7", "DP8", "DP11"];
const PREVIEW_PIECES = ["CERFA", "DP1", "DP2", "DP4", "DP6", "DP7", "DP8", "DP11"];
const PIECE_META = {
  CERFA: { title: "CERFA", subtitle: "Formulaire administratif officiel prérempli" },
  DP1: { title: "DP1 - Plan de situation", subtitle: "Plan de situation du terrain" },
  DP2: { title: "DP2 - Plan de masse cadastral", subtitle: "Plan de masse cadastral avec implantation" },
  DP4: { title: "DP4 - Plan des toitures", subtitle: "Plan des toitures avec calepinage photovoltaïque" },
  DP6: { title: "DP6 - Insertion paysagère", subtitle: "Insertion paysagère du projet" },
  DP7: { title: "DP7 - Photos proches", subtitle: "Photographies de l'environnement proche" },
  DP8: { title: "DP8 - Photos lointaines", subtitle: "Photographies de l'environnement lointain" },
  DP11: { title: "DP11 - Fiche technique", subtitle: "Fiche technique du panneau photovoltaïque" }
};

const DP_MISSING_DEPENDENCIES = {
  declarantAddress: ["CERFA"],
  siteAddress: ["CERFA", "DP1", "DP2", "DP4"],
  gps: ["DP1", "DP2", "DP4"],
  parcel: ["CERFA", "DP1", "DP2"],
  quote: ["CERFA", "DP2", "DP4", "DP11"],
  study: ["DP1", "DP2", "DP4"],
  layout: ["DP2", "DP4", "DP6"],
  panelSpecs: ["DP4", "DP11"],
  panelDatasheet: ["DP11", "DP4"],
  photoProche1: ["DP7"],
  photoProche2: ["DP7"],
  photoLointaine: ["DP8"],
  photoInsertion: ["DP6"],
  cerfaField: ["CERFA"]
  // schema et material retirés : schéma unifilaire et BOM ne bloquent pas la DP administrativement.
};

const DP_ITEM_STATUS = Object.freeze({
  NOT_AVAILABLE: "NOT_AVAILABLE",
  IN_PROGRESS: "IN_PROGRESS",
  VALIDATED: "VALIDATED",
  OUTDATED: "OUTDATED",
  BLOCKED: "BLOCKED"
});

const DP_CHECKLIST_STATUS_LABELS = Object.freeze({
  NOT_AVAILABLE: "A completer",
  IN_PROGRESS: "En cours",
  VALIDATED: "Valide",
  OUTDATED: "A mettre a jour",
  BLOCKED: "Bloque"
});

const DP_RESOLVER_HUMAN_STATUSES = new Set(["AMBIGUOUS", "NOT_FOUND", "HUMAN_INPUT_REQUIRED"]);
const DP_RESOLVER_AUTO_SUCCESS_STATUSES = new Set([
  "RESOLVED_AUTOMATICALLY",
  "RESOLVED_FROM_PROJECT",
  "RESOLVED_FROM_LOCAL_DOCUMENT",
  "RESOLVED_FROM_OFFICIAL_WEB_SOURCE"
]);

export function parseDownloadDataUrl(dataUrl) {
  const payload = String(dataUrl || "").trim();
  if (!payload) {
    return { mimeType: "image/jpeg", base64: "", hasPayload: false, normalizedUrl: "" };
  }

  if (!payload.startsWith("data:")) {
    return { mimeType: "image/jpeg", base64: payload, hasPayload: Boolean(payload), normalizedUrl: payload };
  }

  const commaIndex = payload.indexOf(",");
  if (commaIndex === -1) {
    return { mimeType: "image/jpeg", base64: "", hasPayload: false, normalizedUrl: payload };
  }

  const header = payload.slice(5, commaIndex);
  const base64 = payload.slice(commaIndex + 1).trim();
  const mimeType = header
    .replace(/;charset=[^;]+/gi, "")
    .replace(/;base64$/i, "")
    .replace(/;[^;]+$/g, "")
    .trim() || "image/jpeg";

  return {
    mimeType,
    base64,
    hasPayload: Boolean(base64),
    normalizedUrl: `data:${mimeType};base64,${base64}`
  };
}

const DP_MISSING_RESOLUTION_ORDER = [
  "declarantAddress",
  "siteAddress",
  "gps",
  "parcel",
  "quote",
  "layout",
  "panelSpecs",
  "panelDatasheet",
  "schema",
  "material",
  "photoProche1",
  "photoProche2",
  "photoLointaine",
  "photoInsertion",
  "cerfaField"
];

function getMissingCodePriority(code) {
  const index = DP_MISSING_RESOLUTION_ORDER.indexOf(String(code || ""));
  return index >= 0 ? index : 999;
}

// Donnee absente ou invalide: la generation reste interdite.
function isBlockingDpStatus(status) {
  return [DP_ITEM_STATUS.NOT_AVAILABLE, DP_ITEM_STATUS.BLOCKED].includes(status);
}

// Document existant mais perime: la generation est justement l'action attendue.
function isRegenerableDpStatus(status) {
  return status === DP_ITEM_STATUS.OUTDATED;
}

const DP_REGENERABLE_PIECE_STATUSES = new Set(["A_REGENERER", "OUTDATED", "STALE"]);

function isRegenerablePieceStatus(status) {
  return DP_REGENERABLE_PIECE_STATUSES.has(String(status || "").toUpperCase());
}

function isChecklistOkStatus(status) {
  return status === DP_ITEM_STATUS.VALIDATED;
}

function getChecklistStatusLabel(status) {
  return DP_CHECKLIST_STATUS_LABELS[status] || DP_CHECKLIST_STATUS_LABELS.NOT_AVAILABLE;
}

function getDpGuidedStatusLabel(status) {
  if (status === DP_ITEM_STATUS.VALIDATED) return "✓";
  if (status === DP_ITEM_STATUS.IN_PROGRESS) return "Recherche auto...";
  if (status === DP_ITEM_STATUS.OUTDATED) return "Mise a jour requise";
  if (status === DP_ITEM_STATUS.BLOCKED) return "Action etude requise";
  return "Recherche automatique";
}

function createMissingItem(code, label, editorType, extras = {}) {
  return {
    code,
    label,
    category: extras.category || "general",
    currentValue: extras.currentValue ?? null,
    requiredFields: Array.isArray(extras.requiredFields) ? extras.requiredFields : [],
    affectedPieces: Array.isArray(extras.affectedPieces) ? extras.affectedPieces : (DP_MISSING_DEPENDENCIES[code] || []),
    editorType,
    reason: extras.reason || "Cette information est necessaire pour completer la Declaration Prealable.",
    blockerCode: extras.blockerCode || ""
  };
}

function collectDpBlockers(dossier) {
  const blockers = [];
  const generated = dossier?.generated || {};
  const readiness = dossier?.depositReadiness || generated?.depositReadiness || {};
  if (Array.isArray(readiness?.blockers)) {
    blockers.push(...readiness.blockers);
  }
  const pieceStatuses = generated?.dpPiecesStatus || {};
  Object.values(pieceStatuses).forEach((status) => {
    if (Array.isArray(status?.blockers)) {
      blockers.push(...status.blockers);
    }
  });
  return [...new Set(blockers.map((entry) => String(entry || "").trim()).filter(Boolean))];
}

function getMissingPhotos(dossier) {
  const photos = Array.isArray(dossier?.installationSnapshot?.photos)
    ? dossier.installationSnapshot.photos
    : Array.isArray(dossier?.photos)
      ? dossier.photos
      : [];
  const normalized = photos.map((photo) => normalizeText(photo?.distanceType || photo?.type || photo?.category || ""));
  const procheCount = normalized.filter((kind) => kind.includes("proche")).length;
  const hasLointaine = normalized.some((kind) => kind.includes("lointaine") || kind.includes("lointain"));
  const hasInsertion = normalized.some((kind) => kind.includes("insertion"));

  const missing = [];
  if (procheCount < 1) missing.push("photoProche1");
  if (procheCount < 2) missing.push("photoProche2");
  if (!hasLointaine) missing.push("photoLointaine");
  if (!hasInsertion) missing.push("photoInsertion");
  return missing;
}

function buildDpMissingItems(dossier) {
  const checklist = evaluateDossierInputChecklist(dossier, "missing-items");
  const items = [];
  const interventionEntries = checklist.items.filter((entry) => isBlockingDpStatus(entry.status));
  const checklistMap = {
    declarantAddress: () => createMissingItem("declarantAddress", "Adresse du declarant", "address_declarant", {
      category: "identite",
      requiredFields: ["street", "postalCode", "city", "country"]
    }),
    siteAddress: () => createMissingItem("siteAddress", "Adresse du chantier", "address_site", {
      category: "localisation",
      requiredFields: ["street", "postalCode", "city", "country"]
    }),
    gps: () => createMissingItem("gps", "Localisation GPS du chantier", "gps_map", {
      category: "localisation",
      requiredFields: ["latitude", "longitude"]
    }),
    gpsValidated: () => createMissingItem("gps", "Localisation GPS du chantier", "gps_map", {
      category: "localisation",
      requiredFields: ["latitude", "longitude"]
    }),
    parcelFound: () => createMissingItem("parcel", "Parcelle cadastrale", "parcel_selector", {
      category: "cadastre",
      requiredFields: ["section", "number", "surface"]
    }),
    parcelValidated: () => createMissingItem("parcel", "Parcelle cadastrale", "parcel_selector", {
      category: "cadastre",
      requiredFields: ["section", "number", "surface"]
    }),
    linkedQuote: () => createMissingItem("quote", "Devis concerne", "quote_selector", {
      category: "devis",
      requiredFields: ["quoteId", "quoteVersion"]
    }),
    calepinage: (status) => createMissingItem("layout", status === DP_ITEM_STATUS.OUTDATED ? "Calepinage a mettre a jour" : "Creer un calepinage", "layout_selector", {
      category: "calepinage",
      requiredFields: ["layoutId", "layoutVersion"]
    }),
    layoutId: (status) => createMissingItem("layout", status === DP_ITEM_STATUS.OUTDATED ? "Calepinage a mettre a jour" : "Creer un calepinage", "layout_selector", {
      category: "calepinage",
      requiredFields: ["layoutId", "layoutVersion"]
    }),
    layoutVersion: (status) => createMissingItem("layout", status === DP_ITEM_STATUS.OUTDATED ? "Calepinage a mettre a jour" : "Creer un calepinage", "layout_selector", {
      category: "calepinage",
      requiredFields: ["layoutId", "layoutVersion"]
    }),
    roof: (status) => createMissingItem("layout", status === DP_ITEM_STATUS.OUTDATED ? "Calepinage a mettre a jour" : "Toiture et calepinage", "layout_selector", {
      category: "calepinage",
      requiredFields: ["roofGeometries"]
    }),
    panelCount: () => createMissingItem("panelSpecs", "Nombre de panneaux", "panel_specs", {
      category: "materiel",
      requiredFields: ["panelCount", "powerKwc"]
    }),
    panelDimensions: (status) => status === DP_ITEM_STATUS.BLOCKED
      ? createMissingItem("panelSpecs", "Completer les dimensions dans la fiche produit panneau", "study_page", {
        category: "materiel",
        requiredFields: ["product.dimensions"]
      })
      : createMissingItem("panelSpecs", "Dimensions des panneaux", "panel_specs", {
        category: "materiel",
        requiredFields: ["panelWidth", "panelHeight"]
      }),
    panelSheet: (status) => status === DP_ITEM_STATUS.BLOCKED
      ? createMissingItem("panelDatasheet", "Associer la fiche technique dans la fiche produit", "study_page", {
        category: "documents",
        requiredFields: ["product.datasheetPdf"]
      })
      : createMissingItem("panelDatasheet", "Fiche technique du panneau", "datasheet", {
        category: "documents",
        requiredFields: ["datasheetDocument"]
      }),
    digitalTwin: () => createMissingItem("schema", "Digital Twin electrique", "study_page", {
      category: "schemas",
      requiredFields: ["digitalTwin"]
    }),
    singleLineDiagram: () => createMissingItem("schema", "Schema unifilaire", "study_page", {
      category: "schemas",
      requiredFields: ["singleLine"]
    }),
    principleDiagram: () => createMissingItem("schema", "Schema de principe", "study_page", {
      category: "schemas",
      requiredFields: ["principle"]
    }),
    bom: () => createMissingItem("material", "Nomenclature BOM", "study_page", {
      category: "materiel",
      requiredFields: ["bom"]
    })
  };

  interventionEntries.forEach((entry) => {
    const builder = checklistMap[entry.key];
    if (builder) items.push(builder(entry.status));
  });

  getMissingPhotos(dossier).forEach((photoCode) => {
    const labels = {
      photoProche1: "Ajouter la photo proche 1",
      photoProche2: "Ajouter la photo proche 2",
      photoLointaine: "Ajouter la photo lointaine",
      photoInsertion: "Ajouter la photo d'insertion"
    };
    items.push(createMissingItem(photoCode, labels[photoCode], "photo_upload", {
      category: "photos",
      requiredFields: ["photoFile"]
    }));
  });

  collectDpBlockers(dossier).forEach((blocker) => {
    if (blocker.includes("CERFA_REQUIRED_FIELDS_MISSING")) {
      items.push(createMissingItem("cerfaField", "Informations CERFA manquantes", "cerfa_field", {
        category: "cerfa",
        blockerCode: blocker,
        reason: "Ce champ administratif est obligatoire pour le CERFA."
      }));
    }
    if (blocker.includes("DP11_DATASHEET_MISSING")) {
      items.push(createMissingItem("panelDatasheet", "Fiche technique du panneau", "datasheet", {
        category: "documents",
        blockerCode: blocker
      }));
    }
    if (blocker.includes("DP_LAYOUT_MISSING") || blocker.includes("DP4_PANEL_COUNT_MISMATCH")) {
      items.push(createMissingItem("layout", "Calepinage manquant ou incoherent", "layout_selector", {
        category: "calepinage",
        blockerCode: blocker
      }));
    }
  });

  const unique = new Map();
  items.forEach((item) => {
    const key = `${item.code}:${item.editorType}`;
    if (!unique.has(key)) {
      unique.set(key, item);
    }
  });
  return Array.from(unique.values());
}

function clearElement(element) {
  while (element.firstChild) {
    element.removeChild(element.firstChild);
  }
}

function safeText(value, fallback = "-") {
  const text = String(value ?? "").trim();
  return text || fallback;
}

function optionalText(value) {
  const text = String(value ?? "").trim();
  if (!text || text === "-") return "";
  return text;
}

function safeNumber(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

function isQuoteEligibleForDp(quote, includeDrafts = false) {
  return isQuoteVisibleInMainLists(quote?.status || quote?.statusRaw, includeDrafts);
}

function findResolverResultForItem(item, resolverResults = []) {
  if (!item || !Array.isArray(resolverResults)) return null;
  return resolverResults.find((entry) => {
    const byLabel = String(entry?.label || "") === String(item?.label || "");
    const byKey = String(entry?.key || "") === String(item?.code || "");
    const byCode = String(entry?.missingCode || "") === String(item?.code || "");
    return byLabel || byKey || byCode;
  }) || null;
}

function requiresHumanCorrection(item, resolverResults = []) {
  if (!item) return false;
  const row = findResolverResultForItem(item, resolverResults);
  const status = String(row?.response?.status || "");
  if (DP_RESOLVER_AUTO_SUCCESS_STATUSES.has(status)) return false;
  if (DP_RESOLVER_HUMAN_STATUSES.has(status)) return true;
  if (!status) {
    return ["photo_upload", "cerfa_field", "quote_selector", "layout_selector", "study_page"].includes(String(item.editorType || ""));
  }
  if (["photo_upload", "cerfa_field", "quote_selector", "layout_selector", "study_page"].includes(String(item.editorType || ""))) {
    return true;
  }
  if (DP_RESOLVER_AUTO_SUCCESS_STATUSES.has(status)) return false;
  return false;
}

function formatMoneyFr2(value) {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(safeNumber(value));
}

function formatKwcFr2(value) {
  return `${safeNumber(value).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kWc`;
}

function formatDateFr(value) {
  if (!value) return "-";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return safeText(value, "-");
  return parsed.toLocaleString("fr-FR");
}

function formatPanelCount(value) {
  return `${Math.max(0, Math.round(safeNumber(value))).toLocaleString("fr-FR")}`;
}

function formatDateCell(value) {
  if (!value) {
    return { date: "-", time: "" };
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return { date: safeText(value, "-"), time: "" };
  }
  return {
    date: parsed.toLocaleDateString("fr-FR"),
    time: parsed.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })
  };
}

function normalizeStatusCode(status) {
  return String(status || "BROUILLON").toUpperCase().trim();
}

function isQuoteValidatedForAutoDp(quote = {}) {
  const status = normalizeText(quote?.status || quote?.statusRaw || quote?.state || "");
  if (!status) return false;
  return ["validated", "valide", "valid", "accepte", "accepted", "signed", "signe"].some((token) => status.includes(token));
}

function getStatusLabel(status) {
  const code = normalizeStatusCode(status);
  const map = {
    PIECES_A_PREPARER: "À compléter",
    DONNEES_INCOMPLETES: "À compléter",
    A_VERIFIER: "À vérifier",
    PRET_A_DEPOSER: "Prête à finaliser",
    VALIDE_INTERNE: "Prête à finaliser",
    CALEPINAGE_A_FAIRE: "À compléter",
    BROUILLON: "Brouillon",
    DEPOSE: "Déposé",
    GENERATED: "À vérifier",
    EN_ATTENTE_VALIDATION_VISUELLE: "À vérifier",
    READY: "Prête à finaliser",
    FINALISEE: "Finalisée",
    ARCHIVEE: "Archivée",
    ACCEPTEE: "Acceptée",
    REFUSEE: "Refusée"
  };
  return map[code] || safeText(status, "Brouillon");
}

function getFriendlyErrorMessage(rawMessage) {
  const message = String(rawMessage || "").trim();
  if (!message) return "";
  if (message.includes("DP_GPS_NOT_VALIDATED")) {
    return "Le point GPS du chantier n'est pas encore validé.";
  }
  if (message.includes("DP_CADASTRAL_PARCEL_NOT_VALIDATED")) {
    return "La parcelle cadastrale n'est pas encore validée.";
  }
  if (message.includes("DP_INPUTS_MISSING")) {
    return "Certaines informations sont necessaires avant de pouvoir generer la Declaration Prealable.";
  }
  if (message.includes("DP_INPUTS_IN_PROGRESS")) {
    return "Certaines donnees sont encore en cours de synchronisation.";
  }
  return message;
}

function getPreviewPieceMeta(piece) {
  return PIECE_META[String(piece || "").toUpperCase()] || { title: String(piece || ""), subtitle: "Piece du dossier DP" };
}

function getPreviewStatusFromTechnicalStatus(technicalStatus) {
  const code = String(technicalStatus || "").toUpperCase();
  if (!code || code === "NON_GENERE") return { label: "A generer", token: "a-generer" };
  if (["GENERATING", "IN_PROGRESS", "PENDING"].includes(code)) return { label: "En cours", token: "en-cours" };
  if (["GENERATED", "READY", "AVAILABLE"].includes(code)) return { label: "Generee", token: "generee" };
  if (["NEEDS_REVIEW", "A_VERIFIER"].includes(code)) return { label: "A verifier", token: "a-verifier" };
  if (["VALIDATED", "CONFORME"].includes(code)) return { label: "Conforme", token: "conforme" };
  if (["NON_CONFORME", "REJECTED"].includes(code)) return { label: "Non conforme", token: "non-conforme" };
  if (["BLOCKED", "BLOQUEE"].includes(code)) return { label: "Bloquee", token: "bloquee" };
  return { label: "A generer", token: "a-generer" };
}

/** Retourne la photo locale Street View pour une pièce DP (DP6/DP7/DP8). */
function getLocalPhotoForPiece(dossier, piece) {
  const pieceUpper = String(piece).toUpperCase();
  // Lire d'abord depuis la clé dédiée SV (jamais écrasée par refreshDossierInputs).
  const svCaptures = readSvCapturesV1(dossier?.projectId);
  if (pieceUpper === "DP7") {
    if (svCaptures?.near?.dataUrl) return svCaptures.near;
    const photos = Array.isArray(dossier?.photos) ? dossier.photos : [];
    return photos.find(p => p.category === "photoProche1" && p.source === "streetview-integrated") || null;
  }
  if (pieceUpper === "DP8") {
    if (svCaptures?.far?.dataUrl) return svCaptures.far;
    const photos = Array.isArray(dossier?.photos) ? dossier.photos : [];
    return photos.find(p => p.category === "photoLointaine" && p.source === "streetview-integrated") || null;
  }
  if (pieceUpper === "DP6") {
    // Multi-montages : retourner le premier validé
    if (Array.isArray(dossier?.dp6Montages) && dossier.dp6Montages.length > 0) {
      const firstValid = dossier.dp6Montages.find(m => m?.dataUrl);
      if (firstValid) return firstValid;
    }
    if (dossier?.dp6PhotoMontage?.dataUrl) return dossier.dp6PhotoMontage;
    if (svCaptures?.dp6?.dataUrl) return svCaptures.dp6;
    if (svCaptures?.near?.dataUrl) return svCaptures.near;
    const photos = Array.isArray(dossier?.photos) ? dossier.photos : [];
    return photos.find(p => p.category === "photoProche1" && p.source === "streetview-integrated") || null;
  }
  return null;
}

function getPreviewPieceStatus(dossier, piece) {
  const generated = dossier?.generated || {};
  const pieceStatuses = generated.dpPiecesStatus || {};
  const key = String(piece || "").toLowerCase();
  const visual = dossier?.validation?.visual || {};
  const decision = String(visual?.[`${key}Decision`] || "").toUpperCase();

  if (decision === "NON_CONFORME") return { label: "Non conforme", token: "non-conforme" };
  if (decision === "CONFORME") return { label: "Conforme", token: "conforme" };
  if (decision === "CONFORME_AUTO") return { label: "Conforme (auto)", token: "conforme" };

  if (String(piece).toUpperCase() === "CERFA") {
    return generated?.cerfaPdfBase64
      ? { label: "Generee", token: "generee" }
      : { label: "A generer", token: "a-generer" };
  }

  const technical = String(pieceStatuses?.[piece]?.status || "").toUpperCase();
  if (technical) {
    return getPreviewStatusFromTechnicalStatus(technical);
  }
  if (piecePreviewExists(dossier, piece)) {
    return { label: "Generee", token: "generee" };
  }
  // Photo locale Street View disponible pour DP6/DP7/DP8.
  if (["DP6", "DP7", "DP8"].includes(String(piece).toUpperCase())) {
    const local = getLocalPhotoForPiece(dossier, piece);
    if (local?.dataUrl) return { label: "Photo locale", token: "generee" };
  }
  return { label: "A generer", token: "a-generer" };
}

function renderDossierSummaryCompact(dossier) {
  const checklist = evaluateDossierInputChecklist(dossier, "summary");
  const calepinageItem = checklist.items.find((item) => item.key === "calepinage");
  const panels = checklist.panels || getCanonicalDpPanelCountV1(dossier);
  const fields = [
    ["Client", safeText(dossier?.clientSnapshot?.fullName || dossier?.clientSnapshot?.name, "Non renseigne")],
    ["Adresse chantier", safeText(dossier?.quoteSnapshot?.address || dossier?.clientSnapshot?.address, "Non renseigne")],
    ["Devis", `${safeText(dossier?.quoteSnapshot?.reference, "Non renseigne")} - V${safeText(dossier?.quoteVersion || dossier?.quoteSnapshot?.quoteVersion || 1, "1")}`],
    ["Puissance", dossier?.quoteSnapshot?.powerKwc ? formatKwcFr2(dossier.quoteSnapshot.powerKwc) : "Recherche automatique en cours"],
    ["Panneaux (devis)", panels.panelCount ? formatPanelCount(panels.panelCount) : "Recherche automatique en cours"],
    ["Panneaux positionnés", panels.panelCountLayout ? formatPanelCount(panels.panelCountLayout) : "-"],
    ["Calepinage", getChecklistStatusLabel(calepinageItem?.status)],
    ["Version DP", getStatusLabel(dossier?.status || "BROUILLON")]
  ];

  const box = document.createElement("section");
  box.className = "dp-dossier-summary";
  const title = document.createElement("h4");
  title.textContent = "DOSSIER EN COURS";
  box.appendChild(title);
  if (panels.layoutIncomplete) {
    const warn = document.createElement("p");
    warn.className = "dp-panel-count-warning";
    warn.style.cssText = "margin:4px 0 8px;padding:6px 10px;border-radius:6px;background:#fff8e1;border:1px solid #f0ad4e;color:#7a4100;font-size:12px;font-weight:600;";
    warn.textContent = `⚠ ${panels.warning}. Quantité contractuelle retenue : ${panels.panelCountQuoted} (devis).`;
    box.appendChild(warn);
  }
  const grid = document.createElement("div");
  grid.className = "dp-dossier-summary-grid";
  fields.forEach(([label, value]) => {
    const card = document.createElement("div");
    card.className = "dp-dossier-summary-card";
    const strong = document.createElement("strong");
    strong.textContent = label;
    const span = document.createElement("span");
    span.textContent = safeText(value, "Non renseigne");
    card.appendChild(strong);
    card.appendChild(span);
    grid.appendChild(card);
  });
  box.appendChild(grid);
  return box;
}

function getVisualValidationState(dossier) {
  const visual = dossier?.validation?.visual || {};
  return {
    dp1: visual.dp1 === true,
    dp2: visual.dp2 === true,
    dp4: visual.dp4 === true,
    dp1Decision: safeText(visual.dp1Decision, "").toUpperCase(),
    dp2Decision: safeText(visual.dp2Decision, "").toUpperCase(),
    dp4Decision: safeText(visual.dp4Decision, "").toUpperCase(),
    dp1Comment: safeText(visual.dp1Comment, ""),
    dp2Comment: safeText(visual.dp2Comment, ""),
    dp4Comment: safeText(visual.dp4Comment, ""),
    updatedAt: visual.updatedAt || null,
    updatedBy: visual.updatedBy || null
  };
}

function piecePreviewExists(dossier, key) {
  const delivery = dossier?.generated?.visualDelivery || {};
  const upper = String(key || "").toUpperCase();
  const lower = String(key || "").toLowerCase();
  return Boolean(delivery?.[`${lower}PdfBase64`] || delivery?.[`${lower}PngBase64`] || delivery?.[`${upper}PdfBase64`] || delivery?.[`${upper}PngBase64`]);
}

function shouldAutoValidateVisualPiece(dossier, key) {
  const lower = String(key || "").toLowerCase();
  const upper = lower.toUpperCase();
  const visual = dossier?.validation?.visual || {};
  const decision = String(visual?.[`${lower}Decision`] || "").toUpperCase();
  if (decision === "NON_CONFORME") return false;
  if (decision === "CONFORME") return false;
  if (!piecePreviewExists(dossier, lower)) return false;

  const pieceStatuses = dossier?.generated?.dpPiecesStatus || {};
  const statusRow = pieceStatuses?.[upper] || pieceStatuses?.[lower] || {};
  const status = String(statusRow?.status || "").toUpperCase();
  // Auto-valider dès qu'une pièce est générée, même avec des avertissements non bloquants.
  const autoSafeStatuses = new Set(["", "GENERATED", "READY", "AVAILABLE", "VALIDATED", "CONFORME", "A_REGENERER"]);
  return autoSafeStatuses.has(status);
}

function applyAutoVisualValidationFromGeneratedPieces(dossier, actor = "dp-mairie-auto") {
  if (!dossier || typeof dossier !== "object") return { changed: false, updatedKeys: [] };
  const keys = ["dp1", "dp2", "dp4"];
  const updatedKeys = [];

  dossier.validation = dossier.validation || { status: "BROUILLON", items: [] };
  dossier.validation.visual = dossier.validation.visual || {};
  dossier.validation.items = Array.isArray(dossier.validation.items) ? dossier.validation.items : [];

  keys.forEach((key) => {
    if (!shouldAutoValidateVisualPiece(dossier, key)) return;
    dossier.validation.visual[key] = true;
    dossier.validation.visual[`${key}Decision`] = "CONFORME_AUTO";
    if (!String(dossier.validation.visual[`${key}Comment`] || "").trim()) {
      dossier.validation.visual[`${key}Comment`] = "Validation automatique: aperçu généré sans alerte technique bloquante.";
    }
    const upper = key.toUpperCase();
    if (!dossier.validation.items.includes(upper)) {
      dossier.validation.items.push(upper);
    }
    updatedKeys.push(key);
  });

  if (!updatedKeys.length) return { changed: false, updatedKeys: [] };

  dossier.validation.visual.updatedAt = new Date().toISOString();
  dossier.validation.visual.updatedBy = actor;
  return { changed: true, updatedKeys };
}

function isPieceVisualValidationComplete(dossier, key) {
  const visual = getVisualValidationState(dossier);
  const lower = String(key || "").toLowerCase();
  const decision = String(visual?.[`${lower}Decision`] || "").toUpperCase();
  const comment = String(visual?.[`${lower}Comment`] || "").trim();
  const checked = visual?.[lower] === true;
  return piecePreviewExists(dossier, key)
    && checked
    && ["CONFORME", "CONFORME_AUTO"].includes(decision)
    && comment.length > 0;
}

function isVisualValidationComplete(dossier) {
  return ["dp1", "dp2", "dp4"].every((key) => isPieceVisualValidationComplete(dossier, key));
}

function getStatusClassToken(status) {
  return normalizeText(normalizeStatusCode(status)) || "brouillon";
}

function normalizeText(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function pointFromAny(value) {
  if (!value) return null;
  if (Array.isArray(value) && value.length >= 2) {
    const x = Number(value[0]);
    const y = Number(value[1]);
    return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
  }
  if (typeof value === "object") {
    const x = Number(value.x ?? value.lat ?? value.latitude ?? null);
    const y = Number(value.y ?? value.lng ?? value.longitude ?? value.lon ?? null);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      return { x, y };
    }
  }
  return null;
}

function polygonFromAny(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => pointFromAny(entry))
    .filter((point) => point && Number.isFinite(point.x) && Number.isFinite(point.y));
}

function centroid(points) {
  const list = Array.isArray(points) ? points : [];
  if (!list.length) return null;
  let sx = 0;
  let sy = 0;
  let count = 0;
  list.forEach((point) => {
    const x = Number(point?.x);
    const y = Number(point?.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    sx += x;
    sy += y;
    count += 1;
  });
  if (!count) return null;
  return { x: sx / count, y: sy / count };
}

function pointToLatLon(point, fallback = null) {
  const x = Number(point?.x);
  const y = Number(point?.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;

  const asLatLon = { latitude: x, longitude: y };
  const asLonLat = { latitude: y, longitude: x };

  const isValid = (coords) => Number.isFinite(coords.latitude)
    && Number.isFinite(coords.longitude)
    && coords.latitude >= -90
    && coords.latitude <= 90
    && coords.longitude >= -180
    && coords.longitude <= 180;

  const inFranceLikeBounds = (coords) => coords.latitude >= 40
    && coords.latitude <= 52
    && coords.longitude >= -6
    && coords.longitude <= 11;

  if (isValid(asLatLon) && !isValid(asLonLat)) return asLatLon;
  if (isValid(asLonLat) && !isValid(asLatLon)) return asLonLat;

  if (isValid(asLatLon) && isValid(asLonLat)) {
    if (inFranceLikeBounds(asLonLat) && !inFranceLikeBounds(asLatLon)) return asLonLat;
    if (inFranceLikeBounds(asLatLon) && !inFranceLikeBounds(asLonLat)) return asLatLon;

    const fallbackLat = Number(fallback?.latitude);
    const fallbackLon = Number(fallback?.longitude);
    if (Number.isFinite(fallbackLat) && Number.isFinite(fallbackLon)) {
      const d1 = Math.abs(asLatLon.latitude - fallbackLat) + Math.abs(asLatLon.longitude - fallbackLon);
      const d2 = Math.abs(asLonLat.latitude - fallbackLat) + Math.abs(asLonLat.longitude - fallbackLon);
      return d2 < d1 ? asLonLat : asLatLon;
    }
    return asLatLon;
  }

  return null;
}

function inferPanelCountFromQuoteItems(items) {
  const rows = Array.isArray(items) ? items : [];
  const panelRows = rows.filter((item) => {
    const family = normalizeText(item?.productFamily || "");
    const label = normalizeText(`${item?.designation || ""} ${item?.description || ""}`);
    return family.includes("panel") || label.includes("panneau") || label.includes("photovolta");
  });
  if (!panelRows.length) return 0;
  return panelRows.reduce((sum, item) => sum + Math.max(0, Number(item?.quantity || 0)), 0);
}

function hasDatasheetDocument(dossier) {
  return Boolean(
    Array.isArray(dossier?.technicalDocuments)
    && dossier.technicalDocuments.some((doc) => /fiche|datasheet|module|panneau/i.test(String(doc?.name || doc?.type || doc?.title || "")))
  );
}

function toMetersFromAnyDimension(rawValue) {
  const value = Number(rawValue);
  if (!Number.isFinite(value) || value <= 0) return null;
  if (value > 100) return value / 1000;
  if (value > 10) return value / 100;
  return value;
}

function parsePanelDimensionsFromText(value) {
  const text = String(value || "").replace(/,/g, ".");
  if (!text.trim()) return null;
  const explicit = text.match(/(\d{3,4}(?:\.\d+)?)\s*[x×]\s*(\d{3,4}(?:\.\d+)?)(?:\s*[x×]\s*(\d{1,4}(?:\.\d+)?))?\s*mm/i);
  if (explicit) {
    const a = Number(explicit[1]);
    const b = Number(explicit[2]);
    const c = explicit[3] ? Number(explicit[3]) : null;
    const widthM = Math.min(a, b) / 1000;
    const heightM = Math.max(a, b) / 1000;
    const thicknessM = Number.isFinite(c) && c > 0 ? c / 1000 : null;
    return { widthM, heightM, thicknessM, source: "text_mm_pattern" };
  }

  const generic = text.match(/(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)(?:\s*[x×]\s*(\d+(?:\.\d+)?))?/i);
  if (!generic) return null;
  const a = toMetersFromAnyDimension(generic[1]);
  const b = toMetersFromAnyDimension(generic[2]);
  const c = generic[3] ? toMetersFromAnyDimension(generic[3]) : null;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const widthM = Math.min(a, b);
  const heightM = Math.max(a, b);
  const thicknessM = Number.isFinite(c) ? c : null;
  return { widthM, heightM, thicknessM, source: "text_generic_pattern" };
}

function pickPanelLineItem(quotation = {}, quoteSnapshot = {}) {
  const qItems = Array.isArray(quotation?.items) ? quotation.items : [];
  const sItems = Array.isArray(quoteSnapshot?.items) ? quoteSnapshot.items : [];
  const items = qItems.length ? qItems : sItems;
  const candidates = items.filter((item) => {
    const family = normalizeText(item?.productFamily || "");
    const text = normalizeText(`${item?.designation || ""} ${item?.description || ""} ${item?.productName || ""}`);
    return family.includes("panel") || text.includes("panneau") || text.includes("photovolta") || text.includes("module");
  });
  if (!candidates.length) return null;
  return candidates.sort((a, b) => Number(b?.quantity || 0) - Number(a?.quantity || 0))[0] || null;
}

function tokenizeForMatch(value) {
  const normalized = normalizeText(value);
  if (!normalized) return [];
  return normalized
    .split(" ")
    .map((token) => token.trim())
    .filter((token) => token.length >= 3 && !/^\d+$/.test(token));
}

function findPanelProductInCatalog(products = [], hints = {}) {
  const list = Array.isArray(products) ? products : [];
  if (!list.length) return null;
  const selectedProductId = String(hints?.selectedProductId || "").trim();
  if (selectedProductId) {
    const byId = list.find((item) => String(item?.productId || "").trim() === selectedProductId);
    if (byId) return byId;
  }

  const mergedLabel = normalizeText([
    hints?.panelLabel,
    hints?.designation,
    hints?.description,
    hints?.model,
    hints?.brand,
    hints?.sku,
    hints?.supplierReference
  ].filter(Boolean).join(" "));

  const hintTokens = new Set(tokenizeForMatch(mergedLabel));
  if (!hintTokens.size) return null;

  let best = null;
  let bestScore = 0;
  list.forEach((item) => {
    const productLabel = normalizeText(`${item?.designation || ""} ${item?.model || ""} ${item?.brand || ""} ${item?.sku || ""} ${item?.supplierReference || ""}`);
    const productTokens = tokenizeForMatch(productLabel);
    if (!productTokens.length) return;
    let score = 0;
    productTokens.forEach((token) => {
      if (hintTokens.has(token)) score += 1;
    });
    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  });

  return bestScore >= 2 ? best : null;
}

function bbox(points) {
  const list = Array.isArray(points) ? points : [];
  if (!list.length) return null;
  const xs = list.map((point) => Number(point.x)).filter(Number.isFinite);
  const ys = list.map((point) => Number(point.y)).filter(Number.isFinite);
  if (!xs.length || !ys.length) return null;
  return {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys)
  };
}

function pointInPolygon(point, polygon) {
  const p = pointFromAny(point);
  const ring = polygonFromAny(polygon);
  if (!p || ring.length < 3) return false;
  const x = p.x;
  const y = p.y;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const xi = ring[i].x;
    const yi = ring[i].y;
    const xj = ring[j].x;
    const yj = ring[j].y;
    const intersects = ((yi > y) !== (yj > y))
      && (x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-12) + xi);
    if (intersects) inside = !inside;
  }
  return inside;
}

function polygonArea(points) {
  const ring = polygonFromAny(points);
  if (ring.length < 3) return 0;
  let area2 = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    area2 += (ring[j].x * ring[i].y) - (ring[i].x * ring[j].y);
  }
  return Math.abs(area2) / 2;
}

function normalizeAreaScore(value, reference = 1) {
  const v = Number(value);
  const r = Math.max(1e-9, Number(reference) || 1);
  if (!Number.isFinite(v) || v <= 0) return 0;
  return Math.max(0, Math.min(1, v / r));
}

function mapSvgFromGeoContext(geo = {}) {
  const parcelCandidates = Array.isArray(geo.cadastralParcels) ? geo.cadastralParcels : [];
  const selectedGeometry = polygonFromAny(geo.selectedParcelGeometry);
  const roofPolygons = Array.isArray(geo.roofGeometries)
    ? geo.roofGeometries.map((roof) => polygonFromAny(roof?.points)).filter((ring) => ring.length)
    : [];
  const buildingPolygon = polygonFromAny(geo.buildingGeometry);
  const gpsPoint = pointFromAny({ x: geo.gpsLatitude, y: geo.gpsLongitude });

  const allPoints = [];
  parcelCandidates.forEach((parcel) => allPoints.push(...polygonFromAny(parcel?.geometry)));
  allPoints.push(...selectedGeometry);
  roofPolygons.forEach((roof) => allPoints.push(...roof));
  allPoints.push(...buildingPolygon);
  if (gpsPoint) allPoints.push(gpsPoint);

  const fullBounds = bbox(allPoints);
  if (!fullBounds) {
    return "";
  }

  const width = 900;
  const height = 520;
  const pad = 24;
  const dx = Math.max(fullBounds.maxX - fullBounds.minX, 1e-9);
  const dy = Math.max(fullBounds.maxY - fullBounds.minY, 1e-9);

  const toSvg = (point) => {
    const x = pad + ((point.x - fullBounds.minX) / dx) * (width - pad * 2);
    const y = height - pad - ((point.y - fullBounds.minY) / dy) * (height - pad * 2);
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  };

  const parcelPolys = parcelCandidates.map((parcel) => {
    const poly = polygonFromAny(parcel?.geometry || []);
    if (!poly.length) return "";
    return `<polygon points="${poly.map(toSvg).join(" ")}" fill="#d9f0d4" stroke="#2f7d32" stroke-width="1.4" opacity="0.55"></polygon>`;
  }).join("\n");

  const selectedPoly = selectedGeometry.length
    ? `<polygon points="${selectedGeometry.map(toSvg).join(" ")}" fill="#fff0b2" stroke="#cf7b00" stroke-width="3" opacity="0.85"></polygon>`
    : "";

  const roofSvg = roofPolygons.map((roof) => `<polygon points="${roof.map(toSvg).join(" ")}" fill="#ffd4a8" stroke="#bf5d00" stroke-width="2" opacity="0.85"></polygon>`).join("\n");
  const buildingSvg = buildingPolygon.length
    ? `<polygon points="${buildingPolygon.map(toSvg).join(" ")}" fill="#b9b2aa" stroke="#6c6257" stroke-width="1.5" opacity="0.95"></polygon>`
    : "";

  const gpsSvg = gpsPoint
    ? (() => {
      const [cx, cy] = toSvg(gpsPoint).split(",");
      return `<circle cx="${cx}" cy="${cy}" r="6" fill="#d40000" stroke="#7f0000" stroke-width="2"></circle>`;
    })()
    : "";

  return `
  <svg viewBox="0 0 ${width} ${height}" class="dp-geo-map-svg" role="img" aria-label="Carte de contrôle géographique">
    <rect x="0" y="0" width="${width}" height="${height}" fill="#eef3f7"></rect>
    ${parcelPolys}
    ${selectedPoly}
    ${buildingSvg}
    ${roofSvg}
    ${gpsSvg}
    <text x="20" y="24" fill="#0f2437" font-size="14" font-family="Arial">Contrôle géographique: GPS, toiture, bâtiment, parcelles</text>
  </svg>`;
}

function toOuiNon(value) {
  return value ? "OUI" : "NON";
}

/**
 * Regle metier DP: la quantite contractuelle de panneaux vient exclusivement du devis.
 * Le calepinage ne fournit que la geometrie (positions, toitures, orientation).
 */
export function getCanonicalDpPanelCountV1(dossier = {}) {
  const quote = dossier?.quoteSnapshot || {};
  const layoutSnapshot = dossier?.layoutSnapshot || {};
  const geo = dossier?.dpGeoContext || {};

  const panelCountQuoted = Math.max(
    safeNumber(quote?.panelCount),
    safeNumber(quote?.summary?.panelCount)
  );
  const panelCountLayout = Math.max(
    Array.isArray(geo?.panelGeometries) ? geo.panelGeometries.length : 0,
    safeNumber(layoutSnapshot?.panelCount)
  );

  const layoutIncomplete = panelCountQuoted > 0 && panelCountLayout > 0 && panelCountLayout !== panelCountQuoted;
  return {
    panelCount: panelCountQuoted || panelCountLayout,
    panelCountQuoted,
    panelCountLayout,
    source: panelCountQuoted > 0 ? "DEVIS" : "CALEPINAGE",
    layoutIncomplete,
    warning: layoutIncomplete
      ? `Calepinage incomplet : ${panelCountQuoted} panneaux au devis, ${panelCountLayout} panneaux positionnés`
      : ""
  };
}

function computeDpUnifiedBusinessState(dossier, consumer = "unknown") {
  const geo = dossier?.dpGeoContext || {};
  const validation = geo?.validation || {};
  const quote = dossier?.quoteSnapshot || {};
  const layoutSnapshot = dossier?.layoutSnapshot || {};
  const resolvedTechnicalData = dossier?.resolvedTechnicalData || {};
  const resolvedPanelDimensions = resolvedTechnicalData?.panelDimensions || {};
  const client = dossier?.clientSnapshot || {};
  const generated = dossier?.generated || {};
  const roofs = Array.isArray(geo.roofGeometries) ? geo.roofGeometries : [];
  const panelGeometries = Array.isArray(geo.panelGeometries) ? geo.panelGeometries : [];
  const layoutValidated = layoutSnapshot?.isValidated === true
    || Boolean(layoutSnapshot?.layoutValidatedAt || layoutSnapshot?.validatedAt)
    // Un panelCount > 0 dans le snapshot de calepinage est une preuve suffisante.
    || Number(layoutSnapshot?.panelCount || quote?.panelCount || panelGeometries.length) > 0;
  const layoutIdResolved = dossier?.layoutId || geo?.layoutId || layoutSnapshot?.layoutId || layoutSnapshot?.id || quote?.layoutId || "";
  const layoutVersionResolved = Number(
    dossier?.layoutVersion
    || geo?.layoutVersion
    || layoutSnapshot?.layoutVersion
    || layoutSnapshot?.version
    || quote?.layoutVersion
    || 0
  );
  const gpsLat = Number(geo.gpsLatitude);
  const gpsLon = Number(geo.gpsLongitude);
  const hasGpsCoords = Number.isFinite(gpsLat) && Number.isFinite(gpsLon);
  const gpsValidated = validation.gpsValidated === true;
  const quoteLayoutId = String(quote?.layoutId || "").trim();
  const quoteLayoutVersion = Number(quote?.layoutVersion || 0);
  const hasLayoutReference = Boolean(String(layoutIdResolved).trim() && Number(layoutVersionResolved) > 0);
  const pieceStatuses = generated?.dpPiecesStatus || {};
  const layoutRegenerationRequired = ["DP2", "DP4", "DP6"].some((piece) => String(pieceStatuses?.[piece]?.status || "").toUpperCase() === "A_REGENERER");
  const layoutRefMismatch = Boolean(
    hasLayoutReference
    && quoteLayoutId
    && quoteLayoutVersion > 0
    && (String(layoutIdResolved).trim() !== quoteLayoutId || Number(layoutVersionResolved) !== Number(quoteLayoutVersion))
  );

  let layoutStatus = DP_ITEM_STATUS.NOT_AVAILABLE;
  if (layoutValidated) {
    layoutStatus = (layoutRegenerationRequired || layoutRefMismatch) ? DP_ITEM_STATUS.OUTDATED : DP_ITEM_STATUS.VALIDATED;
  } else if (hasLayoutReference) {
    layoutStatus = DP_ITEM_STATUS.IN_PROGRESS;
  }

  const panelCountFromLayout = Number(layoutSnapshot?.panelCount || 0);
  const canonicalPanels = getCanonicalDpPanelCountV1(dossier);
  const panelCount = canonicalPanels.panelCount;
  const panelWidth = Number(
    resolvedPanelDimensions?.panelWidthM
    || resolvedPanelDimensions?.panelWidth
    || quote?.panelWidthM
    || quote?.panelWidth
    || quote?.moduleWidth
    || layoutSnapshot?.panelWidthM
    || layoutSnapshot?.panelWidth
    || 0
  );
  const panelHeight = Number(
    resolvedPanelDimensions?.panelHeightM
    || resolvedPanelDimensions?.panelHeight
    || quote?.panelHeightM
    || quote?.panelHeight
    || quote?.moduleHeight
    || layoutSnapshot?.panelHeightM
    || layoutSnapshot?.panelHeight
    || 0
  );
  const panelDimensionsOk = Number.isFinite(panelWidth) && panelWidth > 0 && Number.isFinite(panelHeight) && panelHeight > 0;
  const panelDimensionsOutdated = !panelDimensionsOk && [DP_ITEM_STATUS.VALIDATED, DP_ITEM_STATUS.OUTDATED].includes(layoutStatus) && panelCount > 0;
  const panelResolution = (quote?.dpPanelResolution && typeof quote.dpPanelResolution === "object") ? quote.dpPanelResolution : {};
  const panelDimensionsUnresolvedBySource = panelResolution?.dimensionsStatus === "unresolved";
  const panelDatasheetUnresolvedBySource = panelResolution?.datasheetStatus === "unresolved";

  const panelSheetOk = Boolean(
    Array.isArray(dossier?.technicalDocuments)
    && dossier.technicalDocuments.some((doc) => /fiche|datasheet|module|panneau/i.test(String(doc?.name || doc?.type || doc?.title || "")))
  );
  const insights = dossier?.autonomousInsights || {};
  const digitalTwinOk = insights.digitalTwinAvailable === true;
  const singleLineOk = insights.singleLineDiagramAvailable === true;
  const principleOk = insights.principleDiagramAvailable === true;
  const bomOk = insights.bomAvailable === true;
  const hasDeclarantAddress = Boolean(String(client?.address || "").trim() || (String(client?.postalCode || "").trim() && String(client?.city || "").trim()));
  const hasSiteAddress = Boolean(
    String(geo?.siteAddress || quote?.address || client?.address || "").trim()
    && String(geo?.sitePostalCode || client?.postalCode || "").trim()
    && String(geo?.siteCity || client?.city || "").trim()
  );

  const gpsStatus = (hasGpsCoords || gpsValidated) ? DP_ITEM_STATUS.VALIDATED : DP_ITEM_STATUS.NOT_AVAILABLE;
  const parcelFoundStatus = Array.isArray(geo.cadastralParcels) && geo.cadastralParcels.length ? DP_ITEM_STATUS.VALIDATED : DP_ITEM_STATUS.NOT_AVAILABLE;
  const parcelValidatedStatus = validation.cadastralValidated === true ? DP_ITEM_STATUS.VALIDATED : DP_ITEM_STATUS.NOT_AVAILABLE;
  const linkedQuoteStatus = Boolean(dossier?.quoteId || quote?.quoteId || quote?.reference) ? DP_ITEM_STATUS.VALIDATED : DP_ITEM_STATUS.NOT_AVAILABLE;
  const linkedQuoteKnown = linkedQuoteStatus === DP_ITEM_STATUS.VALIDATED;
  const calepinageStatus = layoutStatus;
  const roofStatus = [DP_ITEM_STATUS.VALIDATED, DP_ITEM_STATUS.OUTDATED, DP_ITEM_STATUS.IN_PROGRESS].includes(layoutStatus)
    ? layoutStatus
    : (roofs.length > 0 ? DP_ITEM_STATUS.IN_PROGRESS : DP_ITEM_STATUS.NOT_AVAILABLE);
  const panelCountStatus = panelCount > 0
    ? ([DP_ITEM_STATUS.OUTDATED].includes(layoutStatus) ? DP_ITEM_STATUS.OUTDATED : DP_ITEM_STATUS.VALIDATED)
    : ([DP_ITEM_STATUS.VALIDATED, DP_ITEM_STATUS.OUTDATED].includes(layoutStatus) ? DP_ITEM_STATUS.OUTDATED : DP_ITEM_STATUS.NOT_AVAILABLE);
  const panelDimensionsStatus = panelDimensionsOk
    ? ([DP_ITEM_STATUS.OUTDATED].includes(layoutStatus) ? DP_ITEM_STATUS.OUTDATED : DP_ITEM_STATUS.VALIDATED)
    : (panelDimensionsOutdated
      ? DP_ITEM_STATUS.OUTDATED
      : (linkedQuoteKnown
        ? (panelDimensionsUnresolvedBySource ? DP_ITEM_STATUS.BLOCKED : DP_ITEM_STATUS.IN_PROGRESS)
        : DP_ITEM_STATUS.NOT_AVAILABLE));
  const panelSheetStatus = panelSheetOk
    ? DP_ITEM_STATUS.VALIDATED
    : (linkedQuoteKnown
      ? (panelDatasheetUnresolvedBySource ? DP_ITEM_STATUS.BLOCKED : DP_ITEM_STATUS.IN_PROGRESS)
      : DP_ITEM_STATUS.NOT_AVAILABLE);
  const digitalTwinStatus = digitalTwinOk ? DP_ITEM_STATUS.VALIDATED : DP_ITEM_STATUS.NOT_AVAILABLE;
  const singleLineStatus = singleLineOk ? DP_ITEM_STATUS.VALIDATED : DP_ITEM_STATUS.NOT_AVAILABLE;
  const principleStatus = principleOk ? DP_ITEM_STATUS.VALIDATED : DP_ITEM_STATUS.NOT_AVAILABLE;
  const bomStatus = bomOk ? DP_ITEM_STATUS.VALIDATED : DP_ITEM_STATUS.NOT_AVAILABLE;

  const studyStatus = dossier?.installationSnapshot ? DP_ITEM_STATUS.VALIDATED : DP_ITEM_STATUS.NOT_AVAILABLE;
  const dpStatus = String(dossier?.status || detectDossierStatus(dossier) || "BROUILLON");

  const statuses = {
    declarantAddress: hasDeclarantAddress ? DP_ITEM_STATUS.VALIDATED : DP_ITEM_STATUS.NOT_AVAILABLE,
    siteAddress: hasSiteAddress ? DP_ITEM_STATUS.VALIDATED : DP_ITEM_STATUS.NOT_AVAILABLE,
    gps: gpsStatus,
    gpsValidated: gpsStatus,
    parcelFound: parcelFoundStatus,
    parcelValidated: parcelValidatedStatus,
    linkedQuote: linkedQuoteStatus,
    calepinage: calepinageStatus,
    roof: roofStatus,
    layoutId: calepinageStatus,
    layoutVersion: calepinageStatus,
    panelCount: panelCountStatus,
    panelDimensions: panelDimensionsStatus,
    panelSheet: panelSheetStatus,
    digitalTwin: digitalTwinStatus,
    singleLineDiagram: singleLineStatus,
    principleDiagram: principleStatus,
    bom: bomStatus
  };

  const trace = {
    layoutId: String(layoutIdResolved || ""),
    layoutVersion: Number(layoutVersionResolved || 0),
    studyStatus,
    layoutStatus: calepinageStatus,
    dpStatus
  };

  const auditRows = [
    {
      key: "calepinage",
      requested: "Toiture et calepinage",
      source: "layout.isValidated + layoutId/layoutVersion",
      exists: [DP_ITEM_STATUS.VALIDATED, DP_ITEM_STATUS.OUTDATED, DP_ITEM_STATUS.IN_PROGRESS].includes(calepinageStatus),
      status: calepinageStatus,
      action: calepinageStatus === DP_ITEM_STATUS.NOT_AVAILABLE ? "intervention_utilisateur" : "recuperation_automatique"
    },
    {
      key: "panelDimensions",
      requested: "Dimensions des panneaux",
      source: "quotation.summary OU fiche produit panneau",
      exists: panelDimensionsStatus === DP_ITEM_STATUS.VALIDATED,
      status: panelDimensionsStatus,
      action: panelDimensionsStatus === DP_ITEM_STATUS.BLOCKED ? "intervention_utilisateur" : "recuperation_automatique"
    },
    {
      key: "panelSheet",
      requested: "Fiche technique panneau",
      source: "documents projet OU fiche produit panneau",
      exists: panelSheetStatus === DP_ITEM_STATUS.VALIDATED,
      status: panelSheetStatus,
      action: panelSheetStatus === DP_ITEM_STATUS.BLOCKED ? "intervention_utilisateur" : "recuperation_automatique"
    },
    {
      key: "digitalTwin",
      requested: "Digital Twin electrique",
      source: "projectState.digitalTwinElectricalV1 / electrical",
      exists: digitalTwinStatus === DP_ITEM_STATUS.VALIDATED,
      status: digitalTwinStatus,
      action: digitalTwinStatus === DP_ITEM_STATUS.NOT_AVAILABLE ? "intervention_utilisateur" : "recuperation_automatique"
    },
    {
      key: "singleLineDiagram",
      requested: "Schema unifilaire",
      source: "Digital Twin electrique",
      exists: singleLineStatus === DP_ITEM_STATUS.VALIDATED,
      status: singleLineStatus,
      action: singleLineStatus === DP_ITEM_STATUS.NOT_AVAILABLE ? "intervention_utilisateur" : "recuperation_automatique"
    },
    {
      key: "principleDiagram",
      requested: "Schema de principe",
      source: "Digital Twin electrique",
      exists: principleStatus === DP_ITEM_STATUS.VALIDATED,
      status: principleStatus,
      action: principleStatus === DP_ITEM_STATUS.NOT_AVAILABLE ? "intervention_utilisateur" : "recuperation_automatique"
    },
    {
      key: "bom",
      requested: "Nomenclature BOM",
      source: "Digital Twin electrique / material.bom",
      exists: bomStatus === DP_ITEM_STATUS.VALIDATED,
      status: bomStatus,
      action: bomStatus === DP_ITEM_STATUS.NOT_AVAILABLE ? "intervention_utilisateur" : "recuperation_automatique"
    }
  ];

  if (typeof window !== "undefined") {
    const entry = {
      ts: new Date().toISOString(),
      consumer,
      trace,
      statuses: {
        calepinage: calepinageStatus,
        roof: roofStatus,
        panelCount: panelCountStatus,
        panelDimensions: panelDimensionsStatus
      },
      auditRows
    };
    window.__DP_STATUS_AUDIT_LOGS__ = Array.isArray(window.__DP_STATUS_AUDIT_LOGS__) ? window.__DP_STATUS_AUDIT_LOGS__ : [];
    window.__DP_STATUS_AUDIT_LOGS__.push(entry);
    if (window.__DP_STATUS_AUDIT_LOGS__.length > 200) {
      window.__DP_STATUS_AUDIT_LOGS__.shift();
    }
    try {
      console.info("[dp-status-audit]", entry);
    } catch {
      // Ignore browser console failures.
    }
  }

  return { statuses, trace, auditRows };
}

function evaluateDossierInputChecklist(dossier, consumer = "checklist") {
  const unified = computeDpUnifiedBusinessState(dossier, consumer);
  const statuses = unified.statuses;

  const items = [
    { key: "declarantAddress", label: "Adresse du declarant", status: statuses.declarantAddress, ok: isChecklistOkStatus(statuses.declarantAddress) },
    { key: "siteAddress", label: "Adresse du chantier", status: statuses.siteAddress, ok: isChecklistOkStatus(statuses.siteAddress) },
    { key: "gps", label: "Localisation GPS du chantier", status: statuses.gps, ok: isChecklistOkStatus(statuses.gps) },
    { key: "gpsValidated", label: "Position GPS confirmee", status: statuses.gpsValidated, ok: isChecklistOkStatus(statuses.gpsValidated) },
    { key: "parcelFound", label: "Parcelle cadastrale trouvee", status: statuses.parcelFound, ok: isChecklistOkStatus(statuses.parcelFound) },
    { key: "parcelValidated", label: "Parcelle cadastrale validee", status: statuses.parcelValidated, ok: isChecklistOkStatus(statuses.parcelValidated) },
    { key: "linkedQuote", label: "Devis concerne", status: statuses.linkedQuote, ok: isChecklistOkStatus(statuses.linkedQuote) },
    { key: "calepinage", label: "Toiture et calepinage", status: statuses.calepinage, ok: isChecklistOkStatus(statuses.calepinage) },
    { key: "layoutId", label: "Calepinage associe", status: statuses.layoutId, ok: isChecklistOkStatus(statuses.layoutId) },
    { key: "layoutVersion", label: "Version calepinage", status: statuses.layoutVersion, ok: isChecklistOkStatus(statuses.layoutVersion) },
    { key: "roof", label: "Toiture detectee", status: statuses.roof, ok: isChecklistOkStatus(statuses.roof) },
    { key: "panelCount", label: "Nombre de panneaux", status: statuses.panelCount, ok: isChecklistOkStatus(statuses.panelCount) },
    { key: "panelDimensions", label: "Dimensions des panneaux", status: statuses.panelDimensions, ok: isChecklistOkStatus(statuses.panelDimensions) },
    { key: "panelSheet", label: "Fiche technique du panneau", status: statuses.panelSheet, ok: isChecklistOkStatus(statuses.panelSheet) }
    // digitalTwin, singleLineDiagram, principleDiagram, bom retirés : non requis pour la DP administrative.
  ];

  const blocking = items.filter((item) => isBlockingDpStatus(item.status));
  const outdated = items.filter((item) => item.status === DP_ITEM_STATUS.OUTDATED);
  const inProgress = items.filter((item) => item.status === DP_ITEM_STATUS.IN_PROGRESS);
  return {
    items,
    missing: blocking,
    blocking,
    outdated,
    inProgress,
    ready: blocking.length === 0,
    trace: unified.trace,
    auditRows: Array.isArray(unified.auditRows) ? unified.auditRows : []
  };
}

function projectStorageKey(projectId) {
  return `${DP_STORAGE_PREFIX}:${projectId}`;
}

function svCapturesStorageKey(projectId) {
  return `${DP_STORAGE_PREFIX}:${projectId}:sv-captures`;
}

function readSvCapturesV1(projectId) {
  if (!projectId) return {};
  return readDpStateV1(svCapturesStorageKey(projectId)) || {};
}

function writeSvCapturesV1(projectId, captures) {
  if (!projectId) return;
  writeDpStateV1(svCapturesStorageKey(projectId), captures || {}, projectId);
}

function loadStoredProjects() {
  if (!window?.localStorage) return [];
  const rows = [];
  for (let index = 0; index < window.localStorage.length; index += 1) {
    const key = window.localStorage.key(index);
    if (!key || !key.startsWith(`${DP_STORAGE_PREFIX}:`) || key === DP_LAST_KEY) continue;
    const parsed = readDpStateV1(key);
    if (parsed && typeof parsed === "object") {
      rows.push(parsed);
    }
  }
  return rows;
}

function saveStoredProject(payload) {
  if (!window?.localStorage || !payload?.projectId) return;
  const snapshot = {
    ...payload,
    updatedAt: new Date().toISOString(),
    version: Number(payload.version || 1)
  };
  const storageKey = projectStorageKey(snapshot.projectId);
  writeDpStateV1(storageKey, snapshot, snapshot.projectId);
  window.localStorage.setItem(DP_LAST_KEY, storageKey);
  auditDpStorageV1(snapshot.projectId, storageKey);
}

function getStoredProject(projectId) {
  if (!window?.localStorage || !projectId) return null;
  return readDpStateV1(projectStorageKey(projectId));
}

async function apiJson(path, options = {}) {
  const response = await fetch(path, {
    method: options.method || "GET",
    headers: {
      "Content-Type": "application/json",
      "X-SCTD-User-Id": "dp-mairie-ui",
      "X-SCTD-Permissions": "crm.clients.read,crm.clients.update,crm.clients.documents.read,crm.clients.documents.write,supplier.wattuneed.read"
    },
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const rawDetail = String(body?.detail || body?.message || body?.error || `HTTP ${response.status}`);
    // Traduire les erreurs de quota de services externes en message clair.
    const friendlyError = rawDetail.toLowerCase().includes("quota")
      ? `Le quota du service externe est dépassé. Certaines fonctions (géocodage, cadastre, cartes) sont temporairement indisponibles. (${rawDetail})`
      : rawDetail;
    throw new Error(friendlyError);
  }
  return body;
}

function makeCard(title, bodyText, tone = "neutral") {
  const card = document.createElement("section");
  card.className = `dp-card dp-card--${tone}`;
  const heading = document.createElement("h4");
  heading.textContent = title;
  const body = document.createElement("p");
  body.textContent = bodyText;
  card.appendChild(heading);
  card.appendChild(body);
  return card;
}

function createStatusBadge(status) {
  const badge = document.createElement("span");
  badge.className = `dp-status dp-status--${getStatusClassToken(status)}`;
  badge.textContent = getStatusLabel(status);
  return badge;
}

function detectDossierStatus(dossier) {
  const generated = dossier?.generated;
  const cerfaVisible = Boolean(generated?.cerfaPdfBase64);
  const piecesStatus = dossier?.generated?.dpPiecesStatus || {};
  const hasBlockingPiece = REQUIRED_PIECES.some((piece) => {
    const pieceStatus = String(piecesStatus?.[piece]?.status || "").toUpperCase();
    return pieceStatus === "BLOCKED" || pieceStatus === "NEEDS_REVIEW";
  });
  if (!dossier?.quoteId) return "BROUILLON";
  if (!dossier?.layoutId) return "CALEPINAGE_A_FAIRE";
  if (!cerfaVisible) return "PIECES_A_PREPARER";
  if (hasBlockingPiece) return "A_VERIFIER";
  // Validation visuelle : ne bloque pas si toutes les pièces ont été auto-validées.
  if (generated?.visualDelivery && !isVisualValidationComplete(dossier)) {
    const visual = dossier?.validation?.visual || {};
    const autoValidated = ["dp1", "dp2", "dp4"].every(k => ["CONFORME", "CONFORME_AUTO"].includes(String(visual[`${k}Decision`] || "").toUpperCase()));
    if (!autoValidated) return "EN_ATTENTE_VALIDATION_VISUELLE";
  }
  if (dossier?.depositReadiness?.readyToDeposit) return "PRET_A_DEPOSER";
  return "VALIDE_INTERNE";
}

function buildRowSearchBlob(row) {
  return normalizeText([
    row?.fullName,
    row?.company,
    row?.email,
    row?.phone,
    row?.address,
    row?.postalCode,
    row?.city,
    row?.projectReference,
    row?.clientReference,
    row?.reference
  ].join(" "));
}

/**
 * buildDpContextV1 — objet de contexte unifié pour la génération DP.
 * Agrège toutes les données disponibles dans le dossier en une source unique.
 */
function buildDpContextV1(dossier) {
  const geo = dossier?.dpGeoContext || {};
  const client = dossier?.clientSnapshot || {};
  const quote = dossier?.quoteSnapshot || {};
  const layout = dossier?.layoutSnapshot || {};
  const photos = Array.isArray(dossier?.photos) ? dossier.photos : [];
  const products = dossier?.resolvedTechnicalData || {};
  const generated = dossier?.generated || {};

  const gpsLat = Number(geo.gpsLatitude);
  const gpsLon = Number(geo.gpsLongitude);
  const hasGps = Number.isFinite(gpsLat) && Number.isFinite(gpsLon);
  const parcel = geo.selectedParcel || (Array.isArray(geo.cadastralParcels) ? geo.cadastralParcels[0] : null);

  const photosByType = {
    proche: photos.filter(p => String(p?.distanceType || p?.type || p?.category || "").toLowerCase().includes("proche")),
    lointaine: photos.filter(p => String(p?.distanceType || p?.type || p?.category || "").toLowerCase().includes("lointain")),
    insertion: photos.filter(p => String(p?.distanceType || p?.type || p?.category || "").toLowerCase().includes("insertion"))
  };

  return {
    client: {
      fullName: client.fullName || [client.firstName, client.lastName].filter(Boolean).join(" ") || "",
      address: client.address || "",
      postalCode: client.postalCode || "",
      city: client.city || "",
      email: client.email || "",
      phone: client.phone || ""
    },
    project: {
      reference: dossier?.reference || dossier?.projectId || "",
      projectId: dossier?.projectId || "",
      quoteId: dossier?.quoteId || "",
      quoteVersion: dossier?.quoteVersion || 1
    },
    address: {
      site: geo.siteAddress || client.address || "",
      postalCode: geo.sitePostalCode || client.postalCode || "",
      city: geo.siteCity || client.city || "",
      country: geo.siteCountry || "France"
    },
    gps: hasGps ? { latitude: gpsLat, longitude: gpsLon, validated: geo?.validation?.gpsValidated === true } : null,
    cadastralParcel: parcel ? {
      section: parcel.section || geo.parcelSection || "",
      number: parcel.number || geo.parcelNumber || "",
      surface: parcel.surface || geo.parcelArea || null,
      commune: parcel.commune || geo.siteCity || "",
      insee: parcel.insee || ""
    } : null,
    layout: {
      layoutId: dossier?.layoutId || layout?.layoutId || "",
      panelCount: Number(quote?.panelCount || layout?.panelCount || 0),
      powerKwc: Number(quote?.powerKwc || layout?.powerKwc || 0),
      roofGeometries: Array.isArray(geo.roofGeometries) ? geo.roofGeometries : [],
      panelGeometries: Array.isArray(geo.panelGeometries) ? geo.panelGeometries : []
    },
    panels: {
      panelWidth: Number(products?.panelDimensions?.panelWidthM || 0),
      panelHeight: Number(products?.panelDimensions?.panelHeightM || 0),
      panelLabel: String(quote?.panelLabel || ""),
      datasheetUrl: String(products?.panelDatasheet?.downloadUrl || "")
    },
    photos: photosByType,
    generated: {
      hasCerfa: Boolean(generated?.cerfaPdfBase64),
      hasDP1: Boolean(generated?.dpPiecesStatus?.DP1),
      hasDP2: Boolean(generated?.dpPiecesStatus?.DP2),
      hasDP4: Boolean(generated?.dpPiecesStatus?.DP4),
      hasDP6: Boolean(generated?.dpPiecesStatus?.DP6),
      hasDP7: Boolean(generated?.dpPiecesStatus?.DP7),
      hasDP8: Boolean(generated?.dpPiecesStatus?.DP8),
      hasDP11: Boolean(generated?.dpPiecesStatus?.DP11)
    },
    dataAvailability: {
      hasGps,
      hasParcel: Boolean(parcel),
      hasLayout: Boolean(dossier?.layoutId),
      hasPanels: Number(quote?.panelCount || 0) > 0,
      hasPhotoProche: photosByType.proche.length > 0,
      hasPhotoLointaine: photosByType.lointaine.length > 0,
      hasPhotoInsertion: photosByType.insertion.length > 0,
      hasPanelDatasheet: Boolean(products?.panelDatasheet?.downloadUrl || products?.panelDatasheet?.content),
      hasAddress: Boolean(geo.siteAddress || client.address)
    }
  };
}

function normalizeQuote(quote, fallbackProjectReference = "") {
  const totals = quote?.totals || quote?.quotationTotals || {};
  const quoteVersion = Number(quote?.quoteVersion || quote?.version || quote?.quote_version || quote?.revision || 1);
  const quoteId = quote?.quoteId || quote?.id || quote?.reference || quote?.quoteReference || fallbackProjectReference;
  const quoteNumber = quote?.quoteNumber || quote?.reference || quote?.quoteReference || quote?.id || "-";
  const inferredPanelCount = Math.max(
    safeNumber(quote?.panelCount || quote?.summary?.panelCount || quote?.rawQuote?.panelCount || quote?.totals?.panelCount),
    inferPanelCountFromQuoteItems(quote?.items || quote?.rawQuote?.items)
  );
  return {
    id: quoteId,
    quoteId,
    quoteNumber,
    reference: quoteNumber,
    version: quoteVersion,
    quoteVersion,
    date: quote?.date || quote?.createdAt || quote?.updatedAt || null,
    status: quote?.status || "draft",
    totalHt: safeNumber(totals.ht || totals.totalHt || quote?.totalHt),
    vat: safeNumber(totals.vat || totals.totalVat || quote?.totalVat),
    totalTtc: safeNumber(totals.ttc || totals.totalTtc || quote?.totalTtc),
    powerKwc: safeNumber(quote?.powerKwc || quote?.installedPowerKwp || quote?.power || quote?.summary?.powerKwc),
    panelCount: inferredPanelCount,
    battery: Boolean(quote?.battery || quote?.withBattery),
    panelLabel: safeText(quote?.panelLabel || quote?.productName || quote?.panel || quote?.material),
    inverterLabel: safeText(quote?.inverterLabel || quote?.inverter || quote?.onduleur),
    batteryLabel: safeText(quote?.batteryLabel || quote?.battery || quote?.accumulator),
    address: String(quote?.siteAddress || quote?.address || quote?.chantierAddress || "").trim(),
    layoutId: quote?.layoutId || quote?.summary?.layoutId || quote?.layout?.id || null,
    layoutVersion: Number(quote?.layoutVersion || quote?.summary?.layoutVersion || quote?.layout?.version || 1)
  };
}

function normalizeClientRow(row) {
  return {
    clientId: row?.clientId || row?.id || "",
    projectId: row?.projectId || row?.project?.id || "",
    projectReference: row?.projectReference || row?.reference || row?.clientReference || row?.projectId || "-",
    clientReference: row?.clientReference || row?.reference || row?.clientId || row?.id || "-",
    fullName: row?.fullName || `${row?.firstName || ""} ${row?.lastName || ""}`.trim() || "Client",
    firstName: row?.firstName || "",
    lastName: row?.lastName || "",
    company: row?.company || "",
    email: row?.email || "",
    phone: row?.phone || "",
    address: row?.address || "",
    postalCode: row?.postalCode || "",
    city: row?.city || "",
    status: row?.status || "PROSPECT",
    updatedAt: row?.updatedAt || null,
    installationPowerKwc: safeNumber(row?.installationPowerKwc || row?.powerKwc),
    remainingToPay: safeNumber(row?.remainingToPay),
    quotations: Array.isArray(row?.quotations) ? row.quotations.map((quote) => normalizeQuote(quote, row?.projectReference)) : [],
    supplierOrders: Array.isArray(row?.supplierOrders) ? row.supplierOrders : [],
    documents: Array.isArray(row?.documents) ? row.documents : [],
    sourceRow: row
  };
}

/**
 * Calcule le centroïde géographique d'un polygone de toiture V41.
 * Retourne { latitude, longitude, source } ou null si pas de toiture valide.
 */
function computeRoofV41Centroid(roofGeometries = []) {
  for (const roof of roofGeometries) {
    const raw = roof?.pointsLatLng || roof?.points || roof?.latLngs || [];
    const points = Array.isArray(raw) ? raw.filter(p =>
      Number.isFinite(Number(p?.lat ?? p?.[0])) && Number.isFinite(Number(p?.lng ?? p?.lon ?? p?.[1]))
    ).map(p => ({
      lat: Number(p?.lat ?? p?.[0]),
      lng: Number(p?.lng ?? p?.lon ?? p?.[1])
    })) : [];

    if (points.length < 3) continue;

    // Centroïde simple (moyenne des sommets) — valide pour des polygones convexes/proches.
    const sumLat = points.reduce((s, p) => s + p.lat, 0) / points.length;
    const sumLng = points.reduce((s, p) => s + p.lng, 0) / points.length;
    if (Number.isFinite(sumLat) && Number.isFinite(sumLng)) {
      return { latitude: sumLat, longitude: sumLng, source: "roof-v41-centroid", pointCount: points.length };
    }
  }

  // Fallback : essayer depuis le layoutV41State global s'il est disponible.
  try {
    const v41State = window.__SCTD_ROOF_V41__?.state?.state;
    const v41Roofs = Array.isArray(v41State?.roofs) ? v41State.roofs : [];
    for (const roof of v41Roofs) {
      const pts = Array.isArray(roof?.pointsLatLng) ? roof.pointsLatLng.filter(p =>
        Number.isFinite(Number(p?.lat)) && Number.isFinite(Number(p?.lng))
      ) : [];
      if (pts.length < 3) continue;
      const lat = pts.reduce((s, p) => s + Number(p.lat), 0) / pts.length;
      const lng = pts.reduce((s, p) => s + Number(p.lng), 0) / pts.length;
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        return { latitude: lat, longitude: lng, source: "roof-v41-live-state", pointCount: pts.length };
      }
    }
  } catch {
    // Pas de V41 state disponible (ex. : environnement test).
  }

  return null;
}

function extractProjectGeoContext(projectState = {}, clientRow = {}, quote = {}) {
  const layout = projectState?.calepinageV41 || projectState?.layoutV41 || projectState?.layout || {};
  const dpContext = projectState?.dpMairieV1 || {};
  const geoValidation = dpContext?.geoValidation || {};
  const cadastre = projectState?.cadastre || {};
  const site = projectState?.site || {};
  const layoutAddress = layout?.address || {};
  const layoutGps = layout?.gps || {};
  const gps = projectState?.gps || layoutGps || {};
  const siteAddressObj = site?.address || {};
  const siteAddress = site?.address?.line1
    || site?.address?.line
    || layoutAddress?.line1
    || layoutAddress?.line
    || layout?.siteAddress
    || quote?.address
    || clientRow?.address
    || "";
  const sitePostalCode = site?.address?.postalCode
    || layoutAddress?.postalCode
    || clientRow?.postalCode
    || "";
  const siteCity = site?.address?.city
    || layoutAddress?.city
    || clientRow?.city
    || "";

  // Priorité GPS : 1. centroïde Roof V41 · 2. GPS layout · 3. cadastre · 4. null
  const roofGeometries = Array.isArray(layout?.roofs) ? layout.roofs
    : Array.isArray(layout?.roofPolygons) ? layout.roofPolygons : [];
  const roofGps = computeRoofV41Centroid(roofGeometries);

  const resolvedGpsLat = roofGps?.latitude ?? gps?.latitude ?? cadastre?.latitude ?? null;
  const resolvedGpsLon = roofGps?.longitude ?? gps?.longitude ?? cadastre?.longitude ?? null;
  const resolvedGpsSource = roofGps ? "roof-v41-centroid" : (gps?.latitude ? "layout_gps" : (cadastre?.latitude ? "cadastre" : "unknown"));

  return {
    projectId: clientRow?.projectId || projectState?.projectId || "",
    clientId: clientRow?.clientId || projectState?.crm?.client?.clientId || "",
    quoteId: quote?.quoteId || quote?.id || quote?.reference || "",
    layoutId: quote?.layoutId || layout?.layoutId || layout?.id || clientRow?.projectId || "",
    layoutVersion: quote?.layoutVersion || layout?.version || 1,
    siteAddress,
    sitePostalCode,
    siteCity,
    gpsLatitude: resolvedGpsLat,
    gpsLongitude: resolvedGpsLon,
    gpsSource: resolvedGpsSource,
    roofGps: roofGps || null,
    mapCenter: layout?.mapCenter || layout?.map?.center || null,
    mapZoom: layout?.mapZoom || layout?.map?.zoom || null,
    roofGeometries,
    buildingGeometry: layout?.buildingGeometry || layout?.building?.geometry || site?.buildingGeometry || [],
    panelGeometries: Array.isArray(layout?.panels) ? layout.panels : [],
    addressLatitude: siteAddressObj?.latitude ?? projectState?.project?.siteAddress?.latitude ?? null,
    addressLongitude: siteAddressObj?.longitude ?? projectState?.project?.siteAddress?.longitude ?? null,
    geocodedLatitude: siteAddressObj?.latitude ?? null,
    geocodedLongitude: siteAddressObj?.longitude ?? null,
    siteCoordinates: {
      latitude: siteAddressObj?.latitude ?? projectState?.project?.siteAddress?.latitude ?? null,
      longitude: siteAddressObj?.longitude ?? projectState?.project?.siteAddress?.longitude ?? null
    },
    cadastralParcels: Array.isArray(cadastre?.parcels) ? cadastre.parcels : [],
    selectedParcel: cadastre?.selectedParcel || null,
    selectedParcelGeometry: cadastre?.selectedParcel?.geometry?.polygon || cadastre?.geometry?.polygon || cadastre?.polygon || [],
    parcelSection: cadastre?.selectedParcel?.section || cadastre?.section || "",
    parcelNumber: cadastre?.selectedParcel?.number || cadastre?.number || "",
    parcelArea: cadastre?.selectedParcel?.surface || cadastre?.surface || cadastre?.areaM2 || null,
    northBearing: site?.northDeg ?? 0,
    validation: {
      gpsValidated: geoValidation?.gpsValidated === true,
      gpsValidatedAt: geoValidation?.gpsValidatedAt || null,
      gpsValidatedBy: geoValidation?.gpsValidatedBy || null,
      cadastralValidated: geoValidation?.cadastralValidated === true,
      cadastralValidatedAt: geoValidation?.cadastralValidatedAt || null,
      cadastralValidatedBy: geoValidation?.cadastralValidatedBy || null
    }
  };
}

function buildDossierSnapshotFromSelection(clientRow, quote, folder = null) {
  const projectState = folder?.projectState || {};
  const quotation = projectState?.quotation || quote?.sourceQuote || {};
  const layout = projectState?.calepinageV41 || projectState?.layoutV41 || projectState?.layout || {};
  const dpState = projectState?.dpMairieV1 || {};
  const installation = projectState?.installation || {};
  const clientInfo = folder?.clientInfo || projectState?.crm?.client || {};
  const geoContext = extractProjectGeoContext(projectState, clientRow, quote);
  const resolvedProjectId = folder?.projectId || clientRow?.projectId || "";
  const resolvedProjectReference = folder?.projectReference || clientRow?.projectReference || "-";

  return {
    id: resolvedProjectId,
    reference: resolvedProjectReference,
    clientId: clientRow.clientId,
    projectId: resolvedProjectId,
    quoteId: quote?.quoteId || quote?.id || quote?.reference || "",
    quoteVersion: quote?.quoteVersion || quote?.version || 1,
    layoutId: quote?.layoutId || layout?.layoutId || layout?.id || clientRow.projectId,
    layoutVersion: quote?.layoutVersion || layout?.version || 1,
    // Calcul du statut depuis le layoutId réel du devis, pas du projet (peut être vide).
    status: detectDossierStatus({ quoteId: quote?.quoteId || quote?.id || quote?.reference, layoutId: quote?.layoutId || layout?.layoutId || layout?.id || clientRow.projectId, generated: null }),
    currentVersion: 1,
    clientSnapshot: {
      ...clientInfo,
      fullName: clientInfo?.fullName || [clientInfo?.firstName, clientInfo?.lastName].filter(Boolean).join(" ") || clientRow?.fullName || "",
      firstName: clientInfo?.firstName || clientRow?.firstName || "",
      lastName: clientInfo?.lastName || clientRow?.lastName || "",
      address: clientInfo?.address || clientRow?.address || "",
      postalCode: clientInfo?.postalCode || clientRow?.postalCode || "",
      city: clientInfo?.city || clientRow?.city || "",
      email: clientInfo?.email || clientRow?.email || "",
      phone: clientInfo?.phone || clientRow?.phone || "",
    },
    quoteSnapshot: {
      ...quote,
      // Ancrer explicitement clientId/projectId dans le snapshot pour éviter toute contamination.
      _clientId: clientRow?.clientId || quote?._clientId || "",
      _projectId: resolvedProjectId || quote?._projectId || "",
      _compositeKey: `${clientRow?.clientId || '?'}:${quote?.quoteId || quote?.reference || '?'}:v${quote?.quoteVersion || quote?.version || 1}`
    },
    installationSnapshot: installation,
    layoutSnapshot: layout,
    cadastralData: projectState?.cadastre || {},
    dpGeoContext: geoContext,
    photos: Array.isArray(projectState?.photos) ? projectState.photos : [],
    technicalDocuments: Array.isArray(projectState?.documents) ? projectState.documents : [],
    resolvedTechnicalData: (dpState?.resolvedTechnicalData && typeof dpState.resolvedTechnicalData === "object") ? dpState.resolvedTechnicalData : {},
    predictivePreparation: (dpState?.predictivePreparation && typeof dpState.predictivePreparation === "object") ? dpState.predictivePreparation : null,
    cerfa: null,
    pieces: [],
    validation: { status: "BROUILLON", items: [] },
    depositReadiness: { status: "BLOCKED", blockers: ["DOSSIER_NON_GENERE"], readyToDeposit: false },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    createdBy: "dp-mairie-ui",
    updatedBy: "dp-mairie-ui",
    source: {
      clientReference: clientRow.clientReference,
      projectReference: resolvedProjectReference,
      quoteReference: quote?.quoteNumber || quote?.reference || "",
      folderProjectStateVersion: folder?.projectStateVersion || 0
    }
  };
}

function extractProjectQuotesFromFolder(folder, fallbackQuotes = []) {
  const projectState = folder?.projectState || {};
  const quotation = projectState?.quotation || {};
  const savedQuotes = Array.isArray(quotation?.savedQuotes) ? quotation.savedQuotes : [];
  const normalizedSaved = savedQuotes.map((item) => normalizeQuote(item, folder?.projectReference || ""));
  const merged = [...normalizedSaved];

  (Array.isArray(fallbackQuotes) ? fallbackQuotes : []).forEach((quote) => {
    const normalized = normalizeQuote(quote, folder?.projectReference || "");
    const key = `${normalized.quoteId || normalized.id}-${normalized.quoteVersion || normalized.version}`;
    if (!merged.some((entry) => `${entry.quoteId || entry.id}-${entry.quoteVersion || entry.version}` === key)) {
      merged.push(normalized);
    }
  });

  return merged.sort((a, b) => {
    const byVersion = Number(b.quoteVersion || b.version || 0) - Number(a.quoteVersion || a.version || 0);
    if (byVersion !== 0) return byVersion;
    return String(b.date || "").localeCompare(String(a.date || ""));
  });
}

export function createDpMairieWorkspace(options = {}) {
  const pageRoot = options.pageRoot;
  const getState = typeof options.getState === "function" ? options.getState : () => ({});
  const onOpenPage = typeof options.onOpenPage === "function" ? options.onOpenPage : () => {};
  const openStudyQuote = typeof options.openStudyQuote === "function" ? options.openStudyQuote : () => {};
  const openLayout = typeof options.openLayout === "function" ? options.openLayout : () => {};
  const openClient = typeof options.openClient === "function" ? options.openClient : () => {};

  // Import dynamique du module Street View/Annotations (non bloquant).
  let dpSvModule = null;
  let dpSvModuleLoadError = "";
  let dpSvModuleLoading = true;
  import("./DpStreetViewAnnotation.js?cb=20260811-photomontage-keep-edit-after-validate-v27")
    .then((mod) => {
      dpSvModule = mod;
      dpSvModuleLoadError = "";
      dpSvModuleLoading = false;
      // Le module Street View est chargé en asynchrone : forcer un render
      // garantit l'affichage de la section photomontage si l'utilisateur est déjà en étape 3.
      try { render(); } catch {}
    })
    .catch((error) => {
      dpSvModuleLoadError = error instanceof Error ? error.message : "Chargement du module Street View impossible.";
      dpSvModuleLoading = false;
      try { render(); } catch {}
    });

  function buildDefaultQuickPhotoMontageDraft(overrides = {}) {
    return {
      mode: "idle", // idle | editor
      imageDataUrl: "",
      imageMimeType: "",
      imageName: "",
      panelCountManual: "",
      gridRows: 0,
      gridCols: 0,
      gridMask: null,
      gridPickerOpen: false,
      layoutScaleX: 1,
      layoutScaleY: 1,
      panelFillX: 1,
      panelFillY: 1,
      panelOrientation: "portrait",
      panelCountSource: "manual",
      linkedProjectId: "",
      montageState: null,
      finalDataUrl: "",
      savedAt: "",
      ...(overrides || {})
    };
  }

  let quickPhotoMontageDraft = buildDefaultQuickPhotoMontageDraft();

  function getQuickMontageStorageKey(projectId = "") {
    const pid = String(projectId || "").trim();
    return pid ? `${DP_STORAGE_PREFIX}:${pid}:quick-photomontage` : DP_QUICK_MONTAGE_TEMP_KEY;
  }

  function readQuickMontage(projectId = "") {
    if (!window?.localStorage) return null;
    return readDpStateV1(getQuickMontageStorageKey(projectId));
  }

  function saveQuickMontage(payload, projectId = "") {
    if (!window?.localStorage) return;
    const snapshot = {
      ...(payload || {}),
      updatedAt: new Date().toISOString(),
      linkedProjectId: String(projectId || payload?.linkedProjectId || "")
    };
    writeDpStateV1(getQuickMontageStorageKey(projectId), snapshot, snapshot.linkedProjectId);
  }

  function copyQuickMontageToDossier(projectId) {
    const pid = String(projectId || "").trim();
    if (!pid || !window?.localStorage) return;
    const temp = readQuickMontage("");
    if (!temp?.finalDataUrl) return;
    const next = { ...temp, linkedProjectId: pid, movedAt: new Date().toISOString() };
    saveQuickMontage(next, pid);
  }

  function clearQuickMontageStorage(projectId = "") {
    if (!window?.localStorage) return;
    const pid = String(projectId || "").trim();
    window.localStorage.removeItem(getQuickMontageStorageKey(""));
    if (pid) {
      window.localStorage.removeItem(getQuickMontageStorageKey(pid));
    }
  }

  function resetQuickPhotoMontage(projectId = "") {
    const pid = String(projectId || "").trim();
    clearQuickMontageStorage(pid);

    const dossier = getSelectedDossier();
    if (dossier) {
      delete dossier.dp6PhotoMontage;
      if (Array.isArray(dossier.dp6Montages)) {
        dossier.dp6Montages = dossier.dp6Montages.filter((entry) => String(entry?.montageId || "") !== "quick-photomontage");
      }
      if (Array.isArray(dossier.photos)) {
        dossier.photos = dossier.photos.filter((photo) => String(photo?.origin || "") !== "quick-photomontage");
      }
      if (dossier.installationSnapshot) {
        dossier.installationSnapshot.photos = dossier.photos;
      }
      saveAndRefreshDossiers(dossier);
    }

    quickPhotoMontageDraft = buildDefaultQuickPhotoMontageDraft({ linkedProjectId: pid });
    state.error = "Photomontage réinitialisé.";
    render();
  }

  const state = {
    loading: true,
    error: "",
    filter: "active",
    search: "",
    quoteSearch: "",
    includeDraftQuotes: true,
    archiveSearch: "",
    clients: [],
    dossiers: [],
    selectedClientId: "",
    selectedProjectId: "",
    selectedQuoteId: "",
    selectedDossierId: "",
    wizardOpen: false,
    wizardStep: 1,
    selectedClientRow: null,
    selectedProjectRow: null,
    selectedProjectQuotes: [],
    selectedQuote: null,
    selectedQuoteCandidate: null,
    selectedFolder: null,
    generated: null,
    activePieceDialog: null,
    activeMissingEditor: null,
    activeTab: "information",
    lastPreviewUrl: "",
    showArchives: false,
    autoSaveLabel: "",
    autoPipelineRunning: false,
    autoPipelinePending: false,
    autoPipelineLastBlocking: "",
    autoResolverRunning: false,
    autoResolverLastKey: "",
    autoWizardAdvanceKey: "",
    autoFinalizationAttemptKey: "",
    proactivePreparationKeys: {}
  };

  function setError(message) {
    state.error = String(message || "");
  }

  function markAutoSaved() {
    const now = new Date();
    state.autoSaveLabel = `Brouillon enregistré à ${now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`;
  }

  function saveAndRefreshDossiers(dossier) {
    if (!dossier) return;
    // Quantite contractuelle (devis) et quantite reellement positionnee restent distinctes.
    const panels = getCanonicalDpPanelCountV1(dossier);
    dossier.contractualPanelCount = panels.panelCountQuoted;
    dossier.renderedPanelCount = panels.panelCountLayout;
    dossier.panelCountSource = panels.source;
    dossier.layoutPanelCountIncomplete = panels.layoutIncomplete;
    saveStoredProject(dossier);
    markAutoSaved();
    state.dossiers = loadStoredProjects();
  }

  function setWizardStep(step) {
    const dossier = getSelectedDossier();
    if (dossier) {
      saveAndRefreshDossiers(dossier);
    }
    state.wizardOpen = true;
    state.wizardStep = step;
    render();
  }

  function openCorrectionTab(tabKey, dossier = null) {
    if (dossier?.projectId) {
      state.selectedDossierId = dossier.projectId;
    }
    state.wizardOpen = false;
    state.activeTab = tabKey;
    render();
  }

  function ensureDossierGeoContext(dossier) {
    if (!dossier.dpGeoContext || typeof dossier.dpGeoContext !== "object") {
      dossier.dpGeoContext = extractProjectGeoContext(state.selectedFolder?.projectState || {}, state.selectedClientRow || {}, dossier.quoteSnapshot || {});
    }
    // Bootstrapper GPS + parcelles depuis cadastralData si dpGeoContext est vide.
    const catData = dossier.cadastralData || {};
    const geo = dossier.dpGeoContext;
    if (!Number.isFinite(Number(geo.gpsLatitude)) && Number.isFinite(Number(catData.latitude))) {
      geo.gpsLatitude = Number(catData.latitude);
      geo.gpsLongitude = Number(catData.longitude);
      geo.hasGps = true;
      geo.gpsSource = "cadastral-data";
    }
    if (!Array.isArray(geo.cadastralParcels) || !geo.cadastralParcels.length) {
      const catParcels = Array.isArray(catData.parcels) ? catData.parcels : [];
      if (catParcels.length) geo.cadastralParcels = catParcels;
    }
    if (!geo.selectedParcel && (catData.selectedParcel || (Array.isArray(geo.cadastralParcels) && geo.cadastralParcels.length === 1))) {
      const parcel = catData.selectedParcel || geo.cadastralParcels?.[0];
      if (parcel) {
        geo.selectedParcel = parcel;
        geo.selectedParcelGeometry = geo.selectedParcelGeometry || polygonFromAny(parcel?.geometry);
        geo.parcelSection = geo.parcelSection || String(parcel?.section || parcel?.properties?.section || "");
        geo.parcelNumber = geo.parcelNumber || String(parcel?.number || parcel?.numero || parcel?.properties?.numero || "");
        geo.parcelArea = geo.parcelArea || Number(parcel?.surface || parcel?.contenance || parcel?.properties?.contenance || 0) || null;
      }
    }
    // Adresse chantier depuis le client si absente.
    if (!geo.siteAddress && dossier.clientSnapshot?.address) {
      geo.siteAddress = dossier.clientSnapshot.address;
      geo.sitePostalCode = dossier.clientSnapshot.postalCode || "";
      geo.siteCity = dossier.clientSnapshot.city || "";
    }
    if (!dossier.dpGeoContext.validation || typeof dossier.dpGeoContext.validation !== "object") {
      dossier.dpGeoContext.validation = {
        gpsValidated: false, gpsValidatedAt: null, gpsValidatedBy: null,
        cadastralValidated: false, cadastralValidatedAt: null, cadastralValidatedBy: null
      };
    }
    return dossier.dpGeoContext;
  }

  function markPiecesToRegenerate(dossier, affectedPieces = []) {
    if (!dossier) return;
    const pieces = Array.isArray(affectedPieces) ? affectedPieces.map((piece) => String(piece || "").toUpperCase()).filter(Boolean) : [];
    dossier.toRegeneratePieces = [...new Set([...(dossier.toRegeneratePieces || []), ...pieces])];
    dossier.generated = dossier.generated || {};
    dossier.generated.dpPiecesStatus = dossier.generated.dpPiecesStatus || {};
    pieces.forEach((piece) => {
      const previous = dossier.generated.dpPiecesStatus[piece] || {};
      dossier.generated.dpPiecesStatus[piece] = {
        ...previous,
        status: "A_REGENERER",
        updatedAt: new Date().toISOString(),
        warnings: [...new Set([...(previous.warnings || []), "Donnee modifiee: regeneration requise"])],
        blockers: previous.blockers || []
      };
    });
  }

  function buildDpLayoutValidationRequest(dossier) {
    if (!dossier) return null;
    const appState = getState() || {};
    const currentProjectId = String(appState?.crmPersistence?.projectId || appState?.project?.id || "").trim();
    const quote = dossier.quoteSnapshot || {};
    const projectId = String(dossier.projectId || currentProjectId || "").trim();
    return {
      source: "dp-mairie",
      mode: "dp-layout-validation",
      projectId,
      clientId: String(dossier.clientId || ""),
      quoteId: String(dossier.quoteId || quote.quoteId || quote.id || ""),
      quoteReference: String(quote.reference || quote.quoteNumber || ""),
      quoteVersion: Number(dossier.quoteVersion || quote.quoteVersion || quote.version || 1),
      dossierReference: String(dossier.reference || ""),
      clientName: String(dossier.clientSnapshot?.fullName || dossier.clientSnapshot?.name || "Client"),
      layoutId: String(dossier.layoutId || quote.layoutId || projectId || ""),
      layoutVersion: Number(dossier.layoutVersion || quote.layoutVersion || 1),
    };
  }

  function openLayoutForDpValidation(dossier) {
    const request = buildDpLayoutValidationRequest(dossier);
    if (typeof window !== "undefined") {
      window.__dpMairieLayoutValidationContext = request;
    }
    openLayout(request);
  }

  async function applyLayoutValidationResult(payload = {}) {
    const projectId = String(payload?.projectId || state.selectedDossierId || "").trim();
    if (!projectId) {
      return { ok: false, reason: "PROJECT_ID_MISSING" };
    }
    const dossier = getStoredProject(projectId);
    if (!dossier) {
      return { ok: false, reason: "DOSSIER_NOT_FOUND" };
    }

    const nextLayoutId = String(payload?.layoutId || dossier.layoutId || dossier.quoteSnapshot?.layoutId || dossier.projectId || "").trim();
    const nextLayoutVersionRaw = Number(payload?.layoutVersion);
    const nextLayoutVersion = Number.isFinite(nextLayoutVersionRaw) && nextLayoutVersionRaw > 0
      ? Math.round(nextLayoutVersionRaw)
      : Math.max(1, Number(dossier.layoutVersion || dossier.quoteSnapshot?.layoutVersion || 1));

    dossier.layoutId = nextLayoutId;
    dossier.layoutVersion = nextLayoutVersion;
    dossier.layoutSnapshot = {
      ...(dossier.layoutSnapshot || {}),
      id: nextLayoutId,
      version: nextLayoutVersion,
      changed: payload?.layoutChanged === true,
      validatedAt: String(payload?.validatedAt || new Date().toISOString()),
      validatedBy: "dp-mairie-layout-validation",
      panelCount: Number(payload?.panelCount || 0),
      roofCount: Number(payload?.roofCount || 0),
      signature: String(payload?.layoutSignature || "")
    };

    if (dossier.quoteSnapshot && typeof dossier.quoteSnapshot === "object") {
      dossier.quoteSnapshot.layoutId = nextLayoutId;
      dossier.quoteSnapshot.layoutVersion = nextLayoutVersion;
    }

    const roofGeometries = Array.isArray(payload?.roofGeometries) ? payload.roofGeometries : [];
    const panelGeometries = Array.isArray(payload?.panelGeometries) ? payload.panelGeometries : [];
    const geo = ensureDossierGeoContext(dossier);
    if (roofGeometries.length) {
      geo.roofGeometries = roofGeometries;
    }
    if (panelGeometries.length) {
      geo.panelGeometries = panelGeometries;
    }
    dossier.dpGeoContext = geo;

    markPiecesToRegenerate(dossier, ["DP2", "DP4", "DP6"]);
    dossier.status = detectDossierStatus(dossier);
    dossier.updatedBy = "dp-mairie-ui";
    dossier.updatedAt = new Date().toISOString();

    saveAndRefreshDossiers(dossier);
    state.selectedDossierId = dossier.projectId;
    state.activeTab = "layout";
    state.wizardOpen = false;
    state.error = "Calepinage validé pour la DP. DP2, DP4 et DP6 sont marquées à régénérer.";

    try {
      await persistProjectStatePatch(
        dossier.projectId,
        "dp.mairie.layout.validated",
        {
          dpMairieV1: {
            layoutValidation: {
              layoutId: nextLayoutId,
              layoutVersion: nextLayoutVersion,
              layoutChanged: payload?.layoutChanged === true,
              validatedAt: dossier.layoutSnapshot.validatedAt,
              source: "dp-layout-validation"
            }
          }
        },
        {
          source: "dp-layout-validation",
          affectedPieces: ["DP2", "DP4", "DP6"]
        }
      );
    } catch {
      // Keep local DP update even if backend patch fails transiently.
    }

    if (state.autoPipelinePending) {
      window.setTimeout(() => {
        runAutonomousDpPipeline(dossier, { trigger: "layout-validation" }).catch(() => {});
      }, 0);
    }
    render();
    return { ok: true, projectId: dossier.projectId };
  }

  function pickHumanBlockingItem(dossier, resolverResults = []) {
    const missingItems = buildDpMissingItems(dossier);
    if (!missingItems.length) return null;
    const humanMissingItems = missingItems.filter((item) => requiresHumanCorrection(item, resolverResults));
    const sourceItems = humanMissingItems.length ? humanMissingItems : missingItems;
    const priority = {
      parcel_selector: 1,
      layout_selector: 2,
      gps_map: 3,
      address_site: 4,
      address_declarant: 5,
      quote_selector: 6,
      panel_specs: 7,
      datasheet: 8,
      photo_upload: 9,
      cerfa_field: 10
    };
    const sorted = [...sourceItems].sort((a, b) => {
      const pa = Number(priority[a.editorType] || 99);
      const pb = Number(priority[b.editorType] || 99);
      if (pa !== pb) return pa - pb;
      return String(a.label || "").localeCompare(String(b.label || ""));
    });
    return sorted[0] || null;
  }

  function mapChecklistKeyToMissingCode(itemKey = "") {
    const key = String(itemKey || "");
    if (["panelDimensions"].includes(key)) return "panelSpecs";
    if (["panelSheet"].includes(key)) return "panelDatasheet";
    if (["digitalTwin", "singleLineDiagram", "principleDiagram"].includes(key)) return "schema";
    if (["bom"].includes(key)) return "material";
    if (["layoutId", "layoutVersion", "roof", "calepinage"].includes(key)) return "layout";
    if (["parcelFound", "parcelValidated"].includes(key)) return "parcel";
    if (["gps", "gpsValidated"].includes(key)) return "gps";
    if (["siteAddress"].includes(key)) return "siteAddress";
    if (["declarantAddress"].includes(key)) return "declarantAddress";
    if (["linkedQuote"].includes(key)) return "quote";
    return "";
  }

  async function resolveMissingItemsAutomatically(dossier, checklistState) {
    const list = Array.isArray(checklistState?.missing) ? checklistState.missing : [];
    const queue = [];
    const seen = new Set();
    list.forEach((entry) => {
      const missingCode = mapChecklistKeyToMissingCode(entry?.key);
      if (!missingCode || seen.has(missingCode)) return;
      seen.add(missingCode);
      queue.push({ missingCode, key: entry?.key, label: entry?.label });
    });
    queue.sort((a, b) => {
      const pa = getMissingCodePriority(a.missingCode);
      const pb = getMissingCodePriority(b.missingCode);
      if (pa !== pb) return pa - pb;
      return String(a.missingCode || "").localeCompare(String(b.missingCode || ""));
    });
    if (!queue.length) return [];

    const results = [];
    for (let index = 0; index < queue.length; index += 1) {
      const target = queue[index];
      try {
        const response = await apiJson(`/api/extensions/dp-mairie-v1/projects/${encodeURIComponent(dossier.projectId)}/resolve-missing/${encodeURIComponent(target.missingCode)}?actor=dp-mairie-ui`, {
          method: "POST",
          body: {
            projectId: dossier.projectId,
            dpId: dossier.id || dossier.projectId,
            missingCode: target.missingCode,
            resolutionOrder: [...DP_MISSING_RESOLUTION_ORDER],
            currentContext: {
              quoteId: dossier.quoteId,
              layoutId: dossier.layoutId,
              layoutVersion: dossier.layoutVersion,
            }
          }
        });
        results.push({
          key: target.key,
          label: target.label,
          missingCode: target.missingCode,
          response
        });
      } catch (error) {
        results.push({
          key: target.key,
          label: target.label,
          missingCode: target.missingCode,
          response: {
            status: "NOT_FOUND",
            source: "resolver_error",
            confidence: 0,
            requiresHumanReview: true,
            attempts: [],
            error: error instanceof Error ? error.message : "resolver_failed"
          }
        });
      }
    }
    dossier.dpResolverLastResults = results;
    return results;
  }

  async function applyDeterministicAutoCorrections(dossier) {
    const geo = ensureDossierGeoContext(dossier);
    const quote = dossier.quoteSnapshot || {};
    const appState = getState() || {};
    const corrections = [];
    let changed = false;

    if (Number.isFinite(Number(geo.gpsLatitude)) && Number.isFinite(Number(geo.gpsLongitude)) && geo?.validation?.gpsValidated !== true) {
      geo.validation = {
        ...(geo.validation || {}),
        gpsValidated: true,
        gpsValidatedAt: new Date().toISOString(),
        gpsValidatedBy: "dp-mairie-auto"
      };
      changed = true;
      corrections.push("GPS validé automatiquement (coordonnées existantes)");
    }

    if (!(Array.isArray(geo.cadastralParcels) && geo.cadastralParcels.length)) {
      try {
        await searchParcelsAroundGps(dossier, geo);
      } catch {
        // Keep human fallback when cadastre API is unavailable.
      }
    }

    if (geo?.validation?.cadastralValidated !== true && Array.isArray(geo.cadastralParcels) && geo.cadastralParcels.length === 1) {
      const parcel = geo.cadastralParcels[0] || {};
      geo.selectedParcel = {
        id: parcel.id,
        section: parcel.section,
        number: parcel.number,
        surface: parcel.surface,
        commune: parcel.commune
      };
      geo.selectedParcelGeometry = polygonFromAny(parcel.geometry);
      geo.parcelSection = String(parcel.section || "");
      geo.parcelNumber = String(parcel.number || "");
      geo.parcelArea = Number(parcel.surface || 0) || null;
      geo.validation = {
        ...(geo.validation || {}),
        cadastralValidated: true,
        cadastralValidatedAt: new Date().toISOString(),
        cadastralValidatedBy: "dp-mairie-auto"
      };
      dossier.cadastralData = {
        ...(dossier.cadastralData || {}),
        section: geo.parcelSection,
        number: geo.parcelNumber,
        surface: geo.parcelArea,
        selectedParcel: geo.selectedParcel
      };
      changed = true;
      corrections.push("Parcelle unique validée automatiquement");
    }

  if (!dossier.layoutId && quote.layoutId) {
      dossier.layoutId = String(quote.layoutId);
      changed = true;
      corrections.push("layoutId synchronisé depuis le devis");
    }
    if (!(Number.isFinite(Number(dossier.layoutVersion)) && Number(dossier.layoutVersion) > 0) && Number.isFinite(Number(quote.layoutVersion || 0))) {
      dossier.layoutVersion = Number(quote.layoutVersion || 1);
      changed = true;
      corrections.push("layoutVersion synchronisée depuis le devis");
    }

    // Corriger panelCount si incohérent avec powerKwc / panelLabel (source physique fiable).
    const powerKwc = Number(quote.powerKwc || 0);
    // Extraire wattage : panelLabel → productId → dimensions physiques (surface × rendement typique).
    const panelLabel = String(quote.panelLabel || quote.panel || "");
    const productId = String(quote.dpPanelResolution?.productId || "");
    const searchStr = panelLabel !== "-" && panelLabel ? panelLabel : productId;
    const wattMatch = searchStr.match(/(\d{3,4})\s*[Ww]c?/);
    let panelWp = wattMatch ? Number(wattMatch[1]) : 0;
    // Fallback : dériver le wattage depuis les dimensions (Wc = kWc * 1000 / count si count > 0)
    // On préfère la dérivation depuis l'énergie sans utiliser le panelCount stocké (potentiellement faux).
    if (panelWp === 0 && powerKwc > 0) {
      // Si les dimensions sont connues, on peut estimer via surface et rendement.
      const pW = Number(quote.panelWidthM || 0);
      const pH = Number(quote.panelHeightM || 0);
      if (pW > 0 && pH > 0) {
        const area = pW * pH;
        // Rendement typique 18-24% → Wp ≈ area * efficacité * 1000
        // On recherche Wp tel que powerKwc/Wp est entier proche — tester 400-600W
        for (const candidateWp of [500, 510, 520, 480, 460, 550, 400, 600, 415, 435, 450, 470]) {
          const derivedN = Math.round(powerKwc * 1000 / candidateWp);
          if (derivedN > 0 && derivedN <= 50 && Math.abs(derivedN * candidateWp - powerKwc * 1000) < 30) {
            panelWp = candidateWp;
            break;
          }
        }
      }
    }
    if (powerKwc > 0 && panelWp >= 50) {
      const derivedCount = Math.round(powerKwc * 1000 / panelWp);
      const storedCount = Number(quote.panelCount || 0);
      if (derivedCount > 0 && derivedCount !== storedCount) {
        dossier.quoteSnapshot = { ...quote, panelCount: derivedCount };
        changed = true;
        corrections.push(`Nombre de panneaux corrigé : ${storedCount} → ${derivedCount} (${powerKwc} kWc / ${panelWp} Wc)`);
      }
    }

    const projectId = String(dossier.projectId || appState?.crmPersistence?.projectId || appState?.project?.id || "").trim();
    if (changed) {
      dossier.dpGeoContext = geo;
      if (projectId) {
        await persistProjectStatePatch(
          projectId,
          "dp.mairie.auto.corrections",
          {
            dpMairieV1: {
              geoValidation: {
                ...(geo.validation || {})
              }
            },
            cadastre: {
              ...(dossier.cadastralData || {}),
              parcels: geo.cadastralParcels || [],
              selectedParcel: geo.selectedParcel || null
            },
            quotation: {
              summary: {
                panelCount: Number(dossier?.quoteSnapshot?.panelCount || 0),
                layoutId: String(dossier?.layoutId || ""),
                layoutVersion: Number(dossier?.layoutVersion || 1)
              }
            }
          },
          {
            source: "dp-mairie-auto",
            corrections
          }
        ).catch(() => {});
      }
      markPiecesToRegenerate(dossier, ["DP2", "DP4", "DP6", "DP7", "DP8", "DP11"]);
    }

    return { changed, corrections };
  }

  async function runAutonomousDpPipeline(dossierInput = null, options = {}) {
    const silentAssist = options?.silentAssist === true;
    if (state.autoPipelineRunning) {
      state.autoPipelinePending = true;
      return;
    }

    const trigger = String(options?.trigger || "manual");
    const sourceDossier = dossierInput || getSelectedDossier();
    if (!sourceDossier) {
      if (!silentAssist) {
        state.error = "Aucun dossier DP sélectionné pour l'automatisation.";
        render();
      }
      return;
    }

    state.autoPipelineRunning = true;
    state.autoPipelinePending = true;
    state.autoPipelineLastBlocking = "";
    if (!silentAssist) {
      state.error = "IA DP: préparation automatique en cours...";
      render();
    }

    try {
      let dossier = await refreshDossierInputs(sourceDossier);
      state.selectedDossierId = dossier.projectId;

      const autoResult = await applyDeterministicAutoCorrections(dossier);
      if (autoResult.changed) {
        saveAndRefreshDossiers(dossier);
      }

      dossier = await refreshDossierInputs(dossier);
      let checklist = evaluateDossierInputChecklist(dossier, "assistant");
      if (!checklist.ready && checklist.missing.length) {
        if (!silentAssist) {
          state.error = "IA DP: recherche automatique en cours...";
          render();
        }
        await resolveMissingItemsAutomatically(dossier, checklist);
        dossier = await refreshDossierInputs(dossier);
        checklist = evaluateDossierInputChecklist(dossier, "assistant-after-resolver");
      }
      if (checklist.ready) {
        state.error = "IA DP: génération automatique CERFA/DP/PDF/ZIP en cours...";
        if (!silentAssist) render();
        await generateSelectedDossier();
        state.autoPipelinePending = false;
        state.autoPipelineLastBlocking = "";
        state.error = "DP automatique terminée. CERFA, pièces DP, PDF et ZIP sont prêts.";
        render();
        return;
      }

      // Même si la checklist n'est pas 100% prête, tenter la génération si seuls
      // des éléments non bloquants sont manquants (panelSheet, layoutVersion…).
      const hardBlockers = checklist.missing.filter(item =>
        ["declarantAddress", "siteAddress", "gps", "linkedQuote"].includes(item.key)
      );
      if (!hardBlockers.length && checklist.missing.length > 0) {
        state.error = "IA DP: génération avec données partielles en cours...";
        if (!silentAssist) render();
        try {
          await generateSelectedDossier();
          state.autoPipelinePending = false;
          state.autoPipelineLastBlocking = "";
          state.error = "DP générée (données partielles). Vérifiez les pièces.";
          render();
          return;
        } catch { /* continuer vers les actions humaines */ }
      }

      const resolverResults = Array.isArray(dossier?.dpResolverLastResults) ? dossier.dpResolverLastResults : [];
      const blockingItem = pickHumanBlockingItem(dossier, resolverResults);
      if (!blockingItem) {
        state.autoPipelineLastBlocking = "";
        if (!silentAssist) {
          state.error = "IA DP: certaines donnees sont en cours de synchronisation.";
          render();
        }
        return;
      }

      state.autoPipelineLastBlocking = blockingItem?.label || "";
      if (!silentAssist) {
        state.error = `Intervention requise : ${blockingItem.label || "données manquantes"}.`;
        render();
        if (blockingItem.editorType === "layout_selector") {
          openLayoutForDpValidation(dossier);
        } else if (blockingItem.editorType === "study_page") {
          openStudyQuote();
        } else {
          await openDpMissingDataEditor(blockingItem, dossier);
        }
      }
    } catch (error) {
      if (!silentAssist) {
        state.error = error instanceof Error ? error.message : "Automatisation DP impossible.";
        render();
      }
    } finally {
      state.autoPipelineRunning = false;
      if (state.autoPipelinePending && trigger !== "post-save") {
        state.autoPipelinePending = true;
      }
    }
  }

  async function triggerPredictivePreparation(projectId, reason = "generic") {
    if (!projectId) return;
    await apiJson(`/api/extensions/dp-mairie-v1/projects/${encodeURIComponent(projectId)}/prepare?actor=dp-mairie-ui`, {
      method: "POST",
      body: {
        reason,
        mode: "silent"
      }
    });
  }

  function scheduleProactivePreparation(dossier, reason = "generic") {
    if (!dossier?.projectId) return;
    if (!isQuoteValidatedForAutoDp(dossier?.quoteSnapshot || {})) return;
    const key = `${String(dossier.projectId)}:${String(reason || "generic")}`;
    if (state.proactivePreparationKeys?.[key]) return;
    state.proactivePreparationKeys[key] = true;
    window.setTimeout(() => {
      triggerPredictivePreparation(dossier.projectId, `proactive-${reason}`).catch(() => {});
      runAutonomousDpPipeline(dossier, { trigger: `proactive-${reason}`, silentAssist: true }).catch(() => {});
    }, 0);
  }

  function closeDpMissingDataEditor() {
    state.activeMissingEditor = null;
    render();
  }

  function buildMissingEditorDraft(item, dossier) {
    const geo = dossier?.dpGeoContext || {};
    const client = dossier?.clientSnapshot || {};
    const quote = dossier?.quoteSnapshot || {};
    const parcelList = Array.isArray(geo?.cadastralParcels) ? geo.cadastralParcels : [];
    return {
      street: geo.siteAddress || quote.address || client.address || "",
      complement: client.addressComplement || "",
      lieuDit: geo.siteLieuDit || "",
      postalCode: geo.sitePostalCode || client.postalCode || "",
      city: geo.siteCity || client.city || "",
      country: client.country || "France",
      latitude: geo.gpsLatitude ?? "",
      longitude: geo.gpsLongitude ?? "",
      parcelIndex: parcelList.length ? "0" : "",
      parcelConfirmed: false,
      quoteIndex: "",
      source: "quote",
      panelCount: quote.panelCount || "",
      panelWidth: quote.panelWidthM || quote.panelWidth || "",
      panelHeight: quote.panelHeightM || quote.panelHeight || "",
      panelThickness: quote.panelThicknessM || quote.panelThickness || "",
      selectedDocument: "",
      photoFile: null,
      photoPreview: "",
      photoCategory: item?.code || "photoInsertion",
      photoComment: "",
      photoDate: new Date().toISOString().slice(0, 10),
      cerfaFieldValue: "",
      cerfaFieldName: "Nature des travaux"
    };
  }

  async function runParcelSearchForEditor(editor, dossier, searchOptions = {}) {
    if (!editor || !dossier) return;
    editor.parcelSearching = true;
    editor.parcelStatusMessage = "Recherche automatique de la parcelle cadastrale...";
    render();
    try {
      const geo = ensureDossierGeoContext(dossier);
      const result = await searchParcelsAroundGps(dossier, geo, searchOptions);
      editor.parcelCandidates = Array.isArray(geo.cadastralParcels) ? geo.cadastralParcels : [];
      editor.parcelSearchMeta = result || null;
      if (result?.pointUsed) {
        editor.draft.latitude = Number(result.pointUsed.latitude);
        editor.draft.longitude = Number(result.pointUsed.longitude);
      }
      if (result?.notFound) {
        editor.parcelStatusMessage = "La recherche cadastrale n'a retourne aucune parcelle autour du chantier.";
        editor.draft.parcelIndex = "";
        editor.draft.parcelConfirmed = false;
      } else if (result?.bestClear && result?.selected) {
        const index = editor.parcelCandidates.findIndex((item) => String(item?.id || "") === String(result.selected?.id || ""));
        editor.draft.parcelIndex = index >= 0 ? String(index) : "0";
        editor.draft.parcelConfirmed = false;
        editor.parcelStatusMessage = "Parcelle detectee automatiquement. Confirmez pour valider.";
      } else if (result?.ambiguous) {
        editor.parcelStatusMessage = "Plusieurs parcelles correspondent au chantier. Selectionnez puis confirmez.";
        editor.draft.parcelIndex = editor.parcelCandidates.length ? String(editor.draft.parcelIndex || "0") : "";
        editor.draft.parcelConfirmed = false;
      } else {
        editor.parcelStatusMessage = editor.parcelCandidates.length
          ? "Parcelles candidates chargees. Confirmez la bonne parcelle."
          : "Aucune parcelle candidate";
        editor.draft.parcelIndex = editor.parcelCandidates.length ? String(editor.draft.parcelIndex || "0") : "";
        editor.draft.parcelConfirmed = false;
      }
    } catch (error) {
      editor.parcelCandidates = [];
      editor.parcelStatusMessage = error instanceof Error
        ? error.message
        : "Recherche cadastrale impossible.";
    } finally {
      editor.parcelSearching = false;
      render();
    }
  }

  async function openDpMissingDataEditor(missingItem, dossier = null) {
    const current = dossier || getSelectedDossier();
    if (!current) return;
    if (missingItem?.editorType === "study_page") {
      state.error = "Une intervention est nécessaire.";
      render();
      openStudyQuote();
      return;
    }
    if (current?.projectId) {
      state.selectedDossierId = current.projectId;
    }
    const editor = {
      item: missingItem,
      dossier: current,
      draft: buildMissingEditorDraft(missingItem, current),
      parcelCandidates: Array.isArray(current?.dpGeoContext?.cadastralParcels) ? current.dpGeoContext.cadastralParcels : [],
      quoteCandidates: [],
      saving: false,
      parcelSearching: false,
      parcelStatusMessage: "",
      parcelSearchMeta: null
    };
    state.activeMissingEditor = editor;
    render();

    if (missingItem.editorType === "quote_selector") {
      try {
        const folder = await loadClientFolder(current.clientId);
        editor.quoteCandidates = extractProjectQuotesFromFolder(folder, []);
      } catch {
        editor.quoteCandidates = [];
      }
      render();
      return;
    }

    if (missingItem.editorType === "parcel_selector") {
      await runParcelSearchForEditor(editor, current);
    }
  }

  async function persistProjectStatePatch(projectId, eventType, changes, payload = {}) {
    await apiJson(`/api/internal/projects/${encodeURIComponent(projectId)}/state`, {
      method: "PATCH",
      body: {
        sourceModule: "dpMairieV1",
        eventType,
        actor: "dp-mairie-ui",
        changes,
        payload
      }
    });
  }

  function normalizeMissingCodeForApi(itemCode, editorType) {
    const code = String(itemCode || "");
    if (code === "photoProche1" || code === "photoProche2" || code === "photoLointaine" || code === "photoInsertion") {
      return "photo";
    }
    if (editorType === "panel_specs") return "panelSpecs";
    if (editorType === "datasheet") return "panelDatasheet";
    return code;
  }

  async function persistMissingDataViaApi(current, item, values) {
    const missingCode = normalizeMissingCodeForApi(item?.code, item?.editorType);
    const payloadMeta = {
      missingItemCode: String(item?.code || ""),
      editorType: String(item?.editorType || ""),
      dpProjectId: String(current?.projectId || ""),
      projectId: String(current?.projectId || ""),
      clientId: String(current?.clientId || ""),
      quoteId: String(current?.quoteId || current?.quoteSnapshot?.quoteId || current?.quoteSnapshot?.id || ""),
      layoutId: String(current?.layoutId || ""),
      source: "dp-mairie-ui",
      actor: "dp-mairie-ui",
      modifiedAt: new Date().toISOString()
    };

    console.info("[dp-missing-editor] payload validated", {
      missingItemCode: payloadMeta.missingItemCode,
      editorType: payloadMeta.editorType,
      projectId: payloadMeta.projectId,
      clientId: payloadMeta.clientId,
      quoteId: payloadMeta.quoteId,
      layoutId: payloadMeta.layoutId
    });

    if (missingCode === "photo") {
      const form = new FormData();
      form.append("image", values.photoFile);
      form.append("missingItemCode", payloadMeta.missingItemCode);
      form.append("editorType", payloadMeta.editorType);
      form.append("dpProjectId", payloadMeta.dpProjectId);
      form.append("projectId", payloadMeta.projectId);
      form.append("clientId", payloadMeta.clientId);
      form.append("quoteId", payloadMeta.quoteId);
      form.append("layoutId", payloadMeta.layoutId);
      form.append("source", payloadMeta.source);
      form.append("actor", payloadMeta.actor);
      form.append("comment", String(values.photoComment || ""));
      form.append("category", String(values.photoCategory || item?.code || "photoInsertion"));
      form.append("photoDate", String(values.photoDate || ""));

      console.info("[dp-missing-editor] api request", { route: "missing-data/photo", method: "POST" });
      const response = await fetch(`/api/extensions/dp-mairie-v1/projects/${encodeURIComponent(current.projectId)}/missing-data/photo`, {
        method: "POST",
        headers: {
          "X-SCTD-User-Id": "dp-mairie-ui",
          "X-SCTD-Permissions": "crm.clients.read,crm.clients.update"
        },
        body: form
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(String(body?.detail || `HTTP ${response.status}`));
      }
      console.info("[dp-missing-editor] api response", { ok: true, version: body?.version, eventType: body?.eventType });
      return body;
    }

    console.info("[dp-missing-editor] api request", { route: `missing-data/${missingCode}`, method: "PATCH" });
    const body = await apiJson(`/api/extensions/dp-mairie-v1/projects/${encodeURIComponent(current.projectId)}/missing-data/${encodeURIComponent(missingCode)}`, {
      method: "PATCH",
      body: {
        ...payloadMeta,
        values
      }
    });
    console.info("[dp-missing-editor] api response", { ok: true, version: body?.version, eventType: body?.eventType });
    return body;
  }

  async function saveDpMissingDataEditor() {
    const editor = state.activeMissingEditor;
    const current = getSelectedDossier();
    if (!editor || !current) return;
    const item = editor.item;
    const draft = editor.draft || {};
    const geo = ensureDossierGeoContext(current);
    editor.saving = true;
    render();

    try {
      let values = {};
      if (item.editorType === "address_declarant") {
        values = {
          street: String(draft.street || "").trim(),
          complement: String(draft.complement || "").trim(),
          postalCode: String(draft.postalCode || "").trim(),
          city: String(draft.city || "").trim(),
          country: String(draft.country || "France").trim()
        };
      } else if (item.editorType === "address_site") {
        values = {
          street: String(draft.street || "").trim(),
          complement: String(draft.complement || "").trim(),
          lieuDit: String(draft.lieuDit || "").trim(),
          postalCode: String(draft.postalCode || "").trim(),
          city: String(draft.city || "").trim(),
          country: String(draft.country || "France").trim(),
          latitude: Number.isFinite(Number(draft.latitude)) ? Number(draft.latitude) : null,
          longitude: Number.isFinite(Number(draft.longitude)) ? Number(draft.longitude) : null
        };
      } else if (item.editorType === "gps_map") {
        if (!Number.isFinite(Number(draft.latitude)) || !Number.isFinite(Number(draft.longitude))) {
          throw new Error("Coordonnees GPS invalides.");
        }
        values = {
          latitude: Number(draft.latitude),
          longitude: Number(draft.longitude)
        };
      } else if (item.editorType === "parcel_selector") {
        if (draft.parcelConfirmed !== true) {
          throw new Error("Confirmez d'abord la parcelle detectee ou selectionnee.");
        }
        const index = Number(draft.parcelIndex);
        const parcel = (Array.isArray(editor.parcelCandidates) ? editor.parcelCandidates : [])[index];
        if (!parcel) {
          throw new Error("Aucune parcelle selectionnee.");
        }
        const searchMeta = current?.dpGeoContext?.cadastralSearch || {};
        values = {
          parcelleId: String(parcel.id || ""),
          section: String(parcel.section || ""),
          number: String(parcel.number || ""),
          surface: Number(parcel.surface || 0) || null,
          commune: String(parcel.commune || ""),
          insee: String(parcel.insee || ""),
          geometry: polygonFromAny(parcel.geometry),
          source: String(searchMeta.source || current?.cadastralData?.source || ""),
          detectedAt: String(searchMeta.timestamp || new Date().toISOString()),
          pointUsed: searchMeta.pointUsed || null,
          selectionMethod: String(parcel?.score >= 80 ? "auto_confirmed" : "manual_confirmed"),
          confidenceScore: Number(parcel?.score || 0),
          confidence: Number(parcel?.confidence || 0)
        };
      } else if (item.editorType === "quote_selector") {
        const quote = (Array.isArray(editor.quoteCandidates) ? editor.quoteCandidates : [])[Number(draft.quoteIndex)];
        if (!quote) {
          throw new Error("Aucun devis selectionne.");
        }
        values = {
          quoteId: String(quote.quoteId || quote.id || ""),
          quoteVersion: Number(quote.quoteVersion || quote.version || 1)
        };
      } else if (item.editorType === "panel_specs") {
        const panelCountFromLayout = Array.isArray(geo.panelGeometries) ? geo.panelGeometries.length : 0;
        const normalizedPanelCount = draft.source === "layout" && panelCountFromLayout > 0
          ? panelCountFromLayout
          : Number(draft.panelCount);
        if (!Number.isFinite(normalizedPanelCount) || normalizedPanelCount <= 0) {
          throw new Error("Nombre de panneaux invalide.");
        }
        values = {
          panelCount: normalizedPanelCount,
          panelWidth: Number(draft.panelWidth),
          panelHeight: Number(draft.panelHeight),
          panelThickness: Number(draft.panelThickness),
          source: String(draft.source || "quote")
        };
      } else if (item.editorType === "datasheet") {
        const documents = Array.isArray(current.technicalDocuments) ? [...current.technicalDocuments] : [];
        const selected = documents[Number(draft.selectedDocument)];
        if (!selected) {
          throw new Error("Selectionnez un document correspondant au panneau.");
        }
        values = {
          documentName: String(selected.name || selected.title || "document"),
          documentType: String(selected.type || "datasheet")
        };
      } else if (item.editorType === "photo_upload") {
        if (!draft.photoFile) {
          throw new Error("Selectionnez une photo avant enregistrement.");
        }
        values = {
          photoFile: draft.photoFile,
          photoCategory: String(draft.photoCategory || item.code || "photoInsertion"),
          photoComment: String(draft.photoComment || ""),
          photoDate: String(draft.photoDate || "")
        };
      } else if (item.editorType === "cerfa_field") {
        values = {
          fieldName: String(draft.cerfaFieldName || "").trim(),
          fieldValue: String(draft.cerfaFieldValue || "").trim()
        };
      } else {
        throw new Error("Cet element se corrige via son module dedie.");
      }

      console.info("[dp-missing-editor] save called", { item: item.code, editorType: item.editorType });
      await persistMissingDataViaApi(current, item, values);
      console.info("[dp-missing-editor] save success", { item: item.code });

      markPiecesToRegenerate(current, item.affectedPieces);
      const refreshed = await refreshDossierInputs(current);
      saveAndRefreshDossiers(refreshed);
      state.error = `${item.label} enregistre(e) avec succes.`;
      state.activeMissingEditor = null;
      render();
      if (state.autoPipelinePending) {
        window.setTimeout(() => {
          runAutonomousDpPipeline(refreshed, { trigger: "post-save" }).catch(() => {});
        }, 0);
      }
    } catch (error) {
      editor.saving = false;
      state.error = error instanceof Error ? error.message : "Enregistrement impossible.";
      render();
    }
  }

  function isArchivedStatus(status) {
    return normalizeStatusCode(status) === "ARCHIVEE";
  }

  function archiveDossier(dossier) {
    if (!dossier) return;
    dossier.status = "ARCHIVEE";
    dossier.archivedAt = new Date().toISOString();
    dossier.updatedAt = new Date().toISOString();
    dossier.updatedBy = "dp-mairie-ui";
    saveAndRefreshDossiers(dossier);
  }

  function restoreDossier(dossier) {
    if (!dossier) return;
    dossier.status = normalizeStatusCode(dossier.status) === "ARCHIVEE" ? "BROUILLON" : dossier.status;
    dossier.archivedAt = null;
    dossier.updatedAt = new Date().toISOString();
    dossier.updatedBy = "dp-mairie-ui";
    saveAndRefreshDossiers(dossier);
  }

  /** Supprime définitivement un dossier DP et ses captures SV du localStorage. */
  function deleteDossier(projectId) {
    if (!window?.localStorage || !projectId) return;
    window.localStorage.removeItem(projectStorageKey(projectId));
    window.localStorage.removeItem(svCapturesStorageKey(projectId));
    deleteProjectMedia(projectId).catch(() => {});
  }

  /** Remet le dossier à zéro (conserve identifiants client/projet) sans le supprimer. */
  function resetDossierContent(dossier) {
    if (!dossier) return;
    const blank = buildDossierSnapshotFromSelection(
      { clientId: dossier.clientId, projectId: dossier.projectId, projectReference: dossier.reference,
        fullName: dossier.clientSnapshot?.fullName || "", firstName: dossier.clientSnapshot?.firstName || "",
        lastName: dossier.clientSnapshot?.lastName || "", email: dossier.clientSnapshot?.email || "",
        phone: dossier.clientSnapshot?.phone || "", address: dossier.clientSnapshot?.address || "",
        postalCode: dossier.clientSnapshot?.postalCode || "", city: dossier.clientSnapshot?.city || "" },
      dossier.quoteSnapshot || {},
      null
    );
    // Effacer aussi les captures SV dédiées.
    if (window?.localStorage && dossier.projectId) {
      window.localStorage.removeItem(svCapturesStorageKey(dossier.projectId));
      deleteProjectMedia(dossier.projectId).catch(() => {});
    }
    Object.assign(dossier, blank, { id: dossier.id || dossier.projectId, projectId: dossier.projectId, clientId: dossier.clientId });
    saveAndRefreshDossiers(dossier);
  }

  function downloadFromBase64(base64, fileName, mimeType) {
    const payload = String(base64 || "").trim();
    if (!payload) {
      setError("Aucun fichier à télécharger pour ce dossier.");
      render();
      return;
    }
    const link = document.createElement("a");
    link.href = `data:${mimeType};base64,${payload}`;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  function downloadDataUrl(dataUrl, fileName) {
    const payload = String(dataUrl || "").trim();
    if (!payload) {
      setError("Aucune image à télécharger pour ce photomontage.");
      render();
      return;
    }
    const match = payload.match(/^data:([^;]+);base64,(.+)$/i);
    const mimeType = match?.[1] || "image/jpeg";
    const base64 = match?.[2] || "";
    if (!base64) {
      setError("Format d'image invalide pour le téléchargement.");
      render();
      return;
    }
    const bytes = atob(base64);
    const buffer = new Uint8Array(bytes.length);
    for (let i = 0; i < bytes.length; i++) buffer[i] = bytes.charCodeAt(i);
    const blob = new Blob([buffer], { type: mimeType });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.href = url;
    link.download = fileName;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function getPieceDocumentBase64(dossier, piece) {
    const generated = dossier?.generated || {};
    const delivery = generated.visualDelivery || {};
    const key = String(piece || "").toLowerCase();
    if (String(piece).toUpperCase() === "CERFA") {
      return generated.cerfaPdfBase64 || "";
    }
    return delivery?.[`${key}PdfBase64`] || "";
  }

  function getPieceThumbnailData(dossier, piece) {
    const generated = dossier?.generated || {};
    const delivery = generated.visualDelivery || {};
    const key = String(piece || "").toLowerCase();
    if (String(piece).toUpperCase() === "CERFA") {
      return null;
    }
    const backendThumb = delivery?.[`${key}PngBase64`] || null;
    if (backendThumb) return backendThumb;
    // Fallback : photo locale Street View pour DP6/DP7/DP8.
    const local = getLocalPhotoForPiece(dossier, piece);
    return local?.dataUrl || null;
  }

  function getPieceStatusLabelSimple(dossier, piece) {
    const generated = dossier?.generated || {};
    const pieceStatuses = generated.dpPiecesStatus || {};
    if (String(piece).toUpperCase() === "CERFA") {
      return generated.cerfaPdfBase64 ? "Disponible" : "À générer";
    }
    return piecePreviewExists(dossier, piece)
      ? "Disponible"
      : safeText(pieceStatuses?.[piece]?.status, "À générer");
  }

  function openPieceDialog(piece) {
    state.activePieceDialog = String(piece || "").toUpperCase();
    render();
  }

  function closePieceDialog() {
    state.activePieceDialog = null;
    render();
  }

  function flattenQuoteCandidates(query = "") {
    const normalizedQuery = normalizeText(query);
    const rows = [];
    // Clé composite : clientId + quoteNumber + version — unique même si quoteId est dupliqué.
    const seenKeys = new Set();
    const seenProjectIds = new Set();

    function compositeKey(clientId, quoteNum, version) {
      return `${clientId || '?'}:${quoteNum || '?'}:${version || 1}`;
    }

    state.clients.forEach((client) => {
      const quotes = Array.isArray(client.quotations) ? client.quotations : [];
      quotes.forEach((quote) => {
        if (!isQuoteEligibleForDp(quote, state.includeDraftQuotes)) return;
        const key = compositeKey(client.clientId, quote.quoteId || quote.reference, quote.quoteVersion || quote.version);
        if (seenKeys.has(key)) return;
        seenKeys.add(key);
        if (client.projectId) seenProjectIds.add(client.projectId);
        rows.push({
          client, quote,
          blob: normalizeText([client.fullName, client.address, quote.reference, quote.quoteNumber, quote.status].join(" "))
        });
      });
    });

    // Projets localStorage (étudesétudes récentes, même sans sauvegarde backend).
    const prefix = "sctd-solar-study-pro-v10:";
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(prefix) || key.includes("template") || key.includes(":last") || key.includes("official")) continue;
      try {
        const proj = JSON.parse(localStorage.getItem(key) || "{}");
        const as = proj?.applicationState;
        if (!as) continue;
        const persistence = as?.crmPersistence || {};
        const projectId = String(persistence.projectId || as?.project?.id || key.replace(prefix, "") || "").trim();
        if (!projectId || seenProjectIds.has(projectId)) continue;
        const quoteRaw = as?.quote || {};
        const quoteRef = String(quoteRaw?.reference || quoteRaw?.quoteNumber || quoteRaw?.id || "").trim();
        if (!quoteRef || quoteRef === "-") continue;
        const localQuote = normalizeQuote({
          ...quoteRaw,
          quoteId: persistence.quoteId || quoteRaw.quoteId || quoteRaw.id || quoteRef,
          quoteNumber: persistence.quoteNumber || quoteRaw.quoteNumber || quoteRef,
          quoteVersion: Number(persistence.quoteVersion || quoteRaw.quoteVersion || quoteRaw.version || 1),
          status: persistence.quoteStatus || quoteRaw.status || "draft",
          layoutId: quoteRaw.layoutId || as?.layoutState?.layoutId || null
        }, String(persistence.projectReference || as.projectReference || projectId));
        if (!localQuote?.reference || localQuote.reference === "-") continue;
        // Inclure toujours les projets locaux (brouillons ou validés).
        if (localQuote.status === "validated" || state.includeDraftQuotes) {
          seenProjectIds.add(projectId);
          const localClient = {
            clientId: String(persistence.clientId || ""),
            projectId,
            projectReference: String(persistence.projectReference || as.projectReference || projectId),
            clientReference: String(persistence.clientReference || "-"),
            fullName: [as?.client?.firstName, as?.client?.lastName].filter(Boolean).join(" ") || as?.client?.fullName || "Client",
            address: as?.client?.confirmedAddress || as?.client?.address || "",
            quotations: [localQuote]
          };
          rows.unshift({
            client: localClient, quote: localQuote,
            blob: normalizeText([localClient.fullName, localClient.address, localQuote.reference, localQuote.quoteNumber, localQuote.status].join(" "))
          });
        }
      } catch {}
    }

    // Dossiers DP existants comme source supplémentaire.
    loadStoredProjects().forEach((dossier) => {
      const quote = normalizeQuote(dossier?.quoteSnapshot || {}, dossier?.reference || "");
      if (!quote?.reference || quote.reference === "-") return;
      if (!isQuoteEligibleForDp(quote, state.includeDraftQuotes)) return;
      const clientFullName = optionalText(dossier?.clientSnapshot?.fullName)
        || optionalText(dossier?.clientSnapshot?.name)
        || [dossier?.clientSnapshot?.firstName, dossier?.clientSnapshot?.lastName].filter(Boolean).join(" ")
        || "Client";
      const chantierAddress = optionalText(dossier?.quoteSnapshot?.address)
        || optionalText(dossier?.dpGeoContext?.siteAddress)
        || optionalText(dossier?.clientSnapshot?.address)
        || "";
      const client = {
        clientId: dossier?.clientId || "",
        projectId: dossier?.projectId || "",
        projectReference: dossier?.reference || "",
        fullName: clientFullName,
        address: chantierAddress,
        quotations: [quote]
      };
      rows.push({
        client,
        quote,
        blob: normalizeText([
          client.fullName,
          client.address,
          quote.reference,
          quote.quoteNumber,
          quote.status
        ].join(" "))
      });
    });

    const appState = getState() || {};
    const persistence = appState?.crmPersistence || {};
    const localQuoteSource = appState?.quote && typeof appState.quote === "object"
      ? {
          ...appState.quote,
          quoteId: persistence?.quoteId || appState.quote?.quoteId || appState.quote?.id || appState.quote?.reference || "",
          quoteNumber: persistence?.quoteNumber || appState.quote?.quoteNumber || appState.quote?.reference || "",
          quoteVersion: Number(persistence?.quoteVersion || appState.quote?.quoteVersion || appState.quote?.version || 1),
          status: persistence?.quoteStatus || appState.quote?.status || "draft",
          address: appState?.client?.confirmedAddress || appState?.client?.address || "",
          panelCount: appState.quote?.panelCount,
          powerKwc: appState.quote?.powerKwc,
          layoutId: appState.quote?.layoutId || appState?.layoutState?.layoutId || null,
          layoutVersion: appState.quote?.layoutVersion || appState?.layoutState?.layoutVersion || 1
        }
      : null;

    if (persistence?.clientId && persistence?.projectId && localQuoteSource) {
      const localQuote = normalizeQuote(localQuoteSource, persistence?.projectReference || "");
      // Le projet actif est toujours proposé, quel que soit le statut du devis.
      if (localQuote?.reference && localQuote.reference !== "-") {
        const localClient = {
          clientId: String(persistence.clientId || ""),
          projectId: String(persistence.projectId || ""),
          projectReference: String(persistence.projectReference || appState.projectReference || "-"),
          clientReference: String(persistence.clientReference || "-"),
          fullName: [appState?.client?.firstName, appState?.client?.lastName].filter(Boolean).join(" ") || appState?.client?.fullName || "Client",
          address: appState?.client?.confirmedAddress || appState?.client?.address || "",
          quotations: [localQuote]
        };
        const localKey = `${localClient.clientId}:${localQuote.quoteId || localQuote.id}:${localQuote.quoteVersion || localQuote.version || 1}`;
        const alreadyPresent = rows.some((entry) => {
          const candidateKey = `${entry?.client?.clientId || ""}:${entry?.quote?.quoteId || entry?.quote?.id || ""}:${entry?.quote?.quoteVersion || entry?.quote?.version || 1}`;
          return candidateKey === localKey;
        });
        if (!alreadyPresent) {
          rows.unshift({
            client: localClient,
            quote: localQuote,
            blob: normalizeText([
              localClient.fullName,
              localClient.address,
              localQuote.reference,
              localQuote.quoteNumber,
              localQuote.status
            ].join(" "))
          });
        }
      }
    }

    if (!normalizedQuery) return rows;
    return rows.filter((entry) => entry.blob.includes(normalizedQuery));
  }

  function readAppCurrentProject() {
    const appState = getState() || {};
    return {
      projectReference: appState.projectReference || appState.project?.reference || "-",
      clientFullName: [appState.client?.firstName, appState.client?.lastName].filter(Boolean).join(" ") || appState.client?.fullName || "Client non renseigne",
      clientAddress: appState.client?.confirmedAddress || appState.client?.address || "-",
      quotePower: safeNumber(appState.quote?.powerKwc || appState.quote?.totals?.powerKwp || appState.quotation?.summary?.powerKwc),
      quotePanelCount: safeNumber(appState.quote?.panelCount || appState.quote?.totals?.panelCount || appState.quotation?.summary?.panelCount),
      quoteVersion: appState.quote?.version || appState.quotation?.version || 1
    };
  }

  async function loadClients() {
    state.loading = true;
    state.error = "";
    render();
    try {
      const rows = [];
      let page = 1;
      const pageSize = 200;
      let total = null;
      let scanned = 0;
      const seenPageSignatures = new Set();
      const maxPages = 50;

      while (true) {
        const payload = await apiJson(`/api/crm/clients/v1?page=${page}&page_size=${pageSize}&sort_by=updatedAt&sort_dir=desc`);
        const pageRows = Array.isArray(payload?.rows) ? payload.rows : [];
        const signature = pageRows.slice(0, 5).map((row) => String(row?.clientId || row?.id || "")).join("|");
        if (signature && seenPageSignatures.has(signature)) {
          break;
        }
        if (signature) {
          seenPageSignatures.add(signature);
        }
        rows.push(...pageRows);
        scanned += pageRows.length;
        if (total === null) {
          const parsedTotal = Number(payload?.total);
          total = Number.isFinite(parsedTotal) && parsedTotal > 0 ? parsedTotal : null;
        }
        if (!pageRows.length || (Number.isFinite(total) && scanned >= total) || page >= maxPages) {
          break;
        }
        page += 1;
      }

      state.clients = rows.map(normalizeClientRow);
      state.dossiers = loadStoredProjects();
      const lastDossier = window?.localStorage?.getItem(DP_LAST_KEY);
      if (lastDossier) {
        const payloadRaw = window.localStorage.getItem(lastDossier);
        if (payloadRaw) {
          try {
            const parsed = JSON.parse(payloadRaw);
            state.selectedDossierId = parsed?.projectId || "";
          } catch {
            // ignore
          }
        }
      }
      state.loading = false;
      render();
    } catch (error) {
      state.loading = false;
      state.error = error instanceof Error ? error.message : "Impossible de charger les clients CRM.";
      render();
    }
  }

  async function loadClientFolder(clientId) {
    if (!clientId) return null;
    const payload = await apiJson(`/api/crm/clients/v1/${encodeURIComponent(clientId)}`);
    return payload;
  }

  /** Verifie l'existence reelle du projet cote backend sans masquer le code HTTP. */
  async function probeProjectStateV1(projectId) {
    const id = String(projectId || "").trim();
    if (!id) return { projectId: "", httpStatus: 0, found: false, state: null };
    try {
      const response = await fetch(`/api/internal/projects/${encodeURIComponent(id)}/state`, {
        headers: {
          "X-SCTD-User-Id": "dp-mairie-ui",
          "X-SCTD-Permissions": "crm.clients.read,crm.clients.update"
        }
      });
      const body = await response.json().catch(() => ({}));
      return {
        projectId: String(body?.projectId || (response.ok ? id : "")),
        httpStatus: response.status,
        found: response.ok,
        state: response.ok ? (body?.state || null) : null,
        detail: response.ok ? "" : String(body?.detail || "")
      };
    } catch (error) {
      return { projectId: "", httpStatus: 0, found: false, state: null, detail: error instanceof Error ? error.message : "NETWORK_ERROR" };
    }
  }

  /**
   * Resolution officielle devis -> projet.
   * Ordre: quote.projectId, snapshot, dossier client backend, dossier DP existant, etude locale.
   * Aucune recherche par nom client.
   */
  async function resolveProjectForQuoteV1(quote, client = {}, folder = null) {
    const quoteId = String(quote?.quoteId || quote?.id || "").trim();
    const quoteNumber = String(quote?.quoteNumber || quote?.reference || "").trim();
    const quoteVersion = Number(quote?.quoteVersion || quote?.version || 1);
    const clientId = String(client?.clientId || "").trim();
    const trace = [];

    const candidates = [];
    const consider = (source, value, confidence) => {
      const projectId = String(value || "").trim();
      trace.push({ source, projectId, kept: Boolean(projectId) });
      if (projectId && !candidates.some((entry) => entry.projectId === projectId)) {
        candidates.push({ projectId, source, confidence });
      }
    };

    consider("quote.projectId", quote?.projectId, 1);
    consider("quote._projectId", quote?._projectId, 1);
    consider("quote.summary.projectId", quote?.summary?.projectId, 0.95);
    consider("folder.projectId", folder?.projectId, 0.9);
    consider("client.projectId", client?.projectId, 0.85);

    if (!candidates.length && quoteId) {
      const dpMatch = loadStoredProjects().find((row) => String(row?.quoteId || "").trim() === quoteId
        && Number(row?.quoteVersion || 1) === quoteVersion
        && String(row?.projectId || "").trim());
      consider("dp-dossier.quote", dpMatch?.projectId, 0.75);
    }

    if (!candidates.length && window?.localStorage) {
      const prefix = "sctd-solar-study-pro-v10:";
      for (let index = 0; index < window.localStorage.length; index += 1) {
        const key = window.localStorage.key(index);
        if (!key?.startsWith(prefix) || key.includes(":last") || key.includes("template")) continue;
        try {
          const applicationState = JSON.parse(window.localStorage.getItem(key) || "{}")?.applicationState;
          const persistence = applicationState?.crmPersistence || {};
          const matchesQuote = (quoteId && String(persistence.quoteId || "").trim() === quoteId)
            || (quoteNumber && String(persistence.quoteNumber || "").trim() === quoteNumber);
          if (matchesQuote && persistence.projectId) {
            consider("local-study.quote", persistence.projectId, 0.7);
            break;
          }
        } catch {
          // payload local illisible: ignore
        }
      }
    }

    const ambiguous = candidates.length > 1 && new Set(candidates.map((entry) => entry.projectId)).size > 1;
    const resolved = candidates[0] || null;
    const probe = resolved ? await probeProjectStateV1(resolved.projectId) : { httpStatus: 0, found: false, projectId: "" };

    const diagnosis = resolved
      ? (probe.found ? "OK" : (probe.httpStatus === 404 ? "PROJECT_STATE_NOT_FOUND" : `PROJECT_STATE_HTTP_${probe.httpStatus}`))
      : "NO_PROJECT_LINK_ON_QUOTE";

    const payload = {
      quoteId,
      quoteNumber,
      quoteVersion,
      clientId,
      projectIdFromQuote: String(quote?.projectId || quote?._projectId || "").trim(),
      projectReference: String(folder?.projectReference || client?.projectReference || "").trim(),
      backendProjectId: probe.projectId || "",
      projectFound: Boolean(probe.found),
      resolvedProjectId: resolved?.projectId || "",
      resolutionSource: resolved?.source || "none",
      confidence: resolved?.confidence || 0,
      httpStatus: probe.httpStatus,
      ambiguous,
      diagnosis,
      candidates,
      trace
    };
    console.info("[DP_PROJECT_RESOLUTION]", payload);
    if (typeof window !== "undefined") {
      window.__DP_PROJECT_RESOLUTION_LOGS__ = Array.isArray(window.__DP_PROJECT_RESOLUTION_LOGS__)
        ? window.__DP_PROJECT_RESOLUTION_LOGS__
        : [];
      window.__DP_PROJECT_RESOLUTION_LOGS__.push(payload);
    }
    return payload;
  }

  function buildProjectResolutionErrorV1(resolution) {
    if (resolution.ambiguous) {
      return `Plusieurs projets correspondent a ce devis (${resolution.candidates.map((entry) => entry.projectId).join(", ")}). Selection manuelle requise.`;
    }
    if (!resolution.resolvedProjectId) {
      return `Ce devis ${resolution.quoteNumber || ""} n'est relie a aucun projet (quoteId=${resolution.quoteId || "-"}). Ouvrez l'etude et enregistrez-la pour creer la liaison.`;
    }
    if (resolution.httpStatus === 404) {
      return `Projet ${resolution.resolvedProjectId} introuvable cote backend (HTTP 404) pour le devis ${resolution.quoteNumber || "-"}. Le projet a ete supprime ou jamais persiste.`;
    }
    return `Projet ${resolution.resolvedProjectId} inaccessible (HTTP ${resolution.httpStatus}). ${resolution.diagnosis}`;
  }

  function normalizeParcelCandidates(payload) {
    const source = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.features)
        ? payload.features
        : Array.isArray(payload?.parcels)
          ? payload.parcels
          : [];

    const parseGeoJsonRing = (coordinates) => {
      if (!Array.isArray(coordinates)) return [];
      return coordinates
        .map((pair) => {
          if (!Array.isArray(pair) || pair.length < 2) return null;
          const lon = Number(pair[0]);
          const lat = Number(pair[1]);
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
          return { x: lat, y: lon };
        })
        .filter(Boolean);
    };

    const extractGeometry = (entry, props) => {
      const rawGeometry = entry?.geometry || props?.geometry || null;
      const type = String(rawGeometry?.type || "").toUpperCase();
      if (type === "MULTIPOLYGON") {
        const ring = rawGeometry?.coordinates?.[0]?.[0];
        const parsed = parseGeoJsonRing(ring);
        if (parsed.length >= 3) return parsed;
      }
      if (type === "POLYGON") {
        const ring = rawGeometry?.coordinates?.[0];
        const parsed = parseGeoJsonRing(ring);
        if (parsed.length >= 3) return parsed;
      }
      return polygonFromAny(
        entry?.geometry?.coordinates?.[0]
        || props?.geometry?.polygon
        || props?.polygon
        || entry?.geometry
      );
    };

    return source
      .map((entry) => {
        const props = entry?.properties || entry || {};
        const geometry = extractGeometry(entry, props);
        return {
          id: String(entry?.id || props?.id || props?.identifier || props?.parcelle || props?.code || "").trim(),
          section: String(props?.section || props?.codeSection || "").trim(),
          number: String(props?.numero || props?.number || props?.num || "").trim(),
          surface: Number(props?.surface || props?.area || props?.contenance || 0) || null,
          commune: String(props?.commune || props?.nomCommune || props?.city || "").trim(),
          insee: String(props?.code_insee || props?.insee || props?.codeInsee || "").trim(),
          geometry,
          raw: entry
        };
      })
      .filter((item) => item.geometry.length >= 3);
  }

  function normalizeCommune(value) {
    return normalizeText(String(value || "").replace(/[^a-z0-9]/gi, " "));
  }

  function roofGpsAnchor(geo, options = {}) {
    const preferAddress = options?.preferAddress === true;
    const roofs = Array.isArray(geo?.roofGeometries)
      ? geo.roofGeometries.map((roof) => polygonFromAny(roof?.points || roof)).filter((ring) => ring.length)
      : [];

    const roofCandidates = roofs
      .map((ring) => {
        const center = centroid(ring);
        if (!center) return null;
        const guess = pointToLatLon(center, { latitude: geo?.gpsLatitude, longitude: geo?.gpsLongitude });
        return guess ? { ...guess, source: "roof_centroid" } : null;
      })
      .filter(Boolean);
    if (!preferAddress && roofCandidates.length) {
      return roofCandidates[0];
    }

    const lat = Number(geo?.gpsLatitude);
    const lng = Number(geo?.gpsLongitude);
    if (!preferAddress && Number.isFinite(lat) && Number.isFinite(lng)) {
      return { latitude: lat, longitude: lng, source: "project_gps" };
    }

    const addressLat = Number(
      geo?.addressLatitude
      ?? geo?.siteLatitude
      ?? geo?.siteCoordinates?.latitude
      ?? geo?.geocodedLatitude
      ?? null
    );
    const addressLon = Number(
      geo?.addressLongitude
      ?? geo?.siteLongitude
      ?? geo?.siteCoordinates?.longitude
      ?? geo?.geocodedLongitude
      ?? null
    );
    if (Number.isFinite(addressLat) && Number.isFinite(addressLon)) {
      return { latitude: addressLat, longitude: addressLon, source: "address_geocoded" };
    }

    if (roofCandidates.length) {
      return roofCandidates[0];
    }

    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      return { latitude: lat, longitude: lng, source: "project_gps" };
    }

    return null;
  }

  function buildParcelSearchCacheKey(lat, lon) {
    return `dp-mairie:cadastre:v2:${Number(lat).toFixed(6)}:${Number(lon).toFixed(6)}`;
  }

  function readParcelSearchCache(lat, lon) {
    if (!window?.localStorage) return null;
    const key = buildParcelSearchCacheKey(lat, lon);
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      const ageMs = Date.now() - Number(parsed?.timestamp || 0);
      if (!Number.isFinite(ageMs) || ageMs > 10 * 60 * 1000) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  function writeParcelSearchCache(lat, lon, parcels, trace = []) {
    if (!window?.localStorage) return;
    const key = buildParcelSearchCacheKey(lat, lon);
    try {
      window.localStorage.setItem(key, JSON.stringify({
        timestamp: Date.now(),
        parcels,
        trace
      }));
    } catch {
      // Ignore cache write issues.
    }
  }

  function scoreParcelCandidate(parcel, context = {}) {
    const polygon = polygonFromAny(parcel?.geometry);
    if (polygon.length < 3) {
      return { score: 0, flags: {}, roofCoverage: 0 };
    }

    const gpsPoint = pointFromAny(context?.gpsPoint);
    const roofCenterPoint = pointFromAny(context?.roofCenterPoint);
    const buildingCenterPoint = pointFromAny(context?.buildingCenterPoint);
    const roofPoints = Array.isArray(context?.roofPoints) ? context.roofPoints.map((p) => pointFromAny(p)).filter(Boolean) : [];
    const communeTarget = normalizeCommune(context?.siteCommune || context?.city || "");
    const communeCandidate = normalizeCommune(parcel?.commune || "");

    const gpsInside = gpsPoint ? pointInPolygon(gpsPoint, polygon) : false;
    const roofCenterInside = roofCenterPoint ? pointInPolygon(roofCenterPoint, polygon) : false;
    const buildingInside = buildingCenterPoint ? pointInPolygon(buildingCenterPoint, polygon) : false;
    const roofInsideCount = roofPoints.length
      ? roofPoints.filter((point) => pointInPolygon(point, polygon)).length
      : 0;
    const roofCoverage = roofPoints.length ? roofInsideCount / roofPoints.length : 0;
    const communeMatch = Boolean(communeTarget && communeCandidate && communeCandidate.includes(communeTarget));

    let score = 0;
    if (gpsInside) score += 40;
    if (roofCenterInside) score += 40;
    if (buildingInside) score += 15;
    if (communeMatch) score += 5;
    score += Math.round(20 * normalizeAreaScore(roofCoverage, 1));

    return {
      score,
      flags: {
        gpsInside,
        roofCenterInside,
        buildingInside,
        communeMatch
      },
      roofCoverage
    };
  }

  function debugSerializePayload(value) {
    try {
      return JSON.stringify(value).slice(0, 5000);
    } catch {
      return "<unserializable>";
    }
  }

  function pushCadastreDebug(entry) {
    try {
      if (!window) return;
      if (!Array.isArray(window.__DP_CADASTRE_DEBUG_LOGS__)) {
        window.__DP_CADASTRE_DEBUG_LOGS__ = [];
      }
      window.__DP_CADASTRE_DEBUG_LOGS__.push({
        timestamp: new Date().toISOString(),
        ...entry
      });
      if (window.__DP_CADASTRE_DEBUG_LOGS__.length > 200) {
        window.__DP_CADASTRE_DEBUG_LOGS__ = window.__DP_CADASTRE_DEBUG_LOGS__.slice(-200);
      }
    } catch {
      // Ignore non-blocking debug buffer issues.
    }
  }

  async function searchParcelsAroundGps(dossier, geo, options = {}) {
    const anchor = roofGpsAnchor(geo, options);
    if (!anchor) {
      throw new Error("DP_GPS_MISSING");
    }

    const lat = Number(anchor.latitude);
    const lon = Number(anchor.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      throw new Error("DP_GPS_MISSING");
    }

    console.info("[dp-cadastre] search-start", {
      projectId: String(dossier?.projectId || ""),
      latitude: lat,
      longitude: lon,
      pointSource: String(anchor.source || ""),
      epsg: "EPSG:4326"
    });
    pushCadastreDebug({
      stage: "search-start",
      projectId: String(dossier?.projectId || ""),
      latitude: lat,
      longitude: lon,
      pointSource: String(anchor.source || ""),
      epsg: "EPSG:4326"
    });

    const radii = Array.isArray(options?.radii) && options.radii.length
      ? options.radii
      : [20, 50, 100, 250];
    const trace = [];

    const cached = readParcelSearchCache(lat, lon);
    let normalized = cached?.parcels || [];
    let sourcePayload = null;
    let sourceName = "cache";
    if (!normalized.length) {
      for (const radius of radii) {
        const endpoints = [
          {
            name: "ign-cadastre-point",
            url: `https://apicarto.ign.fr/api/cadastre/parcelle?geom=${encodeURIComponent(JSON.stringify({ type: "Point", coordinates: [lon, lat] }))}`,
            radius
          },
          {
            name: "ign-cadastre-latlon",
            url: `https://apicarto.ign.fr/api/cadastre/parcelle?lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lon))}`,
            radius
          }
        ];

        for (const endpoint of endpoints) {
          const started = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
          try {
            const response = await fetch(endpoint.url);
            const elapsed = ((typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now()) - started;
            const body = response.ok ? await response.json() : null;
            const parcels = response.ok ? normalizeParcelCandidates(body) : [];
            console.info("[dp-cadastre] endpoint-response", {
              projectId: String(dossier?.projectId || ""),
              latitude: lat,
              longitude: lon,
              pointSource: String(anchor.source || ""),
              endpoint: endpoint.name,
              url: endpoint.url,
              httpStatus: response.status,
              responseBody: debugSerializePayload(body),
              parcelsCount: parcels.length
            });
            pushCadastreDebug({
              stage: "endpoint-response",
              projectId: String(dossier?.projectId || ""),
              latitude: lat,
              longitude: lon,
              pointSource: String(anchor.source || ""),
              endpoint: endpoint.name,
              url: endpoint.url,
              httpStatus: response.status,
              responseBody: debugSerializePayload(body),
              parcelsCount: parcels.length
            });
            trace.push({
              endpoint: endpoint.name,
              url: endpoint.url,
              latitude: lat,
              longitude: lon,
              radius: endpoint.radius,
              httpStatus: response.status,
              durationMs: Math.round(elapsed),
              parcelsCount: parcels.length,
              error: response.ok ? "" : `HTTP_${response.status}`
            });
            if (parcels.length) {
              normalized = parcels;
              sourcePayload = body;
              sourceName = endpoint.name;
              break;
            }
          } catch (error) {
            const elapsed = ((typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now()) - started;
            console.info("[dp-cadastre] endpoint-error", {
              projectId: String(dossier?.projectId || ""),
              latitude: lat,
              longitude: lon,
              pointSource: String(anchor.source || ""),
              endpoint: endpoint.name,
              url: endpoint.url,
              error: error instanceof Error ? error.message : "NETWORK_ERROR"
            });
            pushCadastreDebug({
              stage: "endpoint-error",
              projectId: String(dossier?.projectId || ""),
              latitude: lat,
              longitude: lon,
              pointSource: String(anchor.source || ""),
              endpoint: endpoint.name,
              url: endpoint.url,
              error: error instanceof Error ? error.message : "NETWORK_ERROR"
            });
            trace.push({
              endpoint: endpoint.name,
              url: endpoint.url,
              latitude: lat,
              longitude: lon,
              radius: endpoint.radius,
              httpStatus: 0,
              durationMs: Math.round(elapsed),
              parcelsCount: 0,
              error: error instanceof Error ? error.message : "NETWORK_ERROR"
            });
          }
        }

        if (normalized.length) break;
      }
    } else {
      sourceName = "cache_recent";
      console.info("[dp-cadastre] cache-hit", {
        projectId: String(dossier?.projectId || ""),
        latitude: lat,
        longitude: lon,
        cachedCount: normalized.length
      });
      pushCadastreDebug({
        stage: "cache-hit",
        projectId: String(dossier?.projectId || ""),
        latitude: lat,
        longitude: lon,
        cachedCount: normalized.length
      });
      trace.push({
        endpoint: "cache_recent",
        url: "localStorage",
        latitude: lat,
        longitude: lon,
        radius: 0,
        httpStatus: 200,
        durationMs: 0,
        parcelsCount: normalized.length,
        error: ""
      });
    }

    if (!normalized.length) {
      normalized = normalizeParcelCandidates(dossier?.cadastralData?.parcels || dossier?.dpGeoContext?.cadastralParcels || []);
      if (normalized.length) {
        sourceName = "local_project_state";
        console.info("[dp-cadastre] local-fallback", {
          projectId: String(dossier?.projectId || ""),
          parcelsCount: normalized.length
        });
        pushCadastreDebug({
          stage: "local-fallback",
          projectId: String(dossier?.projectId || ""),
          parcelsCount: normalized.length
        });
      }
    }

    if (normalized.length) {
      writeParcelSearchCache(lat, lon, normalized, trace);
    }

    geo.gpsLatitude = lat;
    geo.gpsLongitude = lon;
    geo.gpsSource = anchor.source;
    geo.cadastralParcels = normalized.map((parcel) => ({
      id: parcel.id,
      section: parcel.section,
      number: parcel.number,
      surface: parcel.surface,
      commune: parcel.commune,
      insee: parcel.insee,
      geometry: parcel.geometry,
      score: 0,
      confidence: 0,
      flags: {}
    }));

    const roof = Array.isArray(geo.roofGeometries) && geo.roofGeometries.length
      ? polygonFromAny(geo.roofGeometries[0]?.points)
      : [];
    const roofCenter = centroid(roof);
    const building = polygonFromAny(geo?.buildingGeometry || []);
    const buildingCenter = centroid(building);
    const context = {
      gpsPoint: { x: lat, y: lon },
      roofCenterPoint: roofCenter,
      buildingCenterPoint: buildingCenter,
      roofPoints: roof,
      siteCommune: geo?.siteCity
    };

    const ranked = geo.cadastralParcels.map((parcel) => {
      const scored = scoreParcelCandidate(parcel, context);
      return {
        ...parcel,
        score: scored.score,
        confidence: Math.max(0, Math.min(1, scored.score / 120)),
        flags: scored.flags,
        roofCoverage: scored.roofCoverage
      };
    }).sort((a, b) => Number(b.score || 0) - Number(a.score || 0));

    geo.cadastralParcels = ranked;
    const best = ranked[0] || null;
    const second = ranked[1] || null;
    const bestGap = Number(best?.score || 0) - Number(second?.score || 0);
    const bestClear = Boolean(best)
      && Number(best.score || 0) >= 80
      && bestGap >= 25
      && (best?.flags?.gpsInside === true || best?.flags?.roofCenterInside === true)
      && (best?.roofCoverage || 0) >= 0.5;

    if (bestClear) {
      geo.selectedParcel = {
        id: best.id,
        section: best.section,
        number: best.number,
        surface: best.surface,
        commune: best.commune,
        insee: best.insee,
        score: best.score,
        confidence: best.confidence,
        method: "auto_clear"
      };
      geo.selectedParcelGeometry = best.geometry;
      geo.parcelSection = best.section;
      geo.parcelNumber = best.number;
      geo.parcelArea = best.surface;
    } else if (ranked.length === 1) {
      // Une seule candidate : sélection automatique sans ambiguïté.
      const single = ranked[0];
      geo.selectedParcel = {
        id: single.id,
        section: single.section,
        number: single.number,
        surface: single.surface,
        commune: single.commune,
        insee: single.insee,
        score: single.score,
        confidence: single.confidence,
        method: "auto_single"
      };
      geo.selectedParcelGeometry = single.geometry;
      geo.parcelSection = single.section;
      geo.parcelNumber = single.number;
      geo.parcelArea = single.surface;
    } else if (!ranked.length) {
      geo.selectedParcel = null;
      geo.selectedParcelGeometry = [];
      geo.parcelSection = "";
      geo.parcelNumber = "";
      geo.parcelArea = null;
    }

    geo.cadastralSearch = {
      source: sourceName,
      timestamp: new Date().toISOString(),
      endpointCount: trace.length,
      pointUsed: {
        source: anchor.source,
        latitude: lat,
        longitude: lon
      },
      bestScore: Number(best?.score || 0),
      secondScore: Number(second?.score || 0),
      ambiguous: !bestClear && ranked.length > 1,
      notFound: ranked.length === 0
    };

    dossier.dpGeoContext = geo;
    dossier.cadastralData = {
      ...(dossier.cadastralData || {}),
      parcels: ranked,
      selectedParcel: geo.selectedParcel,
      section: geo.parcelSection,
      number: geo.parcelNumber,
      surface: geo.parcelArea,
      latitude: geo.gpsLatitude,
      longitude: geo.gpsLongitude,
      source: sourceName,
      sourcePayload,
      searchTrace: trace,
      pointUsed: geo.cadastralSearch?.pointUsed || null,
      selectionMethod: geo.selectedParcel?.method || (ranked.length ? "manual_required" : "not_found")
    };

    console.info("[dp-cadastre] search-end", {
      projectId: String(dossier?.projectId || ""),
      latitude: lat,
      longitude: lon,
      pointSource: String(anchor.source || ""),
      source: sourceName,
      candidatesCount: ranked.length,
      selectedParcelId: String(geo?.selectedParcel?.id || ""),
      selectionMethod: String(dossier?.cadastralData?.selectionMethod || "")
    });
    pushCadastreDebug({
      stage: "search-end",
      projectId: String(dossier?.projectId || ""),
      latitude: lat,
      longitude: lon,
      pointSource: String(anchor.source || ""),
      source: sourceName,
      candidatesCount: ranked.length,
      selectedParcelId: String(geo?.selectedParcel?.id || ""),
      selectionMethod: String(dossier?.cadastralData?.selectionMethod || "")
    });

    return {
      pointUsed: geo.cadastralSearch.pointUsed,
      candidates: ranked,
      selected: geo.selectedParcel,
      bestClear,
      ambiguous: geo.cadastralSearch.ambiguous,
      notFound: geo.cadastralSearch.notFound,
      trace
    };
  }

  async function autoAttachPanelDatasheet(dossier, folder) {
    if (!dossier?.projectId) return false;

    // Hydratation en memoire d'abord : si l'etat deja persiste est complet, ne rien
    // patcher (une simple ouverture de dossier ne doit jamais creer de version inutile).
    const persistedResolution = folder?.projectState?.dpMairieV1?.panelResolution || null;
    const alreadyResolved = Boolean(
      persistedResolution
      && persistedResolution.dimensionsStatus === "resolved"
      && persistedResolution.datasheetStatus === "resolved"
    );
    if (alreadyResolved) {
      dossier.quoteSnapshot = {
        ...(dossier.quoteSnapshot || {}),
        dpPanelResolution: persistedResolution
      };
      return false;
    }

    const quotation = folder?.projectState?.quotation || {};
    const summary = quotation?.summary || {};
    const quoteSnapshot = dossier?.quoteSnapshot || {};
    const panelLine = pickPanelLineItem(quotation, quoteSnapshot);
    const hints = {
      selectedProductId: panelLine?.selectedProductId || panelLine?.productId || quoteSnapshot?.selectedProductId || "",
      panelLabel: quoteSnapshot?.panelLabel || summary?.panelLabel || "",
      designation: panelLine?.designation || "",
      description: panelLine?.description || "",
      model: panelLine?.model || "",
      brand: panelLine?.brand || "",
      sku: panelLine?.sku || "",
      supplierReference: panelLine?.supplierReference || ""
    };

    let products = [];
    try {
      const payload = await apiJson("/api/products/v1?include_inactive=true");
      products = Array.isArray(payload?.items) ? payload.items : [];
    } catch {
      products = [];
    }
    const product = findPanelProductInCatalog(products, hints);

    const dimsFromQuote = {
      widthM: Number(quoteSnapshot?.panelWidthM || quoteSnapshot?.panelWidth || summary?.panelWidthM || summary?.panelWidth || 0),
      heightM: Number(quoteSnapshot?.panelHeightM || quoteSnapshot?.panelHeight || summary?.panelHeightM || summary?.panelHeight || 0),
      thicknessM: Number(quoteSnapshot?.panelThicknessM || quoteSnapshot?.panelThickness || summary?.panelThicknessM || summary?.panelThickness || 0)
    };
    const dimsAlreadyKnown = Number.isFinite(dimsFromQuote.widthM) && dimsFromQuote.widthM > 0
      && Number.isFinite(dimsFromQuote.heightM) && dimsFromQuote.heightM > 0;

    const textCandidates = [
      panelLine?.description,
      panelLine?.designation,
      panelLine?.dimensions,
      quoteSnapshot?.panelLabel,
      summary?.panelLabel,
      product?.dimensions,
      product?.description,
      product?.designation,
      product?.model,
      product?.power
    ].filter(Boolean);
    let parsedDims = null;
    for (let index = 0; index < textCandidates.length; index += 1) {
      const parsed = parsePanelDimensionsFromText(textCandidates[index]);
      if (parsed && Number(parsed.widthM) > 0 && Number(parsed.heightM) > 0) {
        parsedDims = parsed;
        break;
      }
    }

    const docs = Array.isArray(dossier.technicalDocuments) ? [...dossier.technicalDocuments] : [];
    const hasSheet = hasDatasheetDocument({ ...dossier, technicalDocuments: docs });
    const datasheetUrl = String(product?.datasheetUrl || "").trim();

    let changed = false;
    let nextWidthM = dimsFromQuote.widthM;
    let nextHeightM = dimsFromQuote.heightM;
    let nextThicknessM = Number.isFinite(dimsFromQuote.thicknessM) && dimsFromQuote.thicknessM > 0 ? dimsFromQuote.thicknessM : 0;
    let dimensionsSource = dimsAlreadyKnown ? "quotation_summary" : "unresolved";

    if (!dimsAlreadyKnown && parsedDims) {
      nextWidthM = Number(parsedDims.widthM);
      nextHeightM = Number(parsedDims.heightM);
      if (Number.isFinite(parsedDims.thicknessM) && Number(parsedDims.thicknessM) > 0) {
        nextThicknessM = Number(parsedDims.thicknessM);
      }
      dimensionsSource = product?.dimensions ? "product_catalog" : "quotation_item_description";
      changed = true;
    }

    if (!hasSheet && datasheetUrl) {
      docs.push({
        name: String(product?.designation || product?.model || "Fiche technique panneau"),
        title: String(product?.designation || product?.model || "Fiche technique panneau"),
        type: "datasheet",
        url: datasheetUrl,
        source: "products-catalog-auto",
        linkedAt: new Date().toISOString(),
        productId: String(product?.productId || "")
      });
      changed = true;
    }

    const datasheetSource = hasDatasheetDocument({ ...dossier, technicalDocuments: docs })
      ? (hasSheet ? "project_documents" : "product_catalog")
      : "unresolved";

    const panelResolution = {
      productMatched: Boolean(product),
      productId: String(product?.productId || ""),
      dimensionsStatus: (Number.isFinite(nextWidthM) && nextWidthM > 0 && Number.isFinite(nextHeightM) && nextHeightM > 0) ? "resolved" : "unresolved",
      dimensionsSource,
      datasheetStatus: datasheetSource === "unresolved" ? "unresolved" : "resolved",
      datasheetSource,
      updatedAt: new Date().toISOString()
    };

    const nextQuoteSnapshot = {
      ...quoteSnapshot,
      panelWidthM: Number.isFinite(nextWidthM) && nextWidthM > 0 ? nextWidthM : quoteSnapshot?.panelWidthM,
      panelHeightM: Number.isFinite(nextHeightM) && nextHeightM > 0 ? nextHeightM : quoteSnapshot?.panelHeightM,
      panelThicknessM: Number.isFinite(nextThicknessM) && nextThicknessM > 0 ? nextThicknessM : quoteSnapshot?.panelThicknessM,
      dpPanelResolution: panelResolution,
      panelLabel: quoteSnapshot?.panelLabel || summary?.panelLabel || panelLine?.designation || product?.designation || ""
    };

    dossier.quoteSnapshot = nextQuoteSnapshot;
    dossier.technicalDocuments = docs;

    // hydrationChanged : diff reel entre l'etat backend persiste et l'etat hydrate.
    // Si aucune donnee nouvelle n'est réellement necessaire, aucun PATCH n'est envoye.
    const hydrationChanged = changed
      || persistedResolution?.dimensionsStatus !== panelResolution.dimensionsStatus
      || persistedResolution?.datasheetStatus !== panelResolution.datasheetStatus;
    if (!hydrationChanged) {
      return false;
    }

    await persistProjectStatePatch(
      dossier.projectId,
      "dp.mairie.auto.panel_product_hydration",
      {
        documents: docs,
        dpMairieV1: {
          ...(folder?.projectState?.dpMairieV1 || {}),
          panelResolution,
          resolvedTechnicalData: {
            ...((folder?.projectState?.dpMairieV1 || {}).resolvedTechnicalData || {}),
            panelDimensions: {
              panelWidthM: Number.isFinite(nextWidthM) && nextWidthM > 0 ? nextWidthM : null,
              panelHeightM: Number.isFinite(nextHeightM) && nextHeightM > 0 ? nextHeightM : null,
              panelThicknessM: Number.isFinite(nextThicknessM) && nextThicknessM > 0 ? nextThicknessM : null,
              source: dimensionsSource,
              updatedAt: new Date().toISOString(),
              quoteSignedProtected: true
            }
          }
        }
      },
      {
        source: "dp-mairie-auto",
        productId: panelResolution.productId || null,
        dimensionsStatus: panelResolution.dimensionsStatus,
        datasheetStatus: panelResolution.datasheetStatus
      }
    ).catch(() => {});
    return true;
  }

  function getStudyCaptureImagesFromAppState() {
    const appState = getState() || {};
    const layoutState = appState?.layoutState || {};
    const captureCandidates = [
      {
        dataUrl: String(layoutState?.studyImage?.dataUrl || ""),
        name: "capture_etude_page3_calepinage",
        type: "proche",
        category: "photoProche1"
      },
      {
        dataUrl: String(appState?.layoutCapture?.dataUrl || ""),
        name: "capture_etude_page6_insertion",
        type: "insertion",
        category: "photoInsertion"
      },
      {
        dataUrl: String(appState?.productionLayoutImage?.dataUrl || ""),
        name: "capture_etude_page6_toiture",
        type: "lointaine",
        category: "photoLointaine"
      }
    ];

    const seen = new Set();
    return captureCandidates
      .filter((item) => item.dataUrl.startsWith("data:image/"))
      .filter((item) => {
        if (seen.has(item.dataUrl)) return false;
        seen.add(item.dataUrl);
        return true;
      });
  }

  async function autoAttachStudyPagePhotos(dossier, geo) {
    if (!dossier?.projectId) return false;
    const captures = getStudyCaptureImagesFromAppState();
    if (!captures.length) return false;

    const existing = Array.isArray(dossier?.photos) ? [...dossier.photos] : [];
    const existingByName = new Set(existing.map((item) => String(item?.fileName || "").trim()).filter(Boolean));

    const lat = Number(geo?.gpsLatitude);
    const lon = Number(geo?.gpsLongitude);
    const generated = captures
      .filter((capture) => !existingByName.has(`${capture.name}.png`))
      .map((capture, index) => ({
        id: `study-capture-${Date.now()}-${index}`,
        fileName: `${capture.name}.png`,
        distanceType: capture.type,
        category: capture.category,
        comment: "Capture reprise automatiquement depuis l'étude (page 3/6)",
        source: "study-pages-auto",
        date: new Date().toISOString(),
        dataUrl: capture.dataUrl,
        lat: Number.isFinite(lat) ? lat : null,
        lng: Number.isFinite(lon) ? lon : null,
        photoGps: Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lng: lon } : null,
        manualPlacement: false
      }));

    if (!generated.length) return false;

    dossier.photos = [...existing, ...generated];
    dossier.installationSnapshot = {
      ...(dossier.installationSnapshot || {}),
      photos: [...(Array.isArray(dossier?.installationSnapshot?.photos) ? dossier.installationSnapshot.photos : []), ...generated]
    };

    await persistProjectStatePatch(
      dossier.projectId,
      "dp.mairie.auto.photos.study_pages",
      {
        photos: dossier.photos,
        installation: {
          ...(dossier.installationSnapshot || {}),
          photos: dossier.installationSnapshot.photos,
        },
      },
      { source: "study-pages-auto", generated: generated.length }
    );
    return true;
  }

  async function autoEnsureSatellitePhotos(dossier, geo) {
    if (!dossier?.projectId) return false;
    const existing = Array.isArray(dossier?.photos) ? [...dossier.photos] : [];
    const normalizedTypes = existing.map((item) => normalizeText(item?.distanceType || item?.type || item?.category || ""));
    const procheCount = normalizedTypes.filter((item) => item.includes("proche")).length;
    const hasLointaine = normalizedTypes.some((item) => item.includes("lointaine") || item.includes("lointain"));
    const hasInsertion = normalizedTypes.some((item) => item.includes("insertion"));
    const lat = Number(geo?.gpsLatitude);
    const lon = Number(geo?.gpsLongitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;

    const toAppend = [];
    if (procheCount < 1) {
      toAppend.push({ type: "proche", category: "photoProche1", suffix: "proche_1" });
    }
    if (procheCount < 2) {
      toAppend.push({ type: "proche", category: "photoProche2", suffix: "proche_2" });
    }
    if (!hasLointaine) {
      toAppend.push({ type: "lointaine", category: "photoLointaine", suffix: "lointaine" });
    }
    if (!hasInsertion) {
      toAppend.push({ type: "insertion", category: "photoInsertion", suffix: "insertion" });
    }
    if (!toAppend.length) return false;

    const nowIso = new Date().toISOString();
    const generated = toAppend.map((entry) => ({
      id: `sat-${entry.suffix}-${Date.now()}`,
      fileName: `satellite_auto_${entry.suffix}.png`,
      storagePath: "",
      distanceType: entry.type,
      category: entry.category,
      comment: "Capture automatique satellite",
      date: nowIso,
      source: "satellite-service",
      lat,
      lng: lon,
      photoGps: { lat, lng: lon },
      manualPlacement: false
    }));

    dossier.photos = [...existing, ...generated];
    dossier.installationSnapshot = {
      ...(dossier.installationSnapshot || {}),
      photos: [...(Array.isArray(dossier?.installationSnapshot?.photos) ? dossier.installationSnapshot.photos : []), ...generated]
    };

    await persistProjectStatePatch(
      dossier.projectId,
      "dp.mairie.auto.photos.satellite",
      {
        photos: dossier.photos,
        installation: {
          ...(dossier.installationSnapshot || {}),
          photos: dossier.installationSnapshot.photos,
        },
      },
      { source: "satellite-service", generated: generated.length }
    );
    return true;
  }

  function deriveAutonomousInsightsFromProjectState(projectState = {}) {
    const twinRoot = (projectState?.digitalTwinElectricalV1 && typeof projectState.digitalTwinElectricalV1 === "object")
      ? projectState.digitalTwinElectricalV1
      : {};
    const versions = Array.isArray(twinRoot?.versions) ? twinRoot.versions : [];
    const activeVersion = Number(twinRoot?.activeVersion || 0);
    let snapshot = {};
    for (let index = versions.length - 1; index >= 0; index -= 1) {
      const row = versions[index] || {};
      if (!activeVersion || Number(row?.version || 0) === activeVersion) {
        snapshot = row?.snapshot && typeof row.snapshot === "object" ? row.snapshot : {};
        if (Object.keys(snapshot).length) break;
      }
    }

    const singleLineCandidate = snapshot?.singleLineSvg
      || snapshot?.singleLineDiagram
      || snapshot?.singleLine
      || projectState?.singleLineDiagramV1
      || projectState?.electrical?.singleLineDiagram
      || projectState?.electrical?.singleLine
      || projectState?.electrical?.singleLineSvg;
    const principleCandidate = snapshot?.principleSvg
      || snapshot?.principleDiagram
      || snapshot?.principle
      || projectState?.electrical?.principleDiagram
      || projectState?.electrical?.principle
      || projectState?.electrical?.principleSvg;
    const bomItems = Array.isArray(snapshot?.billOfMaterial?.items)
      ? snapshot.billOfMaterial.items
      : Array.isArray(snapshot?.bom?.items)
        ? snapshot.bom.items
        : Array.isArray(projectState?.electrical?.billOfMaterial?.items)
          ? projectState.electrical.billOfMaterial.items
        : Array.isArray(projectState?.material?.bom?.items)
          ? projectState.material.bom.items
          : [];
    const protections = Array.isArray(snapshot?.protections)
      ? snapshot.protections
      : Array.isArray(projectState?.electrical?.protections)
        ? projectState.electrical.protections
        : [];
    const cables = Array.isArray(snapshot?.cables)
      ? snapshot.cables
      : Array.isArray(projectState?.electrical?.cables)
        ? projectState.electrical.cables
        : [];

    return {
      digitalTwinAvailable: Boolean(
        Object.keys(twinRoot).length
        || Object.keys(snapshot).length
        || singleLineCandidate
        || principleCandidate
        || bomItems.length
        || protections.length
        || cables.length
      ),
      singleLineDiagramAvailable: Boolean(singleLineCandidate),
      principleDiagramAvailable: Boolean(principleCandidate),
      bomAvailable: bomItems.length > 0,
      bomCount: bomItems.length,
      protectionsAvailable: protections.length > 0,
      cablesAvailable: cables.length > 0
    };
  }

  async function autoHydrateDossierFromSources(dossier, folder) {
    const geo = ensureDossierGeoContext(dossier);
    const quotation = folder?.projectState?.quotation || {};
    const summary = quotation?.summary || {};
    const layout = folder?.projectState?.layout || {};
    const dpState = folder?.projectState?.dpMairieV1 || {};
    if (dpState?.resolvedTechnicalData && typeof dpState.resolvedTechnicalData === "object") {
      dossier.resolvedTechnicalData = {
        ...(dossier.resolvedTechnicalData || {}),
        ...dpState.resolvedTechnicalData
      };
    }
    dossier.autonomousInsights = deriveAutonomousInsightsFromProjectState(folder?.projectState || {});
    let changed = false;

    if ((!geo.siteAddress || !geo.sitePostalCode || !geo.siteCity) && layout?.address) {
      geo.siteAddress = String(layout.address.line || layout.address.line1 || geo.siteAddress || "").trim();
      geo.sitePostalCode = String(layout.address.postalCode || geo.sitePostalCode || "").trim();
      geo.siteCity = String(layout.address.city || geo.siteCity || "").trim();
      changed = true;
    }

    const gpsLat = Number(layout?.gps?.latitude);
    const gpsLon = Number(layout?.gps?.longitude);
    if ((!Number.isFinite(Number(geo.gpsLatitude)) || !Number.isFinite(Number(geo.gpsLongitude))) && Number.isFinite(gpsLat) && Number.isFinite(gpsLon)) {
      geo.gpsLatitude = gpsLat;
      geo.gpsLongitude = gpsLon;
      geo.gpsSource = "layout_gps";
      geo.validation = {
        ...(geo.validation || {}),
        gpsValidated: true,
        gpsValidatedAt: (geo.validation || {}).gpsValidatedAt || new Date().toISOString(),
        gpsValidatedBy: (geo.validation || {}).gpsValidatedBy || "dp-mairie-auto"
      };
      changed = true;
    }

    const quoteSnapshot = dossier.quoteSnapshot || {};
    const inferredCount = Math.max(
      safeNumber(quoteSnapshot?.panelCount),
      safeNumber(summary?.panelCount),
      inferPanelCountFromQuoteItems(quotation?.items || quoteSnapshot?.items)
    );
    const currentAddress = String(quoteSnapshot?.address || "").trim();
    const inferredAddress = String((currentAddress === "-" ? "" : currentAddress) || geo.siteAddress || "").trim();
    if (
      inferredCount > 0 && Number(quoteSnapshot?.panelCount || 0) !== Number(inferredCount)
      || (inferredAddress && (!currentAddress || currentAddress === "-"))
    ) {
      dossier.quoteSnapshot = {
        ...quoteSnapshot,
        panelCount: Number(inferredCount),
        powerKwc: safeNumber(quoteSnapshot?.powerKwc || summary?.powerKwc),
        address: inferredAddress || quoteSnapshot?.address || ""
      };
      changed = true;
    }

    if (!(Array.isArray(geo.cadastralParcels) && geo.cadastralParcels.length)) {
      try {
        await searchParcelsAroundGps(dossier, geo);
        if (Array.isArray(geo.cadastralParcels) && geo.cadastralParcels.length) {
          geo.validation = {
            ...(geo.validation || {}),
            cadastralValidated: true,
            cadastralValidatedAt: (geo.validation || {}).cadastralValidatedAt || new Date().toISOString(),
            cadastralValidatedBy: (geo.validation || {}).cadastralValidatedBy || "dp-mairie-auto"
          };
          changed = true;
        }
      } catch {
        // Keep manual fallback if external cadastral API is not reachable.
      }
    }

    if (changed && dossier?.projectId) {
      await persistProjectStatePatch(
        dossier.projectId,
        "dp.mairie.auto.hydration",
        {
          dpMairieV1: {
            ...(folder?.projectState?.dpMairieV1 || {}),
            geoValidation: {
              ...(geo.validation || {}),
            },
          },
          layout: {
            ...(layout || {}),
            address: {
              ...(layout?.address || {}),
              line: geo.siteAddress,
              postalCode: geo.sitePostalCode,
              city: geo.siteCity,
            },
            gps: {
              ...(layout?.gps || {}),
              latitude: geo.gpsLatitude,
              longitude: geo.gpsLongitude,
            },
          },
          cadastre: {
            ...(dossier.cadastralData || {}),
            parcels: geo.cadastralParcels || [],
            selectedParcel: geo.selectedParcel || null,
            section: geo.parcelSection || "",
            number: geo.parcelNumber || "",
            surface: geo.parcelArea || null,
            latitude: geo.gpsLatitude,
            longitude: geo.gpsLongitude,
          },
          quotation: {
            ...(quotation || {}),
            summary: {
              ...(summary || {}),
              panelCount: Number(dossier?.quoteSnapshot?.panelCount || summary?.panelCount || 0),
            },
          },
        },
        { source: "dp-mairie-auto" }
      );
    }

    await autoAttachStudyPagePhotos(dossier, geo).catch(() => {});
    await autoAttachPanelDatasheet(dossier, folder).catch(() => {});
    await autoEnsureSatellitePhotos(dossier, geo).catch(() => {});
  }

  async function refreshDossierInputs(current) {
    const folder = await loadClientFolder(current.clientId);
    state.selectedFolder = folder;
    const row = state.clients.find((entry) => String(entry.clientId) === String(current.clientId) || String(entry.projectId) === String(current.projectId)) || state.selectedClientRow;
    if (!row) {
      throw new Error("Client introuvable pour actualisation.");
    }
    state.selectedClientRow = row;
    const quotes = extractProjectQuotesFromFolder(folder, row.quotations || []);
    const selectedQuote = quotes.find((entry) => String(entry.quoteId || entry.id) === String(current.quoteId) && Number(entry.quoteVersion || entry.version || 1) === Number(current.quoteVersion || 1)) || quotes[0] || current.quoteSnapshot;

    const rebuilt = buildDossierSnapshotFromSelection(row, selectedQuote, folder);
    rebuilt.validation = current.validation || rebuilt.validation;
    rebuilt.generated = current.generated || rebuilt.generated;
    rebuilt.depositReadiness = current.depositReadiness || rebuilt.depositReadiness;
    rebuilt.currentVersion = Number(current.currentVersion || rebuilt.currentVersion || 1);
    // Préserver les résultats du resolver pour éviter la boucle infinie "en cours...".
    rebuilt.dpResolverLastResults = current.dpResolverLastResults || rebuilt.dpResolverLastResults;
    // Préserver les captures Street View et les photomontages DP6 (survivent aux rebuilds).
    rebuilt.dp6PhotoMontage = current.dp6PhotoMontage || rebuilt.dp6PhotoMontage;
    // Préserver tous les montages DP6 (structure multi-vues)
    if (Array.isArray(current.dp6Montages) && current.dp6Montages.length > 0) {
      rebuilt.dp6Montages = current.dp6Montages;
    }
    if (Array.isArray(current.photos)) {
      rebuilt.photos = Array.isArray(rebuilt.photos) ? rebuilt.photos : [];
      current.photos.filter(p => ["photoProche1", "photoLointaine", "photoInsertion"].includes(p.category) && p.source === "streetview-integrated" && p.dataUrl).forEach(svPhoto => {
        const idx = rebuilt.photos.findIndex(p => p.category === svPhoto.category && p.source === "streetview-integrated");
        if (idx >= 0) rebuilt.photos[idx] = svPhoto;
        else rebuilt.photos.push(svPhoto);
      });
    }
    await autoHydrateDossierFromSources(rebuilt, folder);
    applyAutoVisualValidationFromGeneratedPieces(rebuilt, "dp-mairie-auto-refresh");
    // Recalculer le statut depuis l'objet complet après hydratation.
    rebuilt.status = detectDossierStatus(rebuilt);
    rebuilt.updatedAt = new Date().toISOString();
    saveStoredProject(rebuilt);
    state.selectedDossierId = rebuilt.projectId;
    state.selectedQuote = selectedQuote;
    state.selectedQuoteId = String(selectedQuote?.quoteId || selectedQuote?.id || selectedQuote?.reference || "");
    state.dossiers = loadStoredProjects();
    return rebuilt;
  }

  async function preselectQuoteSelection(selection = {}) {
    const clientId = String(selection.clientId || "").trim();
    const projectId = String(selection.projectId || "").trim();
    const quoteId = String(selection.quoteId || "").trim();
    const quoteNumber = String(selection.quoteNumber || "").trim();
    const quoteVersion = Number(selection.quoteVersion || 0);

    if (!clientId || !projectId || !quoteId || !quoteVersion) {
      return { ok: false, message: "Preselection DP impossible: identifiants incomplets." };
    }

    if (!Array.isArray(state.clients) || !state.clients.length) {
      await loadClients();
    }

    let row = state.clients.find((entry) => String(entry.clientId) === clientId)
      || state.clients.find((entry) => String(entry.projectId) === projectId);

    let folder = null;
    if (!row && clientId) {
      folder = await loadClientFolder(clientId).catch(() => null);
      if (folder) {
        row = {
          clientId,
          projectId: String(folder?.projectId || projectId || ""),
          projectReference: String(folder?.projectReference || "-"),
          clientReference: String(folder?.clientReference || clientId || "-"),
          fullName: String(folder?.header?.fullName || [folder?.clientInfo?.firstName, folder?.clientInfo?.lastName].filter(Boolean).join(" ") || "Client"),
          firstName: String(folder?.clientInfo?.firstName || ""),
          lastName: String(folder?.clientInfo?.lastName || ""),
          company: String(folder?.header?.company || ""),
          email: String(folder?.header?.email || folder?.clientInfo?.email || ""),
          phone: String(folder?.header?.phone || folder?.clientInfo?.phone || ""),
          address: String(folder?.clientInfo?.address || ""),
          postalCode: String(folder?.clientInfo?.postalCode || ""),
          city: String(folder?.clientInfo?.city || ""),
          status: String(folder?.header?.status || "PROSPECT"),
          updatedAt: null,
          installationPowerKwc: 0,
          remainingToPay: 0,
          quotations: [],
          supplierOrders: [],
          documents: [],
          sourceRow: null
        };
      }
    }

    if (!row) {
      return { ok: false, message: "Client introuvable dans la liste CRM." };
    }

    folder = folder || await loadClientFolder(clientId);
    const projectQuotes = extractProjectQuotesFromFolder(folder, row?.quotations || []);
    const selectedQuote = projectQuotes.find((quote) =>
      String(quote.quoteId || quote.id || "") === quoteId
      && Number(quote.quoteVersion || quote.version || 1) === quoteVersion
    ) || projectQuotes.find((quote) => String(quote.quoteId || quote.id || "") === quoteId)
      || projectQuotes.find((quote) =>
        String(quote.quoteNumber || quote.reference || "") === quoteNumber
        && Number(quote.quoteVersion || quote.version || 1) === quoteVersion
      )
      || projectQuotes.find((quote) => String(quote.quoteNumber || quote.reference || "") === quoteNumber)
      || projectQuotes[0]
      || null;

    if (!selectedQuote) {
      return { ok: false, message: "Devis introuvable dans le projet cible." };
    }

    state.selectedClientRow = row;
    state.selectedClientId = clientId;
    state.selectedProjectId = projectId;
    state.selectedProjectRow = {
      projectId,
      projectReference: folder?.projectReference || row?.projectReference || "-",
      clientId
    };
    state.selectedFolder = folder;
    state.selectedProjectQuotes = projectQuotes;
    state.selectedQuote = selectedQuote;
    state.selectedQuoteId = String(selectedQuote.quoteId || selectedQuote.id || selectedQuote.reference || "");
    state.wizardOpen = true;
    state.wizardStep = 3;
    state.error = "Devis présélectionné. Vérifiez puis cliquez sur Créer le dossier DP.";
    const preselectedDossier = buildDossierSnapshotFromSelection(row, selectedQuote, folder);
    scheduleProactivePreparation(preselectedDossier, "preselect");
    render();
    return { ok: true };
  }

  function filteredClients() {
    const query = normalizeText(state.search);
    return state.clients.filter((row) => {
      const dossier = getStoredProject(row.projectId);
      if (state.filter === "active" && dossier && isArchivedStatus(dossier.status)) return false;
      if (state.filter === "archived" && (!dossier || !isArchivedStatus(dossier.status))) return false;
      if (!query) return true;
      return buildRowSearchBlob(row).includes(query);
    });
  }

  function getSelectedDossier() {
    if (!state.selectedDossierId) return null;
    return getStoredProject(state.selectedDossierId) || null;
  }

  function selectClient(row) {
    state.selectedClientRow = row;
    state.selectedClientId = row?.clientId || "";
    state.selectedProjectId = row?.projectId || "";
    state.selectedProjectRow = {
      projectId: row?.projectId || "",
      projectReference: row?.projectReference || "-",
      clientId: row?.clientId || ""
    };
    state.selectedProjectQuotes = [];
    state.selectedQuote = null;
    state.selectedQuoteId = "";
    state.selectedFolder = null;
    state.wizardStep = 2;
    state.wizardOpen = true;
    state.error = "";
    render();
    loadClientFolder(row.clientId)
      .then((folder) => {
        state.selectedFolder = folder;
        const projectId = folder?.projectId || row?.projectId || "";
        state.selectedProjectId = projectId;
        state.selectedProjectRow = {
          projectId,
          projectReference: folder?.projectReference || row?.projectReference || "-",
          clientId: row?.clientId || ""
        };
        state.selectedProjectQuotes = extractProjectQuotesFromFolder(folder, row?.quotations || []).filter((quote) =>
          isQuoteEligibleForDp(quote, state.includeDraftQuotes)
        );
        state.wizardStep = 2;
        render();
      })
      .catch((error) => {
        state.error = error instanceof Error ? error.message : "Impossible de charger le dossier client.";
        render();
      });
  }

  function selectProject() {
    if (!state.selectedProjectId) {
      state.error = "Aucun projet enregistré pour ce client.";
      render();
      return;
    }
    state.wizardStep = 3;
    render();
  }

  function selectQuote(quote) {
    state.selectedQuote = quote;
    state.selectedQuoteId = quote?.quoteId || quote?.id || quote?.reference || "";
    render();
  }

  function createDossierFromSelection() {
    if (!state.selectedClientRow || !state.selectedQuote) {
      setError("Sélection client/devis incomplète.");
      render();
      return;
    }
    if (!state.selectedProjectId) {
      setError("Aucun projet sélectionné.");
      render();
      return;
    }
    if (!state.selectedQuote?.quoteId && !state.selectedQuote?.id) {
      setError("Devis non enregistré : quoteId manquant.");
      render();
      return;
    }
    const folder = state.selectedFolder || null;
    const selectedClient = {
      ...state.selectedClientRow,
      projectId: state.selectedProjectId,
      projectReference: state.selectedProjectRow?.projectReference || state.selectedClientRow.projectReference
    };
    const dossier = buildDossierSnapshotFromSelection(selectedClient, state.selectedQuote, folder);
    dossier.status = detectDossierStatus(dossier);
    dossier.lastSyncedFromQuoteAt = new Date().toISOString();
    saveStoredProject(dossier);
    state.selectedDossierId = dossier.projectId;
    state.wizardOpen = false;
    state.wizardStep = 1;
    state.dossiers = loadStoredProjects();
    render();

    if (isQuoteValidatedForAutoDp(state.selectedQuote || {})) {
      window.setTimeout(() => {
        runAutonomousDpPipeline(dossier, { trigger: "quote-validated", silentAssist: true }).catch(() => {});
      }, 0);
    }
  }

  async function generateSelectedDossier() {
    const dossier = getSelectedDossier() || (state.selectedClientRow && state.selectedQuote ? buildDossierSnapshotFromSelection(state.selectedClientRow, state.selectedQuote, state.selectedFolder) : null);
    if (!dossier?.projectId) {
      setError("Aucun projet DP sélectionné.");
      render();
      return;
    }
    if (!dossier.clientId || !dossier.projectId || !dossier.quoteId || !Number(dossier.quoteVersion)) {
      setError("Création DP bloquée: client/projet/devis non enregistrés ou identifiants incomplets.");
      render();
      return;
    }
    const readiness = evaluateDossierInputChecklist(dossier, "generation");
    if (!readiness.ready) {
      if (readiness.missing.length) {
        const missingLabels = readiness.missing.map((item) => item.label).join(", ");
        setError(`DP_INPUTS_MISSING: ${missingLabels}`);
      } else {
        setError("DP_INPUTS_IN_PROGRESS");
      }
      render();
      return;
    }
    // Bootstrapper le contexte géographique depuis cadastralData si nécessaire.
    ensureDossierGeoContext(dossier);
    const geoValidation = dossier?.dpGeoContext?.validation || {};
    const geo = dossier.dpGeoContext;
    const catData = dossier.cadastralData || {};

    // GPS : fallback depuis cadastralData quand dpGeoContext est vide.
    const hasGpsCoords = (Number.isFinite(Number(geo.gpsLatitude)) && Number.isFinite(Number(geo.gpsLongitude)))
      || (Number.isFinite(Number(catData.latitude)) && Number.isFinite(Number(catData.longitude)));
    if (!hasGpsCoords) {
      setError("DP_GPS_NOT_VALIDATED");
      render();
      return;
    }
    // Peupler dpGeoContext depuis cadastralData si absent.
    if (!Number.isFinite(Number(geo.gpsLatitude)) && Number.isFinite(Number(catData.latitude))) {
      geo.gpsLatitude = Number(catData.latitude);
      geo.gpsLongitude = Number(catData.longitude);
      geo.hasGps = true;
    }
    // Auto-valider GPS systématiquement quand les coordonnées sont présentes.
    geo.validation = {
      ...(geo.validation || {}),
      gpsValidated: true,
      gpsValidatedAt: geo.validation?.gpsValidatedAt || new Date().toISOString(),
      gpsValidatedBy: geo.validation?.gpsValidatedBy || "dp-mairie-auto-generate"
    };

    // Cadastre : peupler depuis cadastralData si nécessaire.
    if (!Array.isArray(geo.cadastralParcels) || !geo.cadastralParcels.length) {
      const catParcels = Array.isArray(catData.parcels) ? catData.parcels : [];
      if (catParcels.length) geo.cadastralParcels = catParcels;
    }
    const hasParcel = Array.isArray(geo.cadastralParcels) && geo.cadastralParcels.length > 0;
    if (hasParcel) {
      // Auto-valider et sélectionner la parcelle si pas encore fait.
      geo.validation = {
        ...(geo.validation || {}),
        cadastralValidated: true,
        cadastralValidatedAt: geo.validation?.cadastralValidatedAt || new Date().toISOString(),
        cadastralValidatedBy: geo.validation?.cadastralValidatedBy || "dp-mairie-auto-generate"
      };
      if (!geo.selectedParcel) {
        const p = geo.cadastralParcels[0];
        geo.selectedParcel = p;
        geo.selectedParcelGeometry = geo.selectedParcelGeometry || polygonFromAny(p?.geometry);
        geo.parcelSection = String(p?.section || p?.properties?.section || "");
        geo.parcelNumber = String(p?.number || p?.numero || p?.properties?.numero || "");
        geo.parcelArea = Number(p?.surface || p?.contenance || p?.properties?.contenance || 0) || null;
      }
    }
    // Pas de parcelle connue : continuer quand même (le backend peut en chercher une).
    dossier.dpGeoContext = geo;

    // Génération client-side immédiate : DP1, DP2, DP4, DP7, DP8, DP11.
    if (dpSvModule?.buildAllDpDocumentsClientSide) {
      dpSvModule.buildAllDpDocumentsClientSide(dossier, readSvCapturesV1(dossier.projectId));
      applyAutoVisualValidationFromGeneratedPieces(dossier, "dp-mairie-client-build");
    }

    try {
      const payload = await apiJson(`/api/extensions/dp-mairie-v1/projects/${encodeURIComponent(dossier.projectId)}/generate?actor=dp-mairie-ui`, { method: "POST" });
      // Fusionner : les données backend enrichissent sans écraser les artefacts client déjà générés.
      // Un statut local "a regenerer" ne doit jamais survivre a une regeneration reussie.
      const clientPiecesStatus = Object.fromEntries(
        Object.entries(dossier.generated?.dpPiecesStatus || {})
          .filter(([, value]) => !isRegenerablePieceStatus(value?.status))
      );
      dossier.generated = { ...(payload.documents || {}), dpPiecesStatus: { ...(payload.documents?.dpPiecesStatus || {}), ...clientPiecesStatus } };
      dossier.depositReadiness = payload.depositReadiness || dossier.depositReadiness;
      dossier.dpPiecesStatus = { ...(payload.dpPiecesStatus || {}), ...clientPiecesStatus };
      dossier.dpVisualReadiness = payload.dpVisualReadiness || {};
      dossier.toRegeneratePieces = [];
      applyAutoVisualValidationFromGeneratedPieces(dossier, "dp-mairie-auto-generate");
    } catch (backendErr) {
      // Le backend peut ne pas avoir la route — les documents client-side sont déjà présents.
      console.warn("[DP] Backend generate failed, using client-side artifacts:", backendErr?.message);
    }

    applyAutoVisualValidationFromGeneratedPieces(dossier, "dp-mairie-final");
    dossier.generatedAt = new Date().toISOString();
    dossier.status = detectDossierStatus(dossier);
    dossier.currentVersion = Number(dossier.currentVersion || 1) + 1;
    dossier.updatedAt = new Date().toISOString();
    dossier.updatedBy = "dp-mairie-ui";
    saveStoredProject(dossier);
    state.dossiers = loadStoredProjects();
    state.selectedDossierId = dossier.projectId;
    render();
  }

  function openSelectedDossier() {
    if (!state.selectedDossierId && state.selectedClientRow) {
      state.selectedDossierId = state.selectedClientRow.projectId;
    }
    state.wizardOpen = false;
    render();
  }

  function switchFilter(filter) {
    state.filter = filter;
    render();
  }

  function renderWizardProgress(currentDossier) {
    const steps = ["Devis", "Etude et calepinage", "Previsualisation", "Finalisation"];
    const nav = document.createElement("nav");
    nav.className = "dp-wizard-progress";
    const maxAccessible = currentDossier ? 4 : 1;

    steps.forEach((label, index) => {
      const stepNumber = index + 1;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "dp-wizard-progress-item";
      if (stepNumber < state.wizardStep) button.classList.add("is-done");
      if (stepNumber === state.wizardStep) button.classList.add("is-active");
      if (stepNumber > state.wizardStep) button.classList.add("is-future");

      const canAccess = stepNumber <= Math.max(state.wizardStep, maxAccessible);
      button.disabled = !canAccess;
      button.addEventListener("click", () => {
        if (!canAccess) return;
        state.activePieceDialog = null;
        setWizardStep(stepNumber);
      });

      const circle = document.createElement("span");
      circle.className = "dp-wizard-progress-circle";
      circle.textContent = stepNumber < state.wizardStep ? "\u2713" : String(stepNumber);
      const text = document.createElement("span");
      text.className = "dp-wizard-progress-label";
      text.textContent = label;

      button.appendChild(circle);
      button.appendChild(text);
      nav.appendChild(button);
    });

    return nav;
  }

  function renderWizard(panel) {
    const stepTitle = document.createElement("h3");
    stepTitle.textContent = "Nouvelle DP";
    panel.appendChild(stepTitle);

    const currentDossier = getSelectedDossier();
    panel.appendChild(renderWizardProgress(currentDossier));

    if (state.wizardStep === 1) {
      const stepHeading = document.createElement("h4");
      stepHeading.textContent = "Choisir le devis";
      panel.appendChild(stepHeading);

      // Barre de recherche + toggle brouillons
      const searchRow = document.createElement("div");
      searchRow.style.cssText = "display:flex;gap:8px;align-items:center;margin-bottom:8px;flex-wrap:wrap;";

      const search = document.createElement("input");
      search.type = "search";
      search.placeholder = "Nom client, numéro devis ou adresse";
      search.value = state.quoteSearch;
      search.style.cssText = "flex:1;min-width:200px;";
      search.addEventListener("input", () => {
        state.quoteSearch = search.value;
        render();
      });

      const draftToggle = document.createElement("label");
      draftToggle.style.cssText = "display:flex;align-items:center;gap:4px;font-size:12px;color:#607569;cursor:pointer;white-space:nowrap;";
      const draftCheck = document.createElement("input");
      draftCheck.type = "checkbox";
      draftCheck.checked = state.includeDraftQuotes;
      draftCheck.addEventListener("change", () => {
        state.includeDraftQuotes = draftCheck.checked;
        render();
      });
      draftToggle.appendChild(draftCheck);
      draftToggle.appendChild(Object.assign(document.createElement("span"), { textContent: "Inclure les brouillons" }));

      searchRow.appendChild(search);
      searchRow.appendChild(draftToggle);
      panel.appendChild(searchRow);

      const list = document.createElement("div");
      list.className = "dp-quote-list";
      const candidates = flattenQuoteCandidates(state.quoteSearch);
      if (!candidates.length) {
        list.appendChild(makeCard("Devis", "Aucun devis enregistré trouvé.", "warning"));
      } else {
        candidates.slice(0, 80).forEach((entry) => {
          const card = document.createElement("div");
          card.className = "dp-quote-card";
          const quote = entry.quote;
          const client = entry.client;
          // Clé composite unique : clientId + quoteNumber + version (le quoteId backend peut être dupliqué).
          const compositeKey = `${client.clientId || client.projectId || '?'}:${quote.quoteId || quote.reference}:v${quote.quoteVersion || quote.version || 1}`;
          card.dataset.compositeKey = compositeKey;
          card.dataset.clientId = client.clientId || '';
          card.dataset.projectId = client.projectId || '';

          // Affichage : client en titre principal, numéro devis en secondaire.
          const versionLabel = (quote.quoteVersion || quote.version || 1) > 1 ? ` — V${quote.quoteVersion || quote.version}` : '';
          const layoutBadge = quote.layoutId ? '✅ Calepinage' : '⚠ Sans calepinage';
          const panelInfo = quote.panelCount > 0 ? `${formatPanelCount(quote.panelCount)} pan.` : '–';
          const powerInfo = quote.powerKwc > 0 ? `${formatKwcFr2(quote.powerKwc)}` : '–';
          card.innerHTML = `
            <strong style="font-size:13px;color:#1e3f34;">${safeText(client.fullName, "Client inconnu")}</strong>
            <span style="font-size:11px;color:#607569;font-weight:600;">${safeText(quote.reference || quote.quoteNumber, "-")}${versionLabel}</span>
            <small style="color:#888;">${safeText(quote.address || client.address, "Adresse non renseignée")}</small>
            <small>${powerInfo} &nbsp;|&nbsp; ${panelInfo} &nbsp;|&nbsp; <span style="color:${quote.layoutId ? '#2e7d32' : '#c17600'}">${layoutBadge}</span></small>
          `;
          const selectBtn = document.createElement("button");
          selectBtn.type = "button";
          selectBtn.className = "primary-action";
          selectBtn.textContent = "Sélectionner";
          selectBtn.addEventListener("click", async () => {
            try {
              // Verrouiller la sélection sur les identifiants EXACTS de cette ligne.
              // Ne jamais lire window.currentQuote ou l'état actif de l'éditeur.
              state.selectedQuoteCandidate = entry;
              state.selectedClientRow = client;
              state.selectedQuote = quote;
              // quoteId composite = clientId:quoteNumber:version (stable même si quoteNumber est dupliqué)
              state.selectedQuoteId = `${client.clientId || client.projectId || ''}:${quote.quoteId || quote.reference || ''}:v${quote.quoteVersion || quote.version || 1}`;
              state.selectedClientId = client.clientId;
              state.selectedFolder = client.clientId ? await loadClientFolder(client.clientId).catch(() => null) : null;
              const resolution = await resolveProjectForQuoteV1(quote, client, state.selectedFolder);
              if (!resolution.projectFound) {
                throw new Error(buildProjectResolutionErrorV1(resolution));
              }
              const resolvedProjectId = resolution.resolvedProjectId;
              const resolvedProjectReference = state.selectedFolder?.projectReference || client.projectReference || "-";
              state.selectedProjectId = resolvedProjectId;
              const selectedClient = {
                ...client,
                projectId: resolvedProjectId,
                projectReference: resolvedProjectReference
              };
              const dossier = buildDossierSnapshotFromSelection(selectedClient, quote, state.selectedFolder);
              dossier.status = detectDossierStatus(dossier);
              dossier.lastSyncedFromQuoteAt = new Date().toISOString();
              saveAndRefreshDossiers(dossier);
              state.selectedDossierId = dossier.projectId;
              state.error = "";
              scheduleProactivePreparation(dossier, "quote-selection");
              await refreshDossierInputs(dossier);
              if (isQuoteValidatedForAutoDp(quote)) {
                setWizardStep(3);
                window.setTimeout(() => {
                  runAutonomousDpPipeline(dossier, { trigger: "quote-selected-validated", silentAssist: true }).catch(() => {});
                }, 0);
              } else {
                setWizardStep(2);
              }
            } catch (error) {
              setError(error instanceof Error ? error.message : "Impossible de sélectionner ce devis.");
              render();
            }
          });
          card.appendChild(selectBtn);
          list.appendChild(card);
        });
      }
      panel.appendChild(list);
      return;
    }

    if (!currentDossier) {
      panel.appendChild(makeCard("Dossier", "Sélectionnez d'abord un devis.", "warning"));
      return;
    }

    if (state.wizardStep === 2) {
      const stepHeading = document.createElement("h4");
      stepHeading.textContent = "Etude et calepinage";
      panel.appendChild(stepHeading);
      panel.appendChild(makeCard("Information", "Le devis a ete recupere avec succes.", "ok"));

      const checklist = evaluateDossierInputChecklist(currentDossier, "wizard-step2");
      const checklistByKey = new Map(checklist.items.map((item) => [String(item.key), item]));
      const resolverStep2Key = `${String(currentDossier?.projectId || "")}:step2:${checklist.missing.map((item) => String(item.key || "")).sort().join("|")}`;
      if (checklist.missing.length && !state.autoResolverRunning && state.autoResolverLastKey !== resolverStep2Key) {
        state.autoResolverRunning = true;
        state.autoResolverLastKey = resolverStep2Key;
        state.error = "Recherche automatique des informations manquantes...";
        window.setTimeout(async () => {
          try {
            await resolveMissingItemsAutomatically(currentDossier, checklist);
            const refreshed = await refreshDossierInputs(currentDossier);
            saveAndRefreshDossiers(refreshed);
            state.error = "Recherche automatique terminée.";
          } catch (error) {
            state.error = error instanceof Error ? error.message : "Recherche automatique impossible.";
          } finally {
            state.autoResolverRunning = false;
            render();
          }
        }, 0);
      }
      const photos = Array.isArray(currentDossier.photos) ? currentDossier.photos : [];
      const autoRows = [
        ["Client", Boolean(currentDossier.clientSnapshot?.fullName || currentDossier.clientSnapshot?.name) ? "✓" : "Recherche automatique"],
        ["Projet", Boolean(currentDossier.projectId || currentDossier.reference) ? "✓" : "Recherche automatique"],
        ["Etude", Boolean(currentDossier.installationSnapshot) ? "✓" : "Recherche auto..."],
        ["Devis", Boolean(currentDossier.quoteSnapshot?.reference) ? "✓" : "Recherche auto..."],
        ["Calepinage", getDpGuidedStatusLabel(checklistByKey.get("calepinage")?.status)],
        ["GPS", getDpGuidedStatusLabel(checklistByKey.get("gps")?.status)],
        ["Photos", photos.length > 0 ? "✓" : "A fournir"],
        ["Panneaux", getDpGuidedStatusLabel(checklistByKey.get("panelCount")?.status)],
        ["Onduleur", Boolean(currentDossier.installationSnapshot?.inverter || currentDossier.quoteSnapshot?.inverterModel || currentDossier.quoteSnapshot?.inverterLabel) ? "✓" : "Recherche auto..."],
        ["Fiche technique", getDpGuidedStatusLabel(checklistByKey.get("panelSheet")?.status)]
      ];

      const recoveredList = document.createElement("div");
      recoveredList.className = "dp-validation-list";
      autoRows.forEach(([label, statusLabel]) => {
        const row = document.createElement("div");
        row.className = "dp-validation-row";
        const title = document.createElement("strong");
        title.textContent = String(label);
        const status = document.createElement("span");
        status.textContent = String(statusLabel || "Recherche automatique");
        row.appendChild(title);
        row.appendChild(status);
        recoveredList.appendChild(row);
      });
      panel.appendChild(recoveredList);

      const actionBar = document.createElement("div");
      actionBar.className = "dp-action-row";

      const back = document.createElement("button");
      back.type = "button";
      back.className = "secondary-action";
      back.textContent = "Retour";
      back.addEventListener("click", () => setWizardStep(1));

      const autoCreate = document.createElement("button");
      autoCreate.type = "button";
      autoCreate.className = "primary-action";
      autoCreate.textContent = "Lancer l'assistant DP";
      autoCreate.disabled = state.autoPipelineRunning === true;
      autoCreate.addEventListener("click", async () => {
        await runAutonomousDpPipeline(currentDossier, { trigger: "wizard-step2" });
      });

      actionBar.appendChild(back);
      actionBar.appendChild(autoCreate);
      panel.appendChild(actionBar);

      if (!state.autoResolverRunning && checklist.ready && !state.autoPipelineRunning) {
        const readyKey = `${String(currentDossier?.projectId || "")}:step2-ready`;
        if (state.autoWizardAdvanceKey !== readyKey) {
          state.autoWizardAdvanceKey = readyKey;
          state.error = "Etape prete: passage automatique a la previsualisation.";
          window.setTimeout(() => setWizardStep(3), 0);
        }
      }

      if (state.autoPipelineRunning || state.autoPipelinePending || state.autoPipelineLastBlocking) {
        const autoCard = makeCard(
          "Assistant IA DP",
          state.autoPipelineRunning
            ? "Préparation automatique en cours..."
            : state.autoPipelineLastBlocking
              ? `Une intervention est nécessaire : ${state.autoPipelineLastBlocking}`
              : "Automatisation prête.",
          state.autoPipelineRunning ? "warning" : (state.autoPipelineLastBlocking ? "warning" : "ok")
        );
        panel.appendChild(autoCard);
      }
      return;
    }

    if (state.wizardStep === 3) {
      const stepHeading = document.createElement("h4");
      stepHeading.textContent = "Previsualisation";
      panel.appendChild(stepHeading);

      panel.appendChild(renderDossierSummaryCompact(currentDossier));
      const previewAudit = evaluateDossierInputChecklist(currentDossier, "preview");
      const audit = previewAudit.trace || {};
      panel.appendChild(makeCard(
        "Audit coherence statut",
        `layoutId=${safeText(audit.layoutId, "-")} | layoutVersion=${safeText(audit.layoutVersion, "-")} | studyStatus=${safeText(audit.studyStatus, "-")} | layoutStatus=${safeText(audit.layoutStatus, "-")} | dpStatus=${safeText(audit.dpStatus, "-")}`,
        "neutral"
      ));

      const missingInfos = buildDpMissingItems(currentDossier);
      const previewChecklist = evaluateDossierInputChecklist(currentDossier, "preview-auto-resolver");
      const autoResolverKey = `${String(currentDossier?.projectId || "")}:${previewChecklist.missing.map((item) => String(item.key || "")).sort().join("|")}`;
      if (previewChecklist.missing.length && !state.autoResolverRunning && state.autoResolverLastKey !== autoResolverKey) {
        state.autoResolverRunning = true;
        state.autoResolverLastKey = autoResolverKey;
        state.error = "Recherche automatique en cours...";
        window.setTimeout(async () => {
          try {
            await resolveMissingItemsAutomatically(currentDossier, previewChecklist);
            const refreshed = await refreshDossierInputs(currentDossier);
            saveAndRefreshDossiers(refreshed);
            state.error = "Recherche automatique terminée.";
          } catch (error) {
            state.error = error instanceof Error ? error.message : "Recherche automatique impossible.";
          } finally {
            state.autoResolverRunning = false;
            render();
          }
        }, 0);
      }

      const resolverResults = Array.isArray(currentDossier?.dpResolverLastResults) ? currentDossier.dpResolverLastResults : [];
      const unresolvedMissingInfos = missingInfos.filter((item) => requiresHumanCorrection(item, resolverResults));
      if (state.autoResolverRunning && !unresolvedMissingInfos.length) {
        panel.appendChild(makeCard(
          "Recherche automatique",
          "L'assistant IA vérifie d'abord les sources disponibles (devis, étude, calepinage, documents techniques, Digital Twin, BOM).",
          "warning"
        ));
      }

      if (unresolvedMissingInfos.length) {
        const missingBlock = document.createElement("section");
        missingBlock.className = "dp-missing-block";
        const missingTitle = document.createElement("h4");
        missingTitle.textContent = "Interventions humaines necessaires";
        const missingText = document.createElement("p");
        missingText.textContent = "Ces actions sont affichees uniquement quand la recherche automatique ne peut pas finaliser l'information de maniere fiable.";
        missingBlock.appendChild(missingTitle);
        missingBlock.appendChild(missingText);

        const missingList = document.createElement("div");
        missingList.className = "dp-missing-list";
        unresolvedMissingInfos.forEach((item) => {
          const row = document.createElement("div");
          row.className = "dp-missing-row";
          const icon = document.createElement("span");
          icon.className = "dp-alert-icon";
          icon.textContent = "!";
          const label = document.createElement("strong");
          label.textContent = String(item.label);
          const resolverRow = findResolverResultForItem(item, resolverResults);
          const resolverStatus = String(resolverRow?.response?.status || "");
          const resolverHint = document.createElement("small");
          resolverHint.textContent = resolverStatus
            ? (
              resolverStatus === "RESOLVED_AUTOMATICALLY" || resolverStatus === "RESOLVED_FROM_PROJECT" || resolverStatus === "RESOLVED_FROM_LOCAL_DOCUMENT" || resolverStatus === "RESOLVED_FROM_OFFICIAL_WEB_SOURCE"
                ? "Information recuperee automatiquement."
                : resolverStatus === "AMBIGUOUS"
                  ? "Plusieurs resultats possibles."
                  : resolverStatus === "NOT_FOUND" || resolverStatus === "HUMAN_INPUT_REQUIRED"
                    ? "Information introuvable automatiquement."
                    : "Recherche automatique en cours..."
            )
            // Sans résultat : distinguer "recherche en cours" de "terminée sans résultat".
            : (state.autoResolverRunning ? "Vérification automatique en cours..." : "Informations à saisir manuellement.");

          const sourcesBtn = document.createElement("button");
          sourcesBtn.type = "button";
          sourcesBtn.className = "secondary-action";
          sourcesBtn.textContent = "Voir les sources";
          sourcesBtn.addEventListener("click", () => {
            const attempts = Array.isArray(resolverRow?.response?.attempts) ? resolverRow.response.attempts : [];
            const lines = [
              `Element: ${item.label}`,
              `Statut resolver: ${resolverStatus || "N/A"}`,
              `Source retenue: ${String(resolverRow?.response?.source || "-")}`,
              `Confiance: ${String(resolverRow?.response?.confidence ?? "-")}`,
              "",
              "Tentatives:"
            ];
            attempts.forEach((attempt) => {
              lines.push(`${attempt.step}. ${attempt.source} -> ${attempt.outcome}${attempt.detail ? ` (${attempt.detail})` : ""}`);
            });
            window.alert(lines.join("\n"));
          });

          const action = document.createElement("button");
          action.type = "button";
          action.className = "secondary-action";
          action.textContent = "Corriger";
          const canCorrect = requiresHumanCorrection(item, resolverResults);
          action.disabled = !canCorrect;
          action.addEventListener("click", async () => {
            if (!canCorrect) return;
            await openDpMissingDataEditor(item, currentDossier);
          });
          row.appendChild(icon);
          row.appendChild(label);
          row.appendChild(resolverHint);
          row.appendChild(sourcesBtn);
          row.appendChild(action);
          missingList.appendChild(row);
        });
        missingBlock.appendChild(missingList);

        const unresolvedItems = unresolvedMissingInfos;

        const correctAll = document.createElement("button");
        correctAll.type = "button";
        correctAll.className = "primary-action";
        correctAll.textContent = "Corriger les informations";
        correctAll.disabled = unresolvedItems.length === 0;
        correctAll.addEventListener("click", async () => {
          if (unresolvedItems[0]) {
            await openDpMissingDataEditor(unresolvedItems[0], currentDossier);
          }
        });
        missingBlock.appendChild(correctAll);
        panel.appendChild(missingBlock);
      }

      const grid = document.createElement("div");
      grid.className = "dp-preview-grid";

      PREVIEW_PIECES.forEach((piece) => {
        const meta = getPreviewPieceMeta(piece);
        const statusData = getPreviewPieceStatus(currentDossier, piece);
        const pdfData = getPieceDocumentBase64(currentDossier, piece);
        const thumbData = getPieceThumbnailData(currentDossier, piece);
        const card = document.createElement("section");
        card.className = "dp-preview-card";
        card.setAttribute("role", "button");
        card.tabIndex = 0;

        const thumb = document.createElement("div");
        thumb.className = "dp-preview-thumb";
        if (thumbData) {
          const image = document.createElement("img");
          // thumbData peut être base64 brut (backend) ou dataUrl complet (photo locale).
          image.src = thumbData.startsWith("data:") ? thumbData : `data:image/png;base64,${thumbData}`;
          image.alt = `Miniature ${piece}`;
          thumb.appendChild(image);
        } else if (pdfData) {
          const frame = document.createElement("iframe");
          frame.className = "dp-preview-pdf";
          frame.src = `data:application/pdf;base64,${pdfData}`;
          frame.title = `Apercu ${piece}`;
          thumb.appendChild(frame);
        } else {
          const placeholder = document.createElement("div");
          placeholder.className = "dp-preview-placeholder";
          placeholder.innerHTML = `<span class="dp-preview-doc-icon">DOC</span><span>Apercu non encore genere</span>`;
          thumb.appendChild(placeholder);
        }

        const title = document.createElement("strong");
        title.className = "dp-preview-title";
        title.textContent = meta.title;
        const status = document.createElement("span");
        status.className = `dp-preview-badge dp-preview-badge--${statusData.token}`;
        status.textContent = statusData.label;
        const description = document.createElement("p");
        description.className = "dp-preview-description";
        description.textContent = meta.subtitle;

        card.appendChild(thumb);
        card.appendChild(title);
        card.appendChild(status);
        card.appendChild(description);

        // Bouton Annoter directement sur la carte (visible sans ouvrir le dialog)
        const annotatableInGrid = ["DP1", "DP2", "DP4", "DP6", "DP7", "DP8", "DP11"];
        if (annotatableInGrid.includes(piece)) {
          const annoterBtn = document.createElement("button");
          annoterBtn.type = "button";
          annoterBtn.className = "secondary-action";
          annoterBtn.style.cssText = "margin-top:8px;width:100%;color:#1565c0;border-color:#1565c0;font-weight:bold;font-size:13px;";
          annoterBtn.textContent = "✏️ Annoter";
          annoterBtn.addEventListener("click", async (e) => {
            e.stopPropagation(); // Ne pas ouvrir le dialog de pièce
            await openAnnotationOverlay(piece, currentDossier);
          });
          card.appendChild(annoterBtn);
        }

        card.addEventListener("click", () => openPieceDialog(piece));
        card.addEventListener("keydown", (event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openPieceDialog(piece);
          }
        });
        grid.appendChild(card);
      });
      panel.appendChild(grid);

      if (!state.autoResolverRunning && unresolvedMissingInfos.length === 0 && previewChecklist.ready) {
        const readyKey = `${String(currentDossier?.projectId || "")}:step3-ready`;
        if (state.autoWizardAdvanceKey !== readyKey) {
          state.autoWizardAdvanceKey = readyKey;
          state.error = "Apercu coherent: passage automatique a la finalisation.";
          window.setTimeout(() => {
            state.activePieceDialog = null;
            setWizardStep(4);
          }, 0);
        }
      }

      if (state.activePieceDialog) {
        const piece = state.activePieceDialog;
        const key = piece.toLowerCase();
        const meta = getPreviewPieceMeta(piece);
        const modal = document.createElement("div");
        modal.className = "dp-piece-modal";
        const windowEl = document.createElement("div");
        windowEl.className = "dp-piece-modal-window";
        const heading = document.createElement("h4");
        heading.textContent = meta.title;
        const preview = document.createElement("div");
        preview.className = "dp-preview-thumb dp-preview-thumb--large";
        const pdfData = getPieceDocumentBase64(currentDossier, piece);
        const thumbData = getPieceThumbnailData(currentDossier, piece);
        if (thumbData) {
          const image = document.createElement("img");
          image.src = thumbData.startsWith("data:") ? thumbData : `data:image/png;base64,${thumbData}`;
          image.alt = `Miniature ${piece}`;
          preview.appendChild(image);
        } else if (pdfData) {
          const frame = document.createElement("iframe");
          frame.className = "dp-preview-pdf";
          frame.src = `data:application/pdf;base64,${pdfData}`;
          frame.title = `Apercu ${piece}`;
          preview.appendChild(frame);
        } else {
          const placeholder = document.createElement("div");
          placeholder.className = "dp-preview-placeholder";
          placeholder.innerHTML = `<span class="dp-preview-doc-icon">DOC</span><span>Apercu non encore genere</span>`;
          preview.appendChild(placeholder);
        }

        const controls = document.createElement("div");
        controls.className = "dp-action-row";
        const openBtn = document.createElement("button");
        openBtn.type = "button";
        openBtn.className = "secondary-action";
        openBtn.textContent = "Ouvrir";
        openBtn.addEventListener("click", () => {
          const pdf = getPieceDocumentBase64(currentDossier, piece);
          if (!pdf) {
            setError("Pièce non disponible pour ouverture.");
            render();
            return;
          }
          window.open(`data:application/pdf;base64,${pdf}`, "_blank");
        });

        const regenBtn = document.createElement("button");
        regenBtn.type = "button";
        regenBtn.className = "secondary-action";
        regenBtn.textContent = "Régénérer";
        regenBtn.addEventListener("click", async () => {
          try {
            await generateSelectedDossier();
            state.activePieceDialog = piece;
            render();
          } catch (error) {
            setError(error instanceof Error ? error.message : "Régénération impossible.");
            render();
          }
        });

        const commentLabel = document.createElement("label");
        commentLabel.textContent = "Commentaire";
        const comment = document.createElement("textarea");
        comment.className = "dp-comment-input";
        comment.rows = 3;
        comment.value = String(currentDossier.validation?.visual?.[`${key}Comment`] || "");

        const setDecision = (decision) => {
          currentDossier.validation = currentDossier.validation || { status: "BROUILLON", items: [] };
          currentDossier.validation.visual = {
            ...(currentDossier.validation.visual || {}),
            [`${key}`]: ["CONFORME", "CONFORME_AUTO"].includes(decision),
            [`${key}Decision`]: decision,
            [`${key}Comment`]: String(comment.value || "").trim() || (decision === "CONFORME_AUTO" ? "Validation automatique: aperçu généré sans alerte technique bloquante." : ""),
            updatedAt: new Date().toISOString(),
            updatedBy: "dp-mairie-ui"
          };
          currentDossier.validation.items = Array.isArray(currentDossier.validation.items)
            ? currentDossier.validation.items
            : [];
          if (["CONFORME", "CONFORME_AUTO"].includes(decision) && !currentDossier.validation.items.includes(piece)) {
            currentDossier.validation.items.push(piece);
          }
          saveAndRefreshDossiers(currentDossier);
          closePieceDialog();
        };

        const autoBtn = document.createElement("button");
        autoBtn.type = "button";
        autoBtn.className = "primary-action";
        autoBtn.textContent = "Mode automatique";
        autoBtn.addEventListener("click", () => setDecision("CONFORME_AUTO"));

        const rejectBtn = document.createElement("button");
        rejectBtn.type = "button";
        rejectBtn.className = "secondary-action";
        rejectBtn.textContent = "Signaler non conformite";
        rejectBtn.addEventListener("click", () => setDecision("NON_CONFORME"));

        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "secondary-action";
        closeBtn.textContent = "Fermer";
        closeBtn.addEventListener("click", () => closePieceDialog());

        controls.appendChild(openBtn);
        controls.appendChild(regenBtn);
        controls.appendChild(autoBtn);
        controls.appendChild(rejectBtn);

        // Bouton Annoter dans le dialog de pièce
        const annotatablePiecesDialog = ["DP1", "DP2", "DP4", "DP6", "DP7", "DP8", "DP11"];
        if (annotatablePiecesDialog.includes(piece)) {
          const annoterBtnDialog = document.createElement("button");
          annoterBtnDialog.type = "button";
          annoterBtnDialog.className = "primary-action";
          annoterBtnDialog.style.cssText = "background:#1565c0;font-weight:bold;";
          annoterBtnDialog.textContent = "✏️ Annoter";
          annoterBtnDialog.addEventListener("click", async () => {
            await openAnnotationOverlay(piece, currentDossier);
          });
          controls.appendChild(annoterBtnDialog);
        }

        controls.appendChild(closeBtn);

        windowEl.appendChild(heading);
        windowEl.appendChild(preview);
        windowEl.appendChild(commentLabel);
        windowEl.appendChild(comment);
        windowEl.appendChild(controls);
        modal.appendChild(windowEl);
        panel.appendChild(modal);
      }

      // Section Street View / Captures / Photomontage
      if (dpSvModuleLoading) {
        panel.appendChild(makeCard(
          "Street View / Photomontage",
          "Chargement du module photomontage en cours...",
          "warning"
        ));
      } else if (dpSvModuleLoadError) {
        panel.appendChild(makeCard(
          "Street View / Photomontage",
          `Module indisponible: ${dpSvModuleLoadError}`,
          "warning"
        ));
      } else if (dpSvModule?.createDpStreetViewSection) {
        const svContainer = document.createElement("div");
        svContainer.className = "dp-sv-outer";
        // Construire le layout depuis les sources fiables : V41 live → savedQuotes folder → dérivation physique.
        const dpExtraCtx = {
          savedQuotes: state.selectedFolder?.projectState?.quotation?.savedQuotes || [],
          layoutCapturePanelCount: 0
        };
        const panelLayout = dpSvModule?.buildPanelLayoutFromDossier
          ? { ...dpSvModule.buildPanelLayoutFromDossier(currentDossier, dpExtraCtx), quoteId: currentDossier?.quoteId, layoutId: currentDossier?.layoutId }
          : { panelCount: null, error: "Module DP SV non chargé." };
        dpSvModule.createDpStreetViewSection(svContainer, currentDossier?.dpGeoContext || {}, panelLayout, {
          onNearCapture: (photoObj) => {
            // Sauvegarde silencieuse sans render() pour ne pas réinitialiser le panorama Street View.
            const dossier = getSelectedDossier() || currentDossier;
            dossier.photos = Array.isArray(dossier.photos) ? dossier.photos : [];
            const idx = dossier.photos.findIndex(p => String(p?.category || "").includes("Proche1"));
            if (idx >= 0) dossier.photos[idx] = photoObj;
            else dossier.photos.push(photoObj);
            if (dossier.installationSnapshot) dossier.installationSnapshot.photos = dossier.photos;
            // Clé SV dédiée — ne sera jamais écrasée par refreshDossierInputs.
            if (dossier.projectId && window.localStorage) {
              writeSvCapturesV1(dossier.projectId, { ...readSvCapturesV1(dossier.projectId), near: photoObj });
            }
            saveAndRefreshDossiers(dossier);
            setError("Vue proche capturée → DP7 / base DP6.");
            // Pas de render() ici : évite la réinitialisation du panorama.
          },
          onFarCapture: (photoObj) => {
            const dossier = getSelectedDossier() || currentDossier;
            dossier.photos = Array.isArray(dossier.photos) ? dossier.photos : [];
            const idx = dossier.photos.findIndex(p => String(p?.category || "").includes("Lointaine"));
            if (idx >= 0) dossier.photos[idx] = photoObj;
            else dossier.photos.push(photoObj);
            if (dossier.installationSnapshot) dossier.installationSnapshot.photos = dossier.photos;
            // Clé SV dédiée.
            if (dossier.projectId && window.localStorage) {
              writeSvCapturesV1(dossier.projectId, { ...readSvCapturesV1(dossier.projectId), far: photoObj });
            }
            saveAndRefreshDossiers(dossier);
            setError("Vue lointaine capturée → DP8.");
            // Pas de render() ici : évite la réinitialisation du panorama.
          },
          onDP6Save: (dp6Data) => {
            const dossier = getSelectedDossier() || currentDossier;
            // Structure multi-montages : dossier.dp6Montages = tableau de photomontages indépendants
            if (!Array.isArray(dossier.dp6Montages)) dossier.dp6Montages = [];
            const existingIdx = dossier.dp6Montages.findIndex(m =>
              m.montageIndex === dp6Data.montageIndex && m.roofId === dp6Data.roofId
            );
            const montageEntry = {
              ...dp6Data,
              montageId: existingIdx >= 0 ? dossier.dp6Montages[existingIdx].montageId : `dp6-${Date.now()}`,
              savedAt: new Date().toISOString()
            };
            if (existingIdx >= 0) dossier.dp6Montages[existingIdx] = montageEntry;
            else dossier.dp6Montages.push(montageEntry);
            // Compat legacy : garder dp6PhotoMontage sur le premier montage
            dossier.dp6PhotoMontage = dossier.dp6Montages[0] || dp6Data;
            // Photos array
            dossier.photos = Array.isArray(dossier.photos) ? dossier.photos : [];
            const photoEntry = { ...dp6Data, category: "photoInsertion", distanceType: "insertion" };
            const idx = dossier.photos.findIndex(p => String(p?.category || "").includes("Insertion") && p?.roofId === dp6Data.roofId);
            if (idx >= 0) dossier.photos[idx] = photoEntry;
            else dossier.photos.push(photoEntry);
            if (dossier.installationSnapshot) dossier.installationSnapshot.photos = dossier.photos;
            if (dossier.projectId && window.localStorage) {
              const dp6Key = dp6Data.montageIndex ? `dp6_${dp6Data.montageIndex}` : "dp6";
              writeSvCapturesV1(dossier.projectId, {
                ...readSvCapturesV1(dossier.projectId),
                [dp6Key]: photoEntry,
                dp6: dossier.dp6Montages[0] || photoEntry
              });
            }
            saveAndRefreshDossiers(dossier);
            setError(`✅ Photomontage DP6 enregistré (${dossier.dp6Montages.length} vue(s)) — carte conservée.`);
            // Pas de render() ici : évite la destruction de la carte photomontage en cours.
          }
        }, currentDossier);
        panel.appendChild(svContainer);
      }

      const actionBar = document.createElement("div");
      actionBar.className = "dp-step3-actions";
      actionBar.style.cssText = "display:flex;gap:10px;flex-wrap:wrap;margin-top:16px;";

      const back = document.createElement("button");
      back.type = "button";
      back.className = "secondary-action";
      back.textContent = "Retour";
      back.addEventListener("click", () => setWizardStep(2));

      // Bouton principal : générer automatiquement (toujours actif, le pipeline gère les cas partiels).
      const generateAutoBtn = document.createElement("button");
      generateAutoBtn.type = "button";
      generateAutoBtn.className = "primary-action";
      generateAutoBtn.style.cssText = "font-size:14px;padding:10px 20px;background:#1b5e20;";
      generateAutoBtn.textContent = "⚡ Générer automatiquement";
      generateAutoBtn.title = "Lance le pipeline complet : corrections automatiques → CERFA → PDF → ZIP";
      generateAutoBtn.addEventListener("click", async () => {
        generateAutoBtn.disabled = true;
        generateAutoBtn.textContent = "⏳ Génération en cours…";
        try {
          await runAutonomousDpPipeline(currentDossier, { trigger: "manual-step3", silentAssist: false });
        } finally {
          generateAutoBtn.disabled = false;
          generateAutoBtn.textContent = "⚡ Générer automatiquement";
        }
      });

      const next = document.createElement("button");
      next.type = "button";
      next.className = "secondary-action";
      next.textContent = "Finalisation →";
      next.addEventListener("click", () => {
        state.activePieceDialog = null;
        setWizardStep(4);
      });

      actionBar.appendChild(back);
      actionBar.appendChild(generateAutoBtn);
      actionBar.appendChild(next);
      panel.appendChild(actionBar);
      return;
    }

    const stepHeading = document.createElement("h4");
    stepHeading.textContent = "Finalisation";
    panel.appendChild(stepHeading);
    panel.appendChild(renderDossierSummaryCompact(currentDossier));

    const readiness = evaluateDossierInputChecklist(currentDossier, "finalisation");
    const statuses = PREVIEW_PIECES.map((piece) => ({ piece, status: getPreviewPieceStatus(currentDossier, piece) }));
    const hasNonConforme = statuses.some((item) => item.status.token === "non-conforme");
    const hasBlocked = statuses.some((item) => item.status.token === "bloquee");
    const generatedReady = statuses.every((item) => ["generee", "a-verifier", "conforme"].includes(item.status.token));
    const devisSync = Boolean(currentDossier.lastSyncedFromQuoteAt);
    const calepinageState = readiness.items.find((item) => item.key === "calepinage")?.status || DP_ITEM_STATUS.NOT_AVAILABLE;

    const reasons = [];
    if (readiness.missing.length > 0) reasons.push("Des donnees obligatoires sont manquantes ou obsoletes.");
    if (!generatedReady) reasons.push("Une piece obligatoire n'est pas encore generee.");
    if (hasNonConforme) reasons.push("Une piece est marquee non conforme.");
    if (!devisSync) reasons.push("Le devis n'est pas synchronise.");
    if (calepinageState === DP_ITEM_STATUS.NOT_AVAILABLE) reasons.push("Creer un calepinage valide.");
    if (calepinageState === DP_ITEM_STATUS.OUTDATED) reasons.push("Le calepinage doit etre mis a jour.");
    if (calepinageState === DP_ITEM_STATUS.BLOCKED) reasons.push("Le calepinage est bloque.");
    if (hasBlocked) reasons.push("Certaines pieces sont bloquees.");

    // canTriggerGenerate : entrées prêtes → active le bouton "Générer la DP".
    // Un element a regenerer (pieces non generees, calepinage a mettre a jour) n'est pas un blocage:
    // c'est justement ce que la generation doit produire.
    const inputBlockers = reasons.filter((reason) =>
      !reason.includes("pas encore generee")
      && !reason.includes("non conforme")
      && !reason.includes("mis a jour")
    );
    const canTriggerGenerate = inputBlockers.length === 0;
    // canGenerate : tout est prêt y compris les pièces → active "Finaliser".
    const canGenerate = reasons.length === 0;
    const finalPdfGenerated = Boolean(currentDossier.generated?.pdfMairieCompletBase64 || currentDossier.generated?.cerfaPdfBase64);
    const visualValid = isVisualValidationComplete(currentDossier);
    const canFinalize = canGenerate && finalPdfGenerated && visualValid;

    if (canTriggerGenerate && !finalPdfGenerated && !state.autoPipelineRunning) {
      const generationKey = `${String(currentDossier?.projectId || "")}:final:auto-generate`;
      if (state.autoFinalizationAttemptKey !== generationKey) {
        state.autoFinalizationAttemptKey = generationKey;
        state.error = "Finalisation: generation automatique de la DP en cours...";
        window.setTimeout(async () => {
          try {
            await generateSelectedDossier();
            state.error = "Finalisation: dossier genere automatiquement.";
          } catch (error) {
            state.error = error instanceof Error
              ? error.message
              : "Generation automatique impossible en finalisation.";
            state.autoFinalizationAttemptKey = "";
            render();
          }
        }, 0);
      }
    }

    const piecesBox = document.createElement("section");
    piecesBox.className = "dp-final-status-list";
    const piecesTitle = document.createElement("h4");
    piecesTitle.textContent = "Statut des pieces";
    piecesBox.appendChild(piecesTitle);
    statuses.forEach((item) => {
      const row = document.createElement("div");
      row.className = "dp-final-status-row";
      const label = document.createElement("strong");
      label.textContent = getPreviewPieceMeta(item.piece).title;
      const badge = document.createElement("span");
      badge.className = `dp-preview-badge dp-preview-badge--${item.status.token}`;
      badge.textContent = item.status.label;
      row.appendChild(label);
      row.appendChild(badge);
      piecesBox.appendChild(row);
    });
    panel.appendChild(piecesBox);

    const validation = document.createElement("section");
    validation.className = "dp-missing-block";
    const vt = document.createElement("h4");
    vt.textContent = "Validation globale";
    const vp = document.createElement("p");
    vp.textContent = canFinalize
      ? "Le dossier est pret a etre archive."
      : "Certaines conditions de finalisation ne sont pas remplies.";
    validation.appendChild(vt);
    validation.appendChild(vp);
    if (reasons.length) {
      const list = document.createElement("div");
      list.className = "dp-missing-list";
      reasons.forEach((reason) => {
        const row = document.createElement("div");
        row.className = "dp-missing-row";
        const icon = document.createElement("span");
        icon.className = "dp-alert-icon";
        icon.textContent = "!";
        const text = document.createElement("strong");
        text.textContent = reason;
        row.appendChild(icon);
        row.appendChild(text);
        list.appendChild(row);
      });
      validation.appendChild(list);
    }
    panel.appendChild(validation);

    const actionBar = document.createElement("div");
    actionBar.className = "dp-action-row";

    const generateDp = document.createElement("button");
    generateDp.type = "button";
    generateDp.className = "primary-action";
    const hasRegenerablePieces = Object.values(currentDossier?.generated?.dpPiecesStatus || {})
      .some((piece) => isRegenerablePieceStatus(piece?.status));
    generateDp.textContent = hasRegenerablePieces ? "⚡ Regenerer les pieces" : "⚡ Generer la DP";
    // Actif dès que les entrées sont prêtes (pas besoin que les pièces soient déjà générées).
    generateDp.disabled = !canTriggerGenerate;
    generateDp.title = canTriggerGenerate
      ? (hasRegenerablePieces ? "Relancer la generation des pieces a regenerer" : "Lancer la génération du dossier DP")
      : inputBlockers.join("; ");
    generateDp.addEventListener("click", async () => {
      await generateSelectedDossier();
    });

    const finalize = document.createElement("button");
    finalize.type = "button";
    finalize.className = "primary-action";
    finalize.textContent = "Finaliser et archiver";
    finalize.disabled = !canFinalize;
    finalize.addEventListener("click", () => {
      if (!canFinalize) {
        setError("Les conditions de finalisation ne sont pas encore remplies.");
        render();
        return;
      }
      const latest = getSelectedDossier() || currentDossier;
      latest.status = "FINALISEE";
      latest.finalizedAt = new Date().toISOString();
      latest.currentVersion = Number(latest.currentVersion || 1) + 1;
      archiveDossier(latest);
      state.wizardOpen = false;
      state.wizardStep = 1;
      render();
    });

    actionBar.appendChild(generateDp);
    actionBar.appendChild(finalize);
    panel.appendChild(actionBar);
  }

  function renderDossierDetail(section) {
    const dossier = getSelectedDossier();
    const current = dossier || (state.selectedClientRow && state.selectedQuote ? buildDossierSnapshotFromSelection(state.selectedClientRow, state.selectedQuote, state.selectedFolder) : null);
    if (!current) {
      section.appendChild(makeCard("Dossier DP", "Sélectionnez un client puis un devis pour créer un dossier.", "warning"));
      return;
    }

    const title = document.createElement("h3");
    title.className = "dp-detail-title";
    title.textContent = "Dossier DP";
    section.appendChild(title);

    const generated = current.generated || state.generated || null;

    async function persistGeoValidationPatch(nextValidation) {
      const patchPayload = {
        gpsValidated: nextValidation?.gpsValidated === true,
        gpsValidatedAt: nextValidation?.gpsValidatedAt || null,
        gpsValidatedBy: nextValidation?.gpsValidatedBy || null,
        cadastralValidated: nextValidation?.cadastralValidated === true,
        cadastralValidatedAt: nextValidation?.cadastralValidatedAt || null,
        cadastralValidatedBy: nextValidation?.cadastralValidatedBy || null
      };
      await apiJson(`/api/internal/projects/${encodeURIComponent(current.projectId)}/state`, {
        method: "PATCH",
        body: {
          sourceModule: "dpMairieV1",
          eventType: "dp.mairie.geo.validation.updated",
          actor: "dp-mairie-ui",
          changes: {
            dpMairieV1: {
              geoValidation: patchPayload
            }
          },
          payload: {
            module: "dp-mairie-ui"
          }
        }
      });
    }

    function ensureGeoContext() {
      if (!current.dpGeoContext || typeof current.dpGeoContext !== "object") {
        current.dpGeoContext = extractProjectGeoContext(state.selectedFolder?.projectState || {}, state.selectedClientRow || {}, current.quoteSnapshot || {});
      }
      if (!current.dpGeoContext.validation || typeof current.dpGeoContext.validation !== "object") {
        current.dpGeoContext.validation = {
          gpsValidated: false,
          gpsValidatedAt: null,
          gpsValidatedBy: null,
          cadastralValidated: false,
          cadastralValidatedAt: null,
          cadastralValidatedBy: null
        };
      }
      return current.dpGeoContext;
    }

    function renderChecklistPanel(container) {
      const checklistState = evaluateDossierInputChecklist(current, "checklist-panel");
      const checklist = checklistState.items;
      const panel = document.createElement("section");
      panel.className = "dp-input-checklist";
      const title = document.createElement("h4");
      title.textContent = "Checklist intrants dossier réel";
      panel.appendChild(title);

      const list = document.createElement("div");
      list.className = "dp-input-checklist-grid";
      checklist.forEach((item) => {
        const row = document.createElement("div");
        const cssToken = String(item.status || "NOT_AVAILABLE").toLowerCase();
        row.className = `dp-input-checklist-row ${item.ok ? "is-ok" : "is-missing"} status-${cssToken}`;
        const name = document.createElement("strong");
        name.textContent = item.label;
        const status = document.createElement("span");
        status.textContent = getChecklistStatusLabel(item.status);
        row.appendChild(name);
        row.appendChild(status);
        list.appendChild(row);
      });
      panel.appendChild(list);

      const actions = document.createElement("div");
      actions.className = "dp-action-row";
      const blockingItems = buildMissingItemsFromChecklist(current, checklistState) || [];
      const actionSpecs = [
        ["Preparer automatiquement le dossier", async () => {
          await runAutonomousDpPipeline(current, { trigger: "detail-checklist" });
        }],
        ["Actualiser automatiquement", async () => {
          await refreshDossierInputs(current);
          state.error = "Dossier actualise.";
          render();
        }],
        ...(blockingItems.length ? [["Corriger l'element bloquant", async () => {
          await openDpMissingDataEditor(blockingItems[0], current);
        }]] : []),
        ...(blockingItems.some((item) => item.editorType === "layout_selector") ? [["Ouvrir le calepinage", () => {
          openLayoutForDpValidation(current);
        }]] : []),
      ];
      actionSpecs.forEach(([label, handler]) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "secondary-action";
        button.textContent = label;
        button.addEventListener("click", async () => {
          try {
            await handler();
          } catch (error) {
            state.error = error instanceof Error ? error.message : `Action impossible: ${label}`;
            render();
          }
        });
        actions.appendChild(button);
      });
      panel.appendChild(actions);

      const matrix = document.createElement("pre");
      matrix.className = "dp-readiness-matrix";
      matrix.textContent = [
        "MATRICE DE PRÉPARATION DOSSIER",
        ...checklist.map((item) => `${item.label}: ${toOuiNon(item.ok)}`),
        `DOSSIER COMPLET: ${toOuiNon(checklistState.ready)}`
      ].join("\n");
      panel.appendChild(matrix);

      container.appendChild(panel);
      return checklistState;
    }

    renderChecklistPanel(section);
    const summary = document.createElement("div");
    summary.className = "dp-summary-grid";
    const appProject = readAppCurrentProject();
    [
      ["Client", current.clientSnapshot?.fullName || current.clientSnapshot?.name || current.fullName || selectedLabel(appProject.clientFullName, "-")],
      ["clientId", current.clientId || "-"],
      ["projectId", current.projectId || "-"],
      ["Devis", current.quoteSnapshot?.reference || "-"],
      ["quoteId", current.quoteId || current.quoteSnapshot?.quoteId || current.quoteSnapshot?.id || "-"],
      ["Version devis", `V${current.quoteVersion || current.quoteSnapshot?.quoteVersion || current.quoteSnapshot?.version || 1}`],
      ["layoutId", current.layoutId || current.quoteSnapshot?.layoutId || "-"],
      ["Version calepinage", `V${current.layoutVersion || current.quoteSnapshot?.layoutVersion || 1}`],
      ["Statut", getStatusLabel(current.status || detectDossierStatus(current))],
      ["Puissance", formatKwcFr2(current.quoteSnapshot?.powerKwc || appProject.quotePower)],
      ["Panneaux", formatPanelCount(current.quoteSnapshot?.panelCount || appProject.quotePanelCount)]
    ].forEach(([label, value]) => {
      const item = document.createElement("div");
      item.className = "dp-summary-item";
      const strong = document.createElement("strong");
      strong.textContent = label;
      const span = document.createElement("span");
      span.textContent = safeText(value, "-");
      item.appendChild(strong);
      item.appendChild(span);
      summary.appendChild(item);
    });
    section.appendChild(summary);

    const preparationState = current.predictivePreparation || null;
    if (preparationState && typeof preparationState === "object") {
      const prepBox = document.createElement("section");
      prepBox.className = "dp-card dp-card--neutral";
      const prepTitle = document.createElement("h4");
      prepTitle.textContent = "Preparation DP";
      prepBox.appendChild(prepTitle);

      const prepInfo = document.createElement("p");
      if (preparationState.dossierReady === true) {
        prepInfo.textContent = "Dossier DP pret";
      } else if (String(preparationState.status || "").toUpperCase() === "RUNNING") {
        prepInfo.textContent = "Preparation en cours...";
      } else {
        prepInfo.textContent = safeText(preparationState.message, "Preparation en cours...");
      }
      prepBox.appendChild(prepInfo);

      const prepList = document.createElement("div");
      prepList.className = "dp-validation-list";
      const prepItems = Array.isArray(preparationState.items) ? preparationState.items : [];
      prepItems.forEach((row) => {
        const entry = document.createElement("div");
        entry.className = "dp-validation-item";
        const key = String(row?.status || "").toUpperCase();
        const icon = (key === "DONE") ? "✓" : (key === "RUNNING" ? "..." : "○");
        entry.textContent = `${icon} ${safeText(row?.label, "Element")}`;
        prepList.appendChild(entry);
      });
      prepBox.appendChild(prepList);
      section.appendChild(prepBox);
    }

    const tabBar = document.createElement("div");
    tabBar.className = "dp-tab-bar";
    DP_TABS.forEach((tab) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `dp-tab ${state.activeTab === tab.key ? "is-active" : ""}`;
      button.textContent = tab.label;
      button.addEventListener("click", () => {
        state.activeTab = tab.key;
        render();
      });
      tabBar.appendChild(button);
    });
    section.appendChild(tabBar);

    const tabContent = document.createElement("div");
    tabContent.className = "dp-tab-content";
    if (state.activeTab === "information") {
      tabContent.appendChild(makeCard("Déclarant", `${current.clientSnapshot?.fullName || "Non renseigné"} | ${current.clientSnapshot?.email || "-"} | ${current.clientSnapshot?.phone || "-"}`));
      tabContent.appendChild(makeCard("Terrain", `${current.clientSnapshot?.address || "Adresse chantier non renseignée"}`));
      tabContent.appendChild(makeCard("Projet", `${current.quoteSnapshot?.powerKwc || 0} kWc | ${current.quoteSnapshot?.panelCount || 0} panneaux | ${current.quoteSnapshot?.battery ? "avec batterie" : "sans batterie"}`));
    } else if (state.activeTab === "quote") {
      const quote = current.quoteSnapshot || {};
      const box = document.createElement("div");
      box.className = "dp-quote-detail";
      box.appendChild(makeCard("Numéro", safeText(quote.reference, "-")));
      box.appendChild(makeCard("Version", `V${safeText(quote.version, 1)}`));
      box.appendChild(makeCard("Date", formatDateFr(quote.date)));
      box.appendChild(makeCard("Statut", safeText(quote.status, "draft")));
      box.appendChild(makeCard("Montant HT", formatMoneyFr2(quote.totalHt)));
      box.appendChild(makeCard("TVA", formatMoneyFr2(quote.vat)));
      box.appendChild(makeCard("TTC", formatMoneyFr2(quote.totalTtc)));
      box.appendChild(makeCard("Puissance", `${safeNumber(quote.powerKwc)} kWc`));
      box.appendChild(makeCard("Panneaux", `${safeNumber(quote.panelCount)} panneaux`));
      tabContent.appendChild(box);
      const actions = document.createElement("div");
      actions.className = "dp-action-row";
      const open = document.createElement("button");
      open.type = "button";
      open.className = "secondary-action";
      open.textContent = "Ouvrir le devis";
      open.addEventListener("click", () => openStudyQuote());
      const callQuote = document.createElement("button");
      callQuote.type = "button";
      callQuote.className = "secondary-action";
      callQuote.textContent = "Appeler un devis";
      callQuote.addEventListener("click", async () => {
        if (!current.clientId || !current.projectId) {
          state.error = "Client/projet non liés. Impossible d'appeler un devis.";
          render();
          return;
        }
        const folder = await loadClientFolder(current.clientId).catch(() => null);
        const compatibleQuotes = extractProjectQuotesFromFolder(folder, []);
        if (!compatibleQuotes.length) {
          state.error = "Aucun devis compatible disponible pour ce client/projet.";
          render();
          return;
        }
        state.selectedClientRow = state.selectedClientRow || { clientId: current.clientId, projectId: current.projectId, projectReference: current.reference };
        state.selectedFolder = folder;
        state.selectedProjectId = current.projectId;
        state.selectedProjectQuotes = compatibleQuotes;
        state.wizardOpen = true;
        state.wizardStep = 3;
        render();
      });
      const change = document.createElement("button");
      change.type = "button";
      change.className = "secondary-action";
      change.textContent = "Changer de devis";
      change.addEventListener("click", async () => {
        const folder = await loadClientFolder(current.clientId).catch(() => null);
        const compatibleQuotes = extractProjectQuotesFromFolder(folder, []);
        const candidate = compatibleQuotes.find((entry) => String(entry.quoteId || entry.id) !== String(current.quoteId || current.quoteSnapshot?.quoteId || current.quoteSnapshot?.id));
        if (!candidate) {
          state.error = "Aucune autre version de devis compatible à appliquer.";
          render();
          return;
        }
        const diffs = [
          ["Puissance", `${safeNumber(current.quoteSnapshot?.powerKwc)} -> ${safeNumber(candidate.powerKwc)}`],
          ["Panneaux", `${safeNumber(current.quoteSnapshot?.panelCount)} -> ${safeNumber(candidate.panelCount)}`],
          ["Modèle", `${safeText(current.quoteSnapshot?.panelLabel, "-")} -> ${safeText(candidate.panelLabel, "-")}`],
          ["Batterie", `${current.quoteSnapshot?.battery ? "Oui" : "Non"} -> ${candidate.battery ? "Oui" : "Non"}`],
          ["Montant TTC", `${formatMoneyFr2(current.quoteSnapshot?.totalTtc)} -> ${formatMoneyFr2(candidate.totalTtc)}`],
          ["Calepinage", `${safeText(current.layoutId || current.quoteSnapshot?.layoutId, "-")} -> ${safeText(candidate.layoutId, "-")}`]
        ];
        const confirmText = `Le dossier DP sera synchronisé avec le devis sélectionné. Une nouvelle version de la DP sera créée. Continuer ?\n\n${diffs.map(([label, value]) => `${label}: ${value}`).join("\n")}`;
        if (!window.confirm(confirmText)) {
          return;
        }
        current.quoteId = candidate.quoteId || candidate.id;
        current.quoteVersion = candidate.quoteVersion || candidate.version || 1;
        current.quoteSnapshot = candidate;
        current.layoutId = candidate.layoutId || current.layoutId;
        current.layoutVersion = candidate.layoutVersion || current.layoutVersion;
        current.currentVersion = Number(current.currentVersion || 1) + 1;
        current.lastSyncedFromQuoteAt = new Date().toISOString();
        saveStoredProject(current);
        state.selectedDossierId = current.projectId;
        state.dossiers = loadStoredProjects();
        render();
      });
      const refresh = document.createElement("button");
      refresh.type = "button";
      refresh.className = "primary-action";
      refresh.textContent = "Actualiser depuis le devis";
      refresh.addEventListener("click", async () => {
        const folder = await loadClientFolder(current.clientId).catch(() => null);
        const compatibleQuotes = extractProjectQuotesFromFolder(folder, []);
        const selectedQuote = compatibleQuotes.find((entry) => String(entry.quoteId || entry.id) === String(current.quoteId || current.quoteSnapshot?.quoteId || current.quoteSnapshot?.id) && Number(entry.quoteVersion || entry.version || 1) === Number(current.quoteVersion || current.quoteSnapshot?.quoteVersion || current.quoteSnapshot?.version || 1));
        if (!selectedQuote) {
          state.error = "Le devis a été modifié depuis la dernière synchronisation de la DP.";
          render();
          return;
        }
        current.quoteSnapshot = selectedQuote;
        current.layoutId = selectedQuote.layoutId || current.layoutId;
        current.layoutVersion = selectedQuote.layoutVersion || current.layoutVersion;
        current.lastSyncedFromQuoteAt = new Date().toISOString();
        saveStoredProject(current);
        state.dossiers = loadStoredProjects();
        await generateSelectedDossier();
      });
      actions.appendChild(open);
      actions.appendChild(callQuote);
      actions.appendChild(change);
      actions.appendChild(refresh);
      tabContent.appendChild(actions);
      const syncLabel = current.lastSyncedFromQuoteAt
        ? `Dernière synchronisation: ${formatDateFr(current.lastSyncedFromQuoteAt)}`
        : "Aucune synchronisation enregistrée.";
      tabContent.appendChild(makeCard("Synchronisation", syncLabel, current.lastSyncedFromQuoteAt ? "ok" : "warning"));
    } else if (state.activeTab === "location") {
      const geo = ensureGeoContext();
      const validation = geo.validation || {};
      tabContent.appendChild(makeCard("Point GPS chantier", `${safeText(geo.gpsLatitude, "-")} / ${safeText(geo.gpsLongitude, "-")} (${safeText(geo.gpsSource, "-")})`, geo.gpsLatitude != null && geo.gpsLongitude != null ? "ok" : "warning"));
      tabContent.appendChild(makeCard("Adresse chantier", `${safeText(geo.siteAddress, "-")} ${safeText(geo.sitePostalCode, "")} ${safeText(geo.siteCity, "")}`.trim() || "-"));
      tabContent.appendChild(makeCard("Toiture détectée", `${Array.isArray(geo.roofGeometries) ? geo.roofGeometries.length : 0} toiture(s) source`, Array.isArray(geo.roofGeometries) && geo.roofGeometries.length ? "ok" : "warning"));
      tabContent.appendChild(makeCard("Parcelle détectée", `${safeText(geo.parcelSection, "-")} ${safeText(geo.parcelNumber, "-")} (${safeText(geo.parcelArea, "-")} m2)`));

      const statusLabel = validation.gpsValidated
        ? `Validée le ${formatDateFr(validation.gpsValidatedAt)}`
        : "Non validée";
      tabContent.appendChild(makeCard("Validation localisation", statusLabel, validation.gpsValidated ? "ok" : "warning"));

      const actions = document.createElement("div");
      actions.className = "dp-action-row";
      const validateButton = document.createElement("button");
      validateButton.type = "button";
      validateButton.className = "primary-action";
      validateButton.textContent = "Valider la localisation du chantier";
      validateButton.disabled = !(geo.gpsLatitude != null && geo.gpsLongitude != null);
      validateButton.addEventListener("click", async () => {
        try {
          const nextValidation = {
            ...validation,
            gpsValidated: true,
            gpsValidatedAt: new Date().toISOString(),
            gpsValidatedBy: "dp-mairie-ui"
          };
          geo.validation = nextValidation;
          current.dpGeoContext = geo;
          await persistGeoValidationPatch(nextValidation);
          saveStoredProject(current);
          state.error = "Localisation GPS validée.";
          render();
        } catch (error) {
          state.error = error instanceof Error ? error.message : "Impossible de valider la localisation.";
          render();
        }
      });
      actions.appendChild(validateButton);
      tabContent.appendChild(actions);
    } else if (state.activeTab === "cadastre") {
      const geo = ensureGeoContext();
      const validation = geo.validation || {};
      tabContent.appendChild(makeCard("Cadastre", current.cadastralData?.reference || current.cadastralData?.section || "Aucune géométrie cadastrale saisie.", current.cadastralData?.reference ? "ok" : "warning"));
      tabContent.appendChild(makeCard("Coordonnées GPS", `${safeText(current.clientSnapshot?.latitude, current.cadastralData?.latitude || "-")} / ${safeText(current.clientSnapshot?.longitude, current.cadastralData?.longitude || "-")}`));
      const parcelActions = document.createElement("div");
      parcelActions.className = "dp-action-row";
      const findParcel = document.createElement("button");
      findParcel.type = "button";
      findParcel.className = "primary-action";
      findParcel.textContent = "Rechercher la parcelle autour du GPS toiture";
      findParcel.addEventListener("click", async () => {
        try {
          await searchParcelsAroundGps(current, geo);
          saveStoredProject(current);
          state.error = "Parcelles mises à jour.";
          render();
        } catch (error) {
          state.error = error instanceof Error ? error.message : "Recherche cadastrale impossible.";
          render();
        }
      });
      parcelActions.appendChild(findParcel);
      tabContent.appendChild(parcelActions);

      const parcels = Array.isArray(geo.cadastralParcels) ? geo.cadastralParcels : [];
      if (parcels.length) {
        const mapCard = document.createElement("div");
        mapCard.className = "dp-geo-map-card";
        mapCard.innerHTML = mapSvgFromGeoContext(geo);
        tabContent.appendChild(mapCard);

        const selector = document.createElement("select");
        selector.className = "dp-filter-select";
        const currentKey = `${safeText(geo.parcelSection, "")}-${safeText(geo.parcelNumber, "")}`;
        parcels.forEach((parcel, index) => {
          const option = document.createElement("option");
          const key = `${safeText(parcel.section, "")}-${safeText(parcel.number, "")}`;
          option.value = String(index);
          option.selected = key === currentKey;
          option.textContent = `${safeText(parcel.section, "-")} ${safeText(parcel.number, "-")} | ${safeText(parcel.surface, "-")} m2`;
          selector.appendChild(option);
        });
        selector.addEventListener("change", () => {
          const chosen = parcels[Number(selector.value)] || null;
          if (!chosen) return;
          geo.selectedParcel = {
            id: chosen.id,
            section: chosen.section,
            number: chosen.number,
            surface: chosen.surface,
            commune: chosen.commune
          };
          geo.selectedParcelGeometry = polygonFromAny(chosen.geometry);
          geo.parcelSection = chosen.section;
          geo.parcelNumber = chosen.number;
          geo.parcelArea = chosen.surface;
          current.dpGeoContext = geo;
          current.cadastralData = {
            ...(current.cadastralData || {}),
            section: chosen.section,
            number: chosen.number,
            surface: chosen.surface,
            selectedParcel: geo.selectedParcel
          };
          saveStoredProject(current);
          render();
        });
        tabContent.appendChild(makeCard("Parcelle sélectionnée", `${safeText(geo.parcelSection, "-")} ${safeText(geo.parcelNumber, "-")} (${safeText(geo.parcelArea, "-")} m2)`));
        tabContent.appendChild(selector);
      }

      const confirm = document.createElement("label");
      confirm.className = "dp-confirm-box";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = validation.cadastralValidated === true;
      checkbox.addEventListener("change", async () => {
        try {
          const nextValidation = {
            ...validation,
            cadastralValidated: checkbox.checked,
            cadastralValidatedAt: checkbox.checked ? new Date().toISOString() : null,
            cadastralValidatedBy: checkbox.checked ? "dp-mairie-ui" : null
          };
          geo.validation = nextValidation;
          current.dpGeoContext = geo;
          await persistGeoValidationPatch(nextValidation);
          saveStoredProject(current);
          state.error = checkbox.checked
            ? "Validation cadastrale enregistrée."
            : "Validation cadastrale retirée.";
          render();
        } catch (error) {
          state.error = error instanceof Error ? error.message : "Impossible de sauvegarder la validation cadastrale.";
          render();
        }
      });
      const caption = document.createElement("span");
      caption.textContent = " Je confirme que cette parcelle correspond au chantier.";
      confirm.appendChild(checkbox);
      confirm.appendChild(caption);
      tabContent.appendChild(confirm);
    } else if (state.activeTab === "layout") {
      tabContent.appendChild(makeCard("Calepinage validé", current.layoutSnapshot?.version ? `Version ${current.layoutSnapshot.version}` : "Aucun calepinage validé.", current.layoutSnapshot?.version ? "ok" : "warning"));
      const buttons = document.createElement("div");
      buttons.className = "dp-action-row";
      const open = document.createElement("button");
      open.type = "button";
      open.className = "secondary-action";
      open.textContent = "Créer ou modifier le calepinage";
      open.addEventListener("click", () => openLayoutForDpValidation(current));
      const refresh = document.createElement("button");
      refresh.type = "button";
      refresh.className = "primary-action";
      refresh.textContent = "Actualiser le calepinage DP";
      refresh.addEventListener("click", () => generateSelectedDossier());
      buttons.appendChild(open);
      buttons.appendChild(refresh);
      tabContent.appendChild(buttons);
    } else if (state.activeTab === "photos") {
      const photos = Array.isArray(current.photos) ? current.photos : [];
      if (!photos.length) {
        tabContent.appendChild(makeCard("Photos", "Aucune photo disponible.", "warning"));
      } else {
        photos.forEach((photo, index) => {
          tabContent.appendChild(makeCard(`Photo ${index + 1}`, `${safeText(photo.fileName || photo.filename)} | ${safeText(photo.distanceType || photo.type)} | ${safeText(photo.comment || photo.source || "-")}`));
        });
      }
    } else if (state.activeTab === "cerfa") {
      if (!generated?.cerfaPdfBase64) {
        tabContent.appendChild(makeCard("CERFA", "Préremplissez le CERFA pour afficher le PDF officiel.", "warning"));
      } else {
        const iframe = document.createElement("iframe");
        iframe.className = "dp-pdf-preview";
        iframe.src = `data:application/pdf;base64,${generated.cerfaPdfBase64}`;
        iframe.title = "CERFA officiel rempli";
        tabContent.appendChild(iframe);
      }
    } else if (state.activeTab === "pieces") {
      const statuses = current.generated?.dpPiecesStatus || {};
      const annotatablePieces = ["DP1", "DP2", "DP4", "DP6", "DP7", "DP8", "DP11"];
      
      PIECE_LABELS.forEach((piece) => {
        const pieceStatus = statuses?.[piece]?.status || (piece === "DP3" ? "NON_GENERE" : "NON_GENERE");
        const card = document.createElement("div");
        card.className = "dp-piece-card";
        card.appendChild(createStatusBadge(pieceStatus));
        const title = document.createElement("strong");
        title.textContent = piece;
        card.appendChild(title);
        const meta = document.createElement("small");
        meta.textContent = statuses?.[piece]?.warnings?.length ? statuses[piece].warnings.join(" | ") : "Aucune alerte";
        card.appendChild(meta);
        
        // Bouton Annoter sur chaque pièce DP annotatif
        if (annotatablePieces.includes(piece)) {
          const annotateBtn = document.createElement("button");
          annotateBtn.type = "button";
          annotateBtn.className = "secondary-action";
          annotateBtn.style.cssText = "color:#1565c0;border-color:#1565c0;font-weight:bold;";
          annotateBtn.textContent = "✏️ Annoter";
          annotateBtn.addEventListener("click", async () => {
            await openAnnotationOverlay(piece, current);
          });
          card.appendChild(annotateBtn);
        }
        
        tabContent.appendChild(card);
      });
    } else if (state.activeTab === "preview") {
      const delivery = generated?.visualDelivery || null;
      if (!generated?.pdfMairieCompletBase64 && !delivery) {
        tabContent.appendChild(makeCard("Aperçu", "Générez le dossier pour afficher les aperçus DP1/DP2/DP4.", "warning"));
      } else {
        const visual = current.validation?.visual || {};
        const visualBlocks = [
          ["dp1", "DP1", delivery?.dp1PdfBase64, delivery?.dp1PngBase64],
          ["dp2", "DP2", delivery?.dp2PdfBase64, delivery?.dp2PngBase64],
          ["dp4", "DP4", delivery?.dp4PdfBase64, delivery?.dp4PngBase64]
        ];
        visualBlocks.forEach(([key, label, pdfBase64, pngBase64]) => {
          const block = document.createElement("section");
          block.className = "dp-visual-piece";
          const title = document.createElement("h4");
          title.textContent = `Aperçu ${label}`;
          block.appendChild(title);
          if (pdfBase64) {
            const iframe = document.createElement("iframe");
            iframe.className = "dp-pdf-preview dp-pdf-preview--large";
            iframe.src = `data:application/pdf;base64,${pdfBase64}`;
            iframe.title = `Aperçu PDF ${label}`;
            block.appendChild(iframe);
          } else if (pngBase64) {
            const image = document.createElement("img");
            image.className = "dp-pdf-preview dp-pdf-preview--large";
            image.alt = `Aperçu ${label}`;
            image.src = `data:image/png;base64,${pngBase64}`;
            block.appendChild(image);
          } else {
            block.appendChild(makeCard(label, `${label} non générée.`, "warning"));
          }

          const controls = document.createElement("div");
          controls.className = "dp-action-row";
          const autoModeBtn = document.createElement("button");
          autoModeBtn.type = "button";
          autoModeBtn.className = "secondary-action";
          autoModeBtn.textContent = "Revenir en mode automatique";
          autoModeBtn.disabled = !piecePreviewExists(current, key);
          autoModeBtn.addEventListener("click", () => {
            current.validation = current.validation || { status: "BROUILLON", items: [] };
            current.validation.visual = {
              ...(current.validation.visual || {}),
              [`${key}Decision`]: "CONFORME_AUTO",
              [`${key}`]: true,
              [`${key}Comment`]: String(current.validation.visual?.[`${key}Comment`] || "").trim() || "Validation automatique: aperçu généré sans alerte technique bloquante.",
              updatedAt: new Date().toISOString(),
              updatedBy: "dp-mairie-ui"
            };
            saveStoredProject(current);
            render();
          });
          const rejectBtn = document.createElement("button");
          rejectBtn.type = "button";
          rejectBtn.className = "secondary-action";
          rejectBtn.textContent = "Signaler une non conformite";
          rejectBtn.addEventListener("click", () => {
            current.validation = current.validation || { status: "BROUILLON", items: [] };
            current.validation.visual = {
              ...(current.validation.visual || {}),
              [`${key}Decision`]: "NON_CONFORME",
              [`${key}`]: false,
              updatedAt: new Date().toISOString(),
              updatedBy: "dp-mairie-ui"
            };
            saveStoredProject(current);
            render();
          });
          const comment = document.createElement("textarea");
          comment.className = "dp-comment-input";
          comment.rows = 2;
          comment.placeholder = `Commentaire ${label}`;
          comment.value = String(visual?.[`${key}Comment`] || "");
          comment.addEventListener("change", () => {
            current.validation = current.validation || { status: "BROUILLON", items: [] };
            current.validation.visual = {
              ...(current.validation.visual || {}),
              [`${key}Comment`]: comment.value,
              updatedAt: new Date().toISOString(),
              updatedBy: "dp-mairie-ui"
            };
            saveStoredProject(current);
          });
          controls.appendChild(autoModeBtn);
          controls.appendChild(rejectBtn);
          controls.appendChild(comment);
          block.appendChild(controls);
          tabContent.appendChild(block);
        });

        if (generated?.pdfMairieCompletBase64) {
          const pdfTitle = document.createElement("h4");
          pdfTitle.textContent = "Aperçu PDF mairie complet";
          const pdf = document.createElement("iframe");
          pdf.className = "dp-pdf-preview dp-pdf-preview--large";
          pdf.src = `data:application/pdf;base64,${generated.pdfMairieCompletBase64}`;
          pdf.title = "PDF mairie complet";
          tabContent.appendChild(pdfTitle);
          tabContent.appendChild(pdf);
        }
      }
    } else if (state.activeTab === "validation") {
      const visualState = getVisualValidationState(current);
      const readinessState = evaluateDossierInputChecklist(current, "validation-tab");
      const pieceRows = ["dp1", "dp2", "dp4"].map((key) => ({
        key,
        label: key.toUpperCase(),
        hasPreview: piecePreviewExists(current, key),
        decision: String(visualState?.[`${key}Decision`] || ""),
        commentOk: String(visualState?.[`${key}Comment`] || "").trim().length > 0,
        complete: isPieceVisualValidationComplete(current, key)
      }));

      const checklist = document.createElement("div");
      checklist.className = "dp-validation-list";
      const rows = [
        ["CERFA visible et rempli", Boolean(generated?.cerfaPdfBase64)],
        ["Intrants dossier complets", readinessState.ready],
        ["DP1 preview + conformité + commentaire", pieceRows[0].complete],
        ["DP2 preview + conformité + commentaire", pieceRows[1].complete],
        ["DP4 preview + conformité + commentaire", pieceRows[2].complete],
        ["Aucune page vide", pieceRows.every((item) => item.hasPreview)]
      ];
      rows.forEach(([label, ok]) => {
        const row = document.createElement("div");
        row.className = "dp-validation-row";
        row.innerHTML = `<strong>${label}</strong><span>${ok ? "Conforme" : "Non conforme"}</span><small>${ok ? "OK" : "Bloquant"}</small>`;
        checklist.appendChild(row);
      });
      tabContent.appendChild(checklist);

      const matrix = document.createElement("pre");
      matrix.className = "dp-readiness-matrix";
      matrix.textContent = [
        "MATRICE FINALE (OUI/NON)",
        ...evaluateDossierInputChecklist(current, "validation-matrix").items.map((item) => `${item.label}: ${item.status}`),
        "",
        "AUDIT SOURCES (ELEMENT | SOURCE | EXISTE | ACTION)",
        ...readinessState.auditRows.map((row) => `${row.requested} | ${row.source} | ${row.exists ? "OUI" : "NON"} | ${row.action}`),
        `dp1 conforme: ${toOuiNon(pieceRows[0].complete)}`,
        `dp2 conforme: ${toOuiNon(pieceRows[1].complete)}`,
        `dp4 conforme: ${toOuiNon(pieceRows[2].complete)}`,
        `DOSSIER PRÊT: ${toOuiNon(readinessState.ready && pieceRows.every((item) => item.complete))}`
      ].join("\n");
      tabContent.appendChild(matrix);

      const visualSection = document.createElement("div");
      visualSection.className = "dp-validation-list";
      const visualTitle = document.createElement("h4");
      visualTitle.textContent = "Validation visuelle obligatoire";
      visualSection.appendChild(visualTitle);

      [
        ["dp1", "DP1 validé visuellement"],
        ["dp2", "DP2 validé visuellement"],
        ["dp4", "DP4 validé visuellement"]
      ].forEach(([key, label]) => {
        const previewOk = piecePreviewExists(current, key);
        const keyUpper = String(key).toUpperCase();
        const commentText = String(visualState?.[`${key}Comment`] || "").trim();
        const row = document.createElement("label");
        row.className = "dp-confirm-box";
        const input = document.createElement("input");
        input.type = "checkbox";
        input.checked = Boolean(visualState[key]);
        input.disabled = !previewOk;
        input.addEventListener("change", async () => {
          if (input.checked && !previewOk) {
            state.error = `${keyUpper} non disponible: générez et vérifiez l'aperçu avant validation.`;
            input.checked = false;
            render();
            return;
          }
          if (input.checked && !commentText) {
            state.error = `${keyUpper} bloqué: ajoutez un commentaire dans l'onglet Aperçu.`;
            input.checked = false;
            render();
            return;
          }
          current.validation = current.validation || { status: "BROUILLON", items: [] };
          current.validation.visual = {
            ...(current.validation.visual || {}),
            [key]: input.checked,
            [`${key}Decision`]: input.checked ? "CONFORME" : current.validation.visual?.[`${key}Decision`] || "",
            updatedAt: new Date().toISOString(),
            updatedBy: "dp-mairie-ui"
          };
          try {
            await apiJson(`/api/internal/projects/${encodeURIComponent(current.projectId)}/state`, {
              method: "PATCH",
              body: {
                sourceModule: "dpMairieV1",
                eventType: "dp.mairie.visual.validation.updated",
                actor: "dp-mairie-ui",
                changes: {
                  dpMairieV1: {
                    visualValidation: {
                      dp1: current.validation.visual.dp1 === true,
                      dp2: current.validation.visual.dp2 === true,
                      dp4: current.validation.visual.dp4 === true,
                      updatedAt: current.validation.visual.updatedAt,
                      updatedBy: current.validation.visual.updatedBy
                    }
                  }
                },
                payload: {
                  module: "dp-mairie-ui"
                }
              }
            });
          } catch (error) {
            state.error = error instanceof Error ? error.message : "Impossible de sauvegarder la validation visuelle.";
          }
          saveStoredProject(current);
          state.dossiers = loadStoredProjects();
          render();
        });
        const caption = document.createElement("span");
        caption.textContent = ` ${label}${previewOk ? "" : " (aperçu absent)"}`;
        row.appendChild(input);
        row.appendChild(caption);
        visualSection.appendChild(row);
      });
      tabContent.appendChild(visualSection);

      const visualDone = isVisualValidationComplete(current);
      tabContent.appendChild(
        makeCard(
          "Statut visuel",
          visualDone
            ? "DP1, DP2 et DP4 sont validés visuellement."
            : "Validation visuelle incomplète: décisions conformes et commentaires requis pour DP1/DP2/DP4.",
          visualDone ? "ok" : "warning"
        )
      );

      tabContent.appendChild(
        makeCard(
          "Assistant validation",
          visualDone && readinessState.ready
            ? "Validation prete: le dossier peut etre finalise sans action supplementaire ici."
            : "Le logiciel poursuit les recuperations automatiques; une intervention humaine n'est demandee qu'en cas d'ambiguite.",
          visualDone && readinessState.ready ? "ok" : "warning"
        )
      );
    } else if (state.activeTab === "history") {
      const history = loadStoredProjects().filter((item) => item.clientId === current.clientId || item.projectId === current.projectId);
      if (!history.length) {
        tabContent.appendChild(makeCard("Historique", "Aucune version enregistrée.", "warning"));
      } else {
        history.sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""))).forEach((item) => {
          tabContent.appendChild(makeCard(`Version ${item.currentVersion || 1}`, `${formatDateFr(item.updatedAt)} | ${safeText(item.status, "-")} | ${safeText(item.quoteSnapshot?.reference, "-")}`));
        });
      }
    }

    section.appendChild(tabContent);
  }

  async function openAnnotationOverlay(pieceName, dossier) {
    // Assurer que le dossier a un objet annotations
    if (!dossier.annotations) {
      dossier.annotations = {};
    }
    if (!dossier.annotations[pieceName]) {
      dossier.annotations[pieceName] = [];
    }

    // Obtenir l'image de base pour le document (fallback canvas blanc si non générée)
    let imageDataUrl = getPieceThumbnailData(dossier, pieceName);
    if (!imageDataUrl) {
      // Créer un canvas blanc A4 paysage comme fond d'annotation si pas de document généré
      const fallbackCanvas = document.createElement("canvas");
      fallbackCanvas.width = 1190; fallbackCanvas.height = 842;
      const fCtx = fallbackCanvas.getContext("2d");
      fCtx.fillStyle = "#f5f5f5"; fCtx.fillRect(0, 0, fallbackCanvas.width, fallbackCanvas.height);
      fCtx.strokeStyle = "#ccc"; fCtx.lineWidth = 2;
      fCtx.strokeRect(20, 20, fallbackCanvas.width - 40, fallbackCanvas.height - 40);
      fCtx.fillStyle = "#999"; fCtx.font = "bold 28px Arial"; fCtx.textAlign = "center";
      fCtx.fillText(`${pieceName} — Document non encore généré`, fallbackCanvas.width / 2, fallbackCanvas.height / 2 - 20);
      fCtx.font = "18px Arial";
      fCtx.fillText("Annotez ce document après sa génération pour de meilleurs résultats.", fallbackCanvas.width / 2, fallbackCanvas.height / 2 + 20);
      imageDataUrl = fallbackCanvas.toDataURL("image/png");
    }
    if (!imageDataUrl) {
      state.error = `${pieceName}: Image non disponible pour l'annotation.`;
      render();
      return;
    }

    // Vérifier que le module d'annotation est chargé
    if (!dpSvModule || !dpSvModule.createSimpleAnnotationOverlay) {
      state.error = "Module d'annotation non chargé. Patientez quelques secondes et réessayez.";
      render();
      return;
    }

    // Créer le container pour l'overlay
    const overlayContainer = document.createElement("div");
    overlayContainer.className = "dp-annotation-overlay-shell";
    overlayContainer.style.position = "fixed";
    overlayContainer.style.top = "0";
    overlayContainer.style.left = "0";
    overlayContainer.style.width = "100%";
    overlayContainer.style.height = "100%";
    overlayContainer.style.zIndex = "10000";
    overlayContainer.style.backgroundColor = "rgba(0,0,0,0.5)";
    overlayContainer.style.display = "flex";
    overlayContainer.style.alignItems = "center";
    overlayContainer.style.justifyContent = "center";
    overlayContainer.style.padding = "20px";
    overlayContainer.style.boxSizing = "border-box";
    overlayContainer.style.overflow = "auto";
    document.body.appendChild(overlayContainer);

    // Appeler createSimpleAnnotationOverlay avec les callbacks
    const callbacks = {
      onSave: (annotations) => {
        // Sauvegarder les annotations dans le dossier
        dossier.annotations[pieceName] = annotations || [];
        saveStoredProject(dossier);
        state.error = `${pieceName}: ${annotations.length} annotation(s) sauvegardée(s).`;
        overlayContainer.remove();
        render();
      },
      onCancel: () => {
        overlayContainer.remove();
        render();
      },
      onClose: () => {
        overlayContainer.remove();
        render();
      }
    };

    // Créer l'overlay d'annotation
    try {
      dpSvModule.createSimpleAnnotationOverlay(
        overlayContainer,
        imageDataUrl,
        dossier.annotations[pieceName] || [],
        callbacks
      );
    } catch (error) {
      console.error(`Erreur lors de l'ouverture de l'annotation ${pieceName}:`, error);
      state.error = `Erreur: ${error instanceof Error ? error.message : String(error)}`;
      overlayContainer.remove();
      render();
    }
  }

  function renderMissingDataEditorModal(shell) {
    const editor = state.activeMissingEditor;
    if (!editor?.item) return;

    const overlay = document.createElement("div");
    overlay.className = "dp-piece-modal";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");

    const modal = document.createElement("div");
    modal.className = "dp-piece-modal-window";

    const title = document.createElement("h4");
    title.textContent = `Element a corriger: ${editor.item.label}`;
    const subtitle = document.createElement("p");
    subtitle.textContent = editor.item.reason || "Cette information est necessaire pour la DP.";
    modal.appendChild(title);
    modal.appendChild(subtitle);

    const body = document.createElement("div");
    body.className = "dp-validation-list";

    const draft = editor.draft || {};
    const addField = (labelText, key, type = "text", placeholder = "") => {
      const row = document.createElement("label");
      row.className = "dp-confirm-box";
      row.style.display = "grid";
      row.style.gap = "6px";
      const caption = document.createElement("span");
      caption.textContent = labelText;
      const input = document.createElement("input");
      input.type = type;
      input.className = "dp-filter-select";
      input.placeholder = placeholder;
      input.value = String(draft[key] ?? "");
      input.addEventListener("input", () => {
        draft[key] = input.value;
      });
      row.appendChild(caption);
      row.appendChild(input);
      body.appendChild(row);
      return input;
    };

    if (editor.item.editorType === "address_declarant") {
      addField("Numero et voie", "street");
      addField("Complement", "complement");
      addField("Code postal", "postalCode");
      addField("Commune", "city");
      addField("Pays", "country");
    } else if (editor.item.editorType === "address_site") {
      addField("Numero et voie", "street");
      addField("Complement", "complement");
      addField("Lieu-dit", "lieuDit");
      addField("Code postal", "postalCode");
      addField("Commune", "city");
      addField("Pays", "country");
      addField("Latitude", "latitude", "number");
      addField("Longitude", "longitude", "number");

      const searchAddress = document.createElement("button");
      searchAddress.type = "button";
      searchAddress.className = "secondary-action";
      searchAddress.textContent = "Rechercher l'adresse";
      searchAddress.addEventListener("click", async () => {
        const q = encodeURIComponent(`${draft.street || ""} ${draft.postalCode || ""} ${draft.city || ""} ${draft.country || "France"}`.trim());
        if (!q) return;
        try {
          const response = await fetch(`https://nominatim.openstreetmap.org/search?q=${q}&format=json&limit=1`);
          const rows = await response.json();
          const first = Array.isArray(rows) ? rows[0] : null;
          if (!first) {
            state.error = "Adresse introuvable.";
            render();
            return;
          }
          draft.latitude = Number(first.lat);
          draft.longitude = Number(first.lon);
          render();
        } catch {
          state.error = "Recherche d'adresse indisponible.";
          render();
        }
      });
      body.appendChild(searchAddress);
    } else if (editor.item.editorType === "gps_map") {
      addField("Latitude", "latitude", "number");
      addField("Longitude", "longitude", "number");
      const roofBtn = document.createElement("button");
      roofBtn.type = "button";
      roofBtn.className = "secondary-action";
      roofBtn.textContent = "Utiliser le point de la toiture";
      roofBtn.addEventListener("click", () => {
        const dossier = getSelectedDossier();
        const anchor = roofGpsAnchor(dossier?.dpGeoContext || {});
        if (!anchor) {
          state.error = "Aucun point toiture disponible.";
          render();
          return;
        }
        draft.latitude = anchor.latitude;
        draft.longitude = anchor.longitude;
        render();
      });
      body.appendChild(roofBtn);
    } else if (editor.item.editorType === "parcel_selector") {
      const status = document.createElement("p");
      status.className = "dp-inline-status";
      status.textContent = editor.parcelSearching
        ? "Recherche automatique en cours..."
        : String(editor.parcelStatusMessage || "Selectionnez la parcelle du chantier.");
      body.appendChild(status);

      const pointUsed = editor?.parcelSearchMeta?.pointUsed || null;
      if (pointUsed && Number.isFinite(Number(pointUsed.latitude)) && Number.isFinite(Number(pointUsed.longitude))) {
        const pointText = document.createElement("small");
        pointText.className = "dp-inline-meta";
        pointText.textContent = `Point utilise: ${Number(pointUsed.latitude).toFixed(6)}, ${Number(pointUsed.longitude).toFixed(6)} (${safeText(pointUsed.source, "gps")})`;
        body.appendChild(pointText);
      }

      const list = document.createElement("select");
      list.className = "dp-filter-select";
      list.disabled = editor.parcelSearching === true;
      const parcels = Array.isArray(editor.parcelCandidates) ? editor.parcelCandidates : [];
      if (!parcels.length) {
        const option = document.createElement("option");
        option.value = "";
        option.textContent = "Aucune parcelle candidate";
        list.appendChild(option);
      } else {
        parcels.forEach((parcel, index) => {
          const option = document.createElement("option");
          option.value = String(index);
          option.textContent = `${safeText(parcel.section, "-")} ${safeText(parcel.number, "-")} | ${safeText(parcel.surface, "-")} m2 | score ${Math.round(Number(parcel?.score || 0))}`;
          option.selected = String(index) === String(draft.parcelIndex || "0");
          list.appendChild(option);
        });
      }
      list.addEventListener("change", () => {
        draft.parcelIndex = list.value;
        draft.parcelConfirmed = false;
      });
      body.appendChild(list);

      if (editor?.parcelSearchMeta?.ambiguous && parcels.length) {
        const hint = document.createElement("p");
        hint.className = "dp-inline-status";
        hint.textContent = "Ambiguite detectee: comparez les candidats sur la mini-carte et confirmez manuellement.";
        body.appendChild(hint);

        const dossier = getSelectedDossier();
        const geo = ensureDossierGeoContext(dossier);
        const mapCard = document.createElement("div");
        mapCard.className = "dp-geo-map-card";
        mapCard.innerHTML = mapSvgFromGeoContext(geo);
        body.appendChild(mapCard);
      }

      const actionRow = document.createElement("div");
      actionRow.className = "dp-action-row";

      const retry = document.createElement("button");
      retry.type = "button";
      retry.className = "secondary-action";
      retry.textContent = "Reessayer";
      retry.disabled = editor.parcelSearching === true;
      retry.addEventListener("click", async () => {
        const dossier = getSelectedDossier();
        if (!dossier) return;
        await runParcelSearchForEditor(editor, dossier);
      });
      actionRow.appendChild(retry);

      const adjustGps = document.createElement("button");
      adjustGps.type = "button";
      adjustGps.className = "secondary-action";
      adjustGps.textContent = "Ajuster le point GPS";
      adjustGps.disabled = editor.parcelSearching === true;
      adjustGps.addEventListener("click", async () => {
        const dossier = getSelectedDossier();
        if (!dossier) return;
        await openDpMissingDataEditor({
          code: "gps",
          label: "Coordonnees GPS",
          editorType: "gps_map",
          affectedPieces: ["DP1", "DP2", "DP4"]
        }, dossier);
      });
      actionRow.appendChild(adjustGps);

      const byAddress = document.createElement("button");
      byAddress.type = "button";
      byAddress.className = "secondary-action";
      byAddress.textContent = "Rechercher par adresse";
      byAddress.disabled = editor.parcelSearching === true;
      byAddress.addEventListener("click", async () => {
        const dossier = getSelectedDossier();
        if (!dossier) return;
        await runParcelSearchForEditor(editor, dossier, { preferAddress: true });
      });
      actionRow.appendChild(byAddress);

      const pickOnMap = document.createElement("button");
      pickOnMap.type = "button";
      pickOnMap.className = "secondary-action";
      pickOnMap.textContent = "Selectionner sur la carte";
      pickOnMap.disabled = editor.parcelSearching === true;
      pickOnMap.addEventListener("click", () => {
        closeDpMissingDataEditor();
        state.activeTab = "cadastre";
        state.error = "Utilisez l'onglet Cadastre pour selectionner la parcelle sur la carte, puis relancez la correction.";
        render();
      });
      actionRow.appendChild(pickOnMap);

      body.appendChild(actionRow);

      const confirmWrap = document.createElement("label");
      confirmWrap.className = "dp-confirm-box";
      const confirmInput = document.createElement("input");
      confirmInput.type = "checkbox";
      confirmInput.checked = draft.parcelConfirmed === true;
      confirmInput.disabled = editor.parcelSearching === true || !parcels.length || !String(draft.parcelIndex || "").trim();
      confirmInput.addEventListener("change", () => {
        draft.parcelConfirmed = confirmInput.checked;
        render();
      });
      const confirmText = document.createElement("span");
      confirmText.textContent = " Je confirme que cette parcelle correspond au chantier.";
      confirmWrap.appendChild(confirmInput);
      confirmWrap.appendChild(confirmText);
      body.appendChild(confirmWrap);
    } else if (editor.item.editorType === "quote_selector") {
      const select = document.createElement("select");
      select.className = "dp-filter-select";
      const quotes = Array.isArray(editor.quoteCandidates) ? editor.quoteCandidates : [];
      if (!quotes.length) {
        const option = document.createElement("option");
        option.value = "";
        option.textContent = "Aucun devis compatible";
        select.appendChild(option);
      } else {
        quotes.forEach((quote, index) => {
          const option = document.createElement("option");
          option.value = String(index);
          option.textContent = `${safeText(quote.reference, "-")} | V${safeText(quote.quoteVersion || quote.version, 1)} | ${formatKwcFr2(quote.powerKwc)} | ${formatPanelCount(quote.panelCount)} panneaux | ${formatMoneyFr2(quote.totalTtc)}`;
          option.selected = String(index) === String(draft.quoteIndex || "0");
          select.appendChild(option);
        });
      }
      select.addEventListener("change", () => {
        draft.quoteIndex = select.value;
      });
      body.appendChild(select);
    } else if (editor.item.editorType === "layout_selector") {
      const warning = document.createElement("p");
      warning.textContent = "Aucun calepinage valide n'est associe a ce devis.";
      body.appendChild(warning);
      const openBtn = document.createElement("button");
      openBtn.type = "button";
      openBtn.className = "secondary-action";
      openBtn.textContent = "Ouvrir le calepinage";
      openBtn.addEventListener("click", () => {
        closeDpMissingDataEditor();
        openLayoutForDpValidation(editor.dossier || getSelectedDossier());
      });
      body.appendChild(openBtn);
      const refreshBtn = document.createElement("button");
      refreshBtn.type = "button";
      refreshBtn.className = "secondary-action";
      refreshBtn.textContent = "Actualiser";
      refreshBtn.addEventListener("click", async () => {
        try {
          const dossier = getSelectedDossier();
          if (!dossier) return;
          await refreshDossierInputs(dossier);
          render();
        } catch (error) {
          state.error = error instanceof Error ? error.message : "Actualisation impossible.";
          render();
        }
      });
      body.appendChild(refreshBtn);
    } else if (editor.item.editorType === "panel_specs") {
      const sourceRow = document.createElement("div");
      sourceRow.className = "dp-confirm-box";
      sourceRow.innerHTML = `<span>Source</span>`;
      const sourceSelect = document.createElement("select");
      sourceSelect.className = "dp-filter-select";
      [
        ["quote", "Devis"],
        ["layout", "Calepinage"],
        ["manual", "Fiche produit"]
      ].forEach(([value, label]) => {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = label;
        option.selected = value === String(draft.source || "quote");
        sourceSelect.appendChild(option);
      });
      sourceSelect.addEventListener("change", () => {
        draft.source = sourceSelect.value;
      });
      sourceRow.appendChild(sourceSelect);
      body.appendChild(sourceRow);
      addField("Nombre de panneaux", "panelCount", "number");
      addField("Largeur (m)", "panelWidth", "number");
      addField("Hauteur (m)", "panelHeight", "number");
      addField("Epaisseur (m)", "panelThickness", "number");
    } else if (editor.item.editorType === "datasheet") {
      const docs = Array.isArray(getSelectedDossier()?.technicalDocuments) ? getSelectedDossier().technicalDocuments : [];
      const select = document.createElement("select");
      select.className = "dp-filter-select";
      if (!docs.length) {
        const option = document.createElement("option");
        option.value = "";
        option.textContent = "Aucun document disponible";
        select.appendChild(option);
      } else {
        docs.forEach((doc, index) => {
          const option = document.createElement("option");
          option.value = String(index);
          option.textContent = safeText(doc.name || doc.title || `Document ${index + 1}`);
          select.appendChild(option);
        });
      }
      select.addEventListener("change", () => {
        draft.selectedDocument = select.value;
      });
      body.appendChild(select);

      const openProducts = document.createElement("button");
      openProducts.type = "button";
      openProducts.className = "secondary-action";
      openProducts.textContent = "Ouvrir la fiche produit";
      openProducts.addEventListener("click", () => {
        closeDpMissingDataEditor();
        onOpenPage("product-page");
      });
      body.appendChild(openProducts);
    } else if (editor.item.editorType === "photo_upload") {
      const file = document.createElement("input");
      file.type = "file";
      file.accept = "image/*";
      file.className = "dp-filter-select";
      file.addEventListener("change", () => {
        const selected = file.files?.[0] || null;
        draft.photoFile = selected;
        if (!selected) {
          draft.photoPreview = "";
          render();
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          draft.photoPreview = String(reader.result || "");
          render();
        };
        reader.readAsDataURL(selected);
      });
      body.appendChild(file);
      addField("Commentaire", "photoComment");
      addField("Date", "photoDate", "date");
      if (draft.photoPreview) {
        const preview = document.createElement("img");
        preview.src = draft.photoPreview;
        preview.alt = "Apercu photo";
        preview.style.maxWidth = "100%";
        preview.style.maxHeight = "220px";
        preview.style.objectFit = "contain";
        body.appendChild(preview);
      }
    } else if (editor.item.editorType === "cerfa_field") {
      addField("Intitule du champ", "cerfaFieldName");
      addField("Valeur", "cerfaFieldValue");
    } else {
      const text = document.createElement("p");
      text.textContent = "Cette correction se fait dans le module dedie.";
      body.appendChild(text);
    }

    modal.appendChild(body);

    const footer = document.createElement("div");
    footer.className = "dp-action-row";

    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "secondary-action";
    cancel.textContent = "Annuler";
    cancel.addEventListener("click", closeDpMissingDataEditor);

    const save = document.createElement("button");
    save.type = "button";
    save.className = "primary-action";
    const parcelSaveBlocked = editor.item.editorType === "parcel_selector"
      && (editor.parcelSearching === true || editor.draft?.parcelConfirmed !== true || !String(editor.draft?.parcelIndex || "").trim());
    save.disabled = editor.saving === true || ["layout_selector"].includes(editor.item.editorType) || parcelSaveBlocked;
    save.textContent = editor.item.editorType === "gps_map" ? "Enregistrer la localisation" : "Enregistrer";
    save.addEventListener("click", async () => {
      await saveDpMissingDataEditor();
    });

    footer.appendChild(cancel);
    footer.appendChild(save);
    modal.appendChild(footer);

    overlay.appendChild(modal);
    shell.appendChild(overlay);
  }

  function selectedLabel(value, fallback) {
    const text = String(value || "").trim();
    return text || fallback;
  }

  function render() {
    if (!pageRoot) return;
    clearElement(pageRoot);

    const shell = document.createElement("section");
    shell.className = "dp-mairie-workspace";

    const header = document.createElement("header");
    header.className = "dp-mairie-header";
    header.innerHTML = `<div><h1>DP MAIRIE</h1></div>`;
    shell.appendChild(header);

    const actionBar = document.createElement("div");
    actionBar.className = "dp-action-row dp-action-row--top";
    const newDpBtn = document.createElement("button");
    newDpBtn.type = "button";
    newDpBtn.className = "primary-action";
    newDpBtn.textContent = "+ Nouvelle DP";
    newDpBtn.addEventListener("click", () => {
      state.showArchives = false;
      state.error = "";
      setWizardStep(1);
    });
    const archivesBtn = document.createElement("button");
    archivesBtn.type = "button";
    archivesBtn.className = "secondary-action";
    archivesBtn.textContent = "Archives";
    archivesBtn.addEventListener("click", () => {
      state.showArchives = true;
      state.wizardOpen = false;
      state.filter = "archived";
      render();
    });
    actionBar.appendChild(newDpBtn);
    actionBar.appendChild(archivesBtn);

    if (state.showArchives) {
      const backBtn = document.createElement("button");
      backBtn.type = "button";
      backBtn.className = "secondary-action";
      backBtn.textContent = "Retour";
      backBtn.addEventListener("click", () => {
        state.showArchives = false;
        state.filter = "active";
        render();
      });
      actionBar.appendChild(backBtn);
    }

    shell.appendChild(actionBar);

    if (state.error) {
      shell.appendChild(makeCard("Information", getFriendlyErrorMessage(state.error), "warning"));
    }

    const selectedDossier = getSelectedDossier();
    if (selectedDossier?.projectId) {
      copyQuickMontageToDossier(selectedDossier.projectId);
    }

    const quickCard = document.createElement("section");
    quickCard.className = "dp-quick-photomontage-card";
    const quickTitle = document.createElement("h3");
    quickTitle.textContent = "PHOTOMONTAGE RAPIDE";
    quickCard.appendChild(quickTitle);
    const quickText = document.createElement("p");
    quickText.textContent = "Importez une photo de la maison et réalisez directement votre photomontage.";
    quickCard.appendChild(quickText);

    const quickProjectId = String(selectedDossier?.projectId || "").trim();
    const quickSaved = readQuickMontage(quickProjectId) || readQuickMontage("") || null;
    const hasQuickSaved = Boolean(quickSaved?.finalDataUrl || quickSaved?.imageDataUrl);

    const quickActions = document.createElement("div");
    quickActions.className = "dp-action-row";

    const importBtn = document.createElement("button");
    importBtn.type = "button";
    importBtn.className = "primary-action";
    importBtn.textContent = "IMPORTER UNE PHOTO";

    function handleQuickImportedFile(file) {
      if (!file) return;
      const type = String(file.type || "").toLowerCase();
      const name = String(file.name || "").toLowerCase();
      const allowedMime = ["image/jpeg", "image/jpg", "image/pjpeg", "image/png", "image/webp"];
      const allowedExt = [".jpg", ".jpeg", ".png", ".webp"];
      const extOk = allowedExt.some((ext) => name.endsWith(ext));
      if (!allowedMime.includes(type) && !extOk) {
        state.error = "Format non supporté. Utilisez JPG, JPEG, PNG ou WEBP.";
        render();
        return;
      }
      const hasExisting = Boolean((readQuickMontage(quickProjectId) || readQuickMontage(""))?.finalDataUrl);
      if (hasExisting) {
        const replace = confirm("Un photomontage existe déjà pour ce dossier.\nVoulez-vous le remplacer ?");
        if (!replace) {
          importInput.value = "";
          return;
        }
      }
      const reader = new FileReader();
      reader.onload = () => {
        quickPhotoMontageDraft = {
          ...(quickPhotoMontageDraft || {}),
          mode: "editor",
          imageDataUrl: String(reader.result || ""),
          imageMimeType: type,
          imageName: String(file.name || "photo"),
          linkedProjectId: quickProjectId,
          finalDataUrl: "",
          savedAt: ""
        };
        saveQuickMontage(quickPhotoMontageDraft, quickProjectId);
        render();
      };
      reader.readAsDataURL(file);
    }

    const importInputVisible = document.createElement("input");
    importInputVisible.type = "file";
    importInputVisible.accept = "image/jpeg,image/jpg,image/png,image/webp";
    importInputVisible.className = "secondary-action dp-quick-import-visible";
    importInputVisible.title = "Choisir une photo (JPG, PNG, WEBP)";
    importInputVisible.style.maxWidth = "280px";
    importInputVisible.addEventListener("change", () => {
      const file = importInputVisible.files?.[0];
      handleQuickImportedFile(file);
    });

    importBtn.addEventListener("click", () => {
      state.error = "";
      importInputVisible.value = "";
      importInputVisible.click();
    });
    quickActions.appendChild(importBtn);
    quickActions.appendChild(importInputVisible);

    const resumeBtn = document.createElement("button");
    resumeBtn.type = "button";
    resumeBtn.className = "secondary-action";
    resumeBtn.textContent = "REPRENDRE LE PHOTOMONTAGE";
    resumeBtn.disabled = !hasQuickSaved;
    resumeBtn.addEventListener("click", () => {
      if (!hasQuickSaved) return;
      const payload = readQuickMontage(quickProjectId) || readQuickMontage("") || {};
      quickPhotoMontageDraft = {
        ...(quickPhotoMontageDraft || {}),
        ...payload,
        mode: "editor",
        linkedProjectId: quickProjectId || payload.linkedProjectId || ""
      };
      render();
    });
    quickActions.appendChild(resumeBtn);

    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "secondary-action";
    resetBtn.textContent = "RÉINITIALISER";
    resetBtn.addEventListener("click", () => {
      const ok = confirm("Réinitialiser le photomontage et repartir de zéro ?");
      if (!ok) return;
      resetQuickPhotoMontage(quickProjectId);
    });
    quickActions.appendChild(resetBtn);

    quickCard.appendChild(quickActions);

    if (hasQuickSaved && quickSaved?.savedAt) {
      const savedHint = document.createElement("small");
      savedHint.textContent = `Photomontage enregistré le ${formatDateFr(quickSaved.savedAt)}.`;
      quickCard.appendChild(savedHint);
    }

    if (quickPhotoMontageDraft.mode === "editor" && quickPhotoMontageDraft.imageDataUrl) {
      const editorWrap = document.createElement("div");
      editorWrap.className = "dp-quick-montage-editor";

      const panelRow = document.createElement("div");
      panelRow.className = "dp-action-row";
      const panelInfo = document.createElement("strong");
      const sourceDossier = getSelectedDossier() || null;
      const panelFromStudy = Number(sourceDossier?.quoteSnapshot?.panelCount || sourceDossier?.installationSnapshot?.panelCount || 0);
      if (panelFromStudy > 0) {
        quickPhotoMontageDraft.panelCountSource = "study";
        panelInfo.textContent = `PANNEAUX DE L'ÉTUDE : ${panelFromStudy}`;
      } else {
        quickPhotoMontageDraft.panelCountSource = "manual";
        panelInfo.textContent = "Aucune étude active détectée - nombre manuel.";
      }
      panelRow.appendChild(panelInfo);

      const panelInput = document.createElement("input");
      panelInput.type = "number";
      panelInput.min = "1";
      panelInput.step = "1";
      panelInput.placeholder = "Nombre de panneaux";
      const initialPanelCount = Number(quickPhotoMontageDraft.panelCountManual || 0) > 0
        ? Number(quickPhotoMontageDraft.panelCountManual || 0)
        : (panelFromStudy > 0 ? panelFromStudy : 12);
      quickPhotoMontageDraft.panelCountManual = String(initialPanelCount);
      panelInput.value = String(initialPanelCount);
      panelInput.addEventListener("input", () => {
        quickPhotoMontageDraft.panelCountManual = panelInput.value;
        quickPhotoMontageDraft.gridMask = null;
        render();
      });
      panelRow.appendChild(panelInput);

      const minusPanelBtn = document.createElement("button");
      minusPanelBtn.type = "button";
      minusPanelBtn.className = "secondary-action";
      minusPanelBtn.textContent = "- panneau";
      minusPanelBtn.addEventListener("click", () => {
        const current = Math.max(1, Number(panelInput.value || quickPhotoMontageDraft.panelCountManual || 1));
        const next = Math.max(1, current - 1);
        panelInput.value = String(next);
        quickPhotoMontageDraft.panelCountManual = String(next);
        quickPhotoMontageDraft.gridMask = null;
        render();
      });
      panelRow.appendChild(minusPanelBtn);

      const plusPanelBtn = document.createElement("button");
      plusPanelBtn.type = "button";
      plusPanelBtn.className = "secondary-action";
      plusPanelBtn.textContent = "+ panneau";
      plusPanelBtn.addEventListener("click", () => {
        const current = Math.max(1, Number(panelInput.value || quickPhotoMontageDraft.panelCountManual || 1));
        const next = current + 1;
        panelInput.value = String(next);
        quickPhotoMontageDraft.panelCountManual = String(next);
        quickPhotoMontageDraft.gridMask = null;
        render();
      });
      panelRow.appendChild(plusPanelBtn);

      function computeQuickGrid(panelCount, orient) {
        const count = Math.max(1, Number(panelCount || 1));
        let preferredRows;
        if (count <= 6) preferredRows = orient === "landscape" ? 3 : 2;
        else if (count <= 12) preferredRows = orient === "landscape" ? 4 : 3;
        else preferredRows = orient === "landscape" ? 5 : 3;
        const rows = Math.max(1, Math.min(count, preferredRows));
        const cols = Math.max(1, Math.ceil(count / rows));
        return { cols, rows };
      }

      function buildDefaultMask(rows, cols, checkedCount) {
        const size = Math.max(1, rows * cols);
        const next = new Array(size).fill(false);
        const c = Math.max(1, Math.min(size, Number(checkedCount || 1)));
        for (let i = 0; i < c; i++) next[i] = true;
        return next;
      }

      function normalizeMask(mask, rows, cols, checkedCount) {
        const size = Math.max(1, rows * cols);
        if (!Array.isArray(mask)) return buildDefaultMask(rows, cols, checkedCount);
        const next = new Array(size).fill(false);
        for (let i = 0; i < size; i++) next[i] = Boolean(mask[i]);
        if (!next.some(Boolean)) next[0] = true;
        return next;
      }

      const requestedCount = Math.max(1, Number(panelInput.value || quickPhotoMontageDraft.panelCountManual || 1));
      const orientationForGrid = String(quickPhotoMontageDraft.panelOrientation || "portrait");
      const baseGrid = computeQuickGrid(requestedCount, orientationForGrid);
      let gridRows = Math.max(1, Number(quickPhotoMontageDraft.gridRows || baseGrid.rows || 1));
      let gridCols = Math.max(1, Number(quickPhotoMontageDraft.gridCols || baseGrid.cols || 1));
      let gridMask = Array.isArray(quickPhotoMontageDraft.gridMask)
        ? [...quickPhotoMontageDraft.gridMask]
        : buildDefaultMask(gridRows, gridCols, requestedCount);
      if (gridRows * gridCols !== gridMask.length) {
        gridMask = normalizeMask(gridMask, gridRows, gridCols, requestedCount);
      }
      let checkedCount = gridMask.filter(Boolean).length || requestedCount;
      if (checkedCount <= 0) checkedCount = 1;
      quickPhotoMontageDraft.gridRows = gridRows;
      quickPhotoMontageDraft.gridCols = gridCols;
      quickPhotoMontageDraft.gridMask = [...gridMask];
      quickPhotoMontageDraft.panelCountManual = String(checkedCount);
      panelInput.value = String(checkedCount);

      const orientationWrap = document.createElement("div");
      orientationWrap.className = "dp-action-row";
      orientationWrap.style.gap = "8px";
      orientationWrap.style.alignItems = "center";

      const orientationLabel = document.createElement("strong");
      orientationLabel.textContent = "Orientation";
      orientationWrap.appendChild(orientationLabel);

      const portraitBtn = document.createElement("button");
      portraitBtn.type = "button";
      portraitBtn.className = String(quickPhotoMontageDraft.panelOrientation || "portrait") === "portrait" ? "primary-action" : "secondary-action";
      portraitBtn.textContent = "Portrait";
      portraitBtn.addEventListener("click", () => {
        quickPhotoMontageDraft.panelOrientation = "portrait";
        render();
      });
      orientationWrap.appendChild(portraitBtn);

      const landscapeBtn = document.createElement("button");
      landscapeBtn.type = "button";
      landscapeBtn.className = String(quickPhotoMontageDraft.panelOrientation || "portrait") === "landscape" ? "primary-action" : "secondary-action";
      landscapeBtn.textContent = "Paysage";
      landscapeBtn.addEventListener("click", () => {
        quickPhotoMontageDraft.panelOrientation = "landscape";
        render();
      });
      orientationWrap.appendChild(landscapeBtn);

      const orientationPreview = document.createElement("div");
      orientationPreview.style.display = "inline-flex";
      orientationPreview.style.alignItems = "center";
      orientationPreview.style.gap = "6px";
      const previewPanel = document.createElement("span");
      previewPanel.style.display = "inline-block";
      previewPanel.style.border = "2px solid #374151";
      previewPanel.style.borderRadius = "3px";
      previewPanel.style.background = "#111827";
      previewPanel.style.width = String(String(quickPhotoMontageDraft.panelOrientation || "portrait") === "landscape" ? 26 : 14) + "px";
      previewPanel.style.height = String(String(quickPhotoMontageDraft.panelOrientation || "portrait") === "landscape" ? 14 : 26) + "px";
      const previewLabel = document.createElement("small");
      previewLabel.textContent = String(quickPhotoMontageDraft.panelOrientation || "portrait") === "landscape"
        ? "aperçu: horizontal"
        : "aperçu: vertical";
      orientationPreview.appendChild(previewPanel);
      orientationPreview.appendChild(previewLabel);
      orientationWrap.appendChild(orientationPreview);

      const layoutScaleX = Math.max(0.5, Math.min(2, Number(quickPhotoMontageDraft.layoutScaleX || 1)));
      const layoutScaleY = Math.max(0.5, Math.min(2, Number(quickPhotoMontageDraft.layoutScaleY || 1)));
      const fillX = Math.max(0.5, Math.min(1.4, Number(quickPhotoMontageDraft.panelFillX || 1)));
      const fillY = Math.max(0.5, Math.min(1.4, Number(quickPhotoMontageDraft.panelFillY || 1)));

      const gridControls = document.createElement("div");
      gridControls.className = "dp-action-row";
      gridControls.style.gap = "6px";
      gridControls.style.alignItems = "center";

      const rowsLabel = document.createElement("small");
      rowsLabel.textContent = "Lignes";
      gridControls.appendChild(rowsLabel);
      const rowsInput = document.createElement("input");
      rowsInput.type = "number";
      rowsInput.min = "1";
      rowsInput.step = "1";
      rowsInput.value = String(gridRows);
      rowsInput.style.width = "72px";
      rowsInput.addEventListener("input", () => {
        const nextRows = Math.max(1, Number(rowsInput.value || 1));
        quickPhotoMontageDraft.gridRows = nextRows;
        quickPhotoMontageDraft.gridMask = null;
        render();
      });
      gridControls.appendChild(rowsInput);

      const colsLabel = document.createElement("small");
      colsLabel.textContent = "Colonnes";
      gridControls.appendChild(colsLabel);
      const colsInput = document.createElement("input");
      colsInput.type = "number";
      colsInput.min = "1";
      colsInput.step = "1";
      colsInput.value = String(gridCols);
      colsInput.style.width = "72px";
      colsInput.addEventListener("input", () => {
        const nextCols = Math.max(1, Number(colsInput.value || 1));
        quickPhotoMontageDraft.gridCols = nextCols;
        quickPhotoMontageDraft.gridMask = null;
        render();
      });
      gridControls.appendChild(colsInput);

      const gridOpenBtn = document.createElement("button");
      gridOpenBtn.type = "button";
      gridOpenBtn.className = "secondary-action";
      gridOpenBtn.textContent = quickPhotoMontageDraft.gridPickerOpen ? "MASQUER GRILLE" : "GRILLE PANNEAUX";
      gridOpenBtn.addEventListener("click", () => {
        quickPhotoMontageDraft.gridPickerOpen = true;
        render();
      });
      gridControls.appendChild(gridOpenBtn);

      const showGridPicker = quickPhotoMontageDraft.gridPickerOpen !== false;
      if (showGridPicker) {
        const closeGridBtn = document.createElement("button");
        closeGridBtn.type = "button";
        closeGridBtn.className = "secondary-action";
        closeGridBtn.textContent = "FERMER GRILLE";
        closeGridBtn.addEventListener("click", () => {
          quickPhotoMontageDraft.gridPickerOpen = false;
          render();
        });
        gridControls.appendChild(closeGridBtn);
      }

      const validateBtn = document.createElement("button");
      validateBtn.type = "button";
      validateBtn.className = "secondary-action";
      validateBtn.textContent = "VALIDER LE PHOTOMONTAGE";
      validateBtn.addEventListener("click", () => {
        if (!quickMontage) return;
        quickMontage.validate();
        quickPhotoMontageDraft.montageState = quickMontage.getState ? quickMontage.getState() : quickPhotoMontageDraft.montageState;
        quickPhotoMontageDraft.mode = "editor";
        render();
      });
      gridControls.appendChild(validateBtn);

      const saveBtn = document.createElement("button");
      saveBtn.type = "button";
      saveBtn.className = "primary-action";
      saveBtn.textContent = "ENREGISTRER LE PHOTOMONTAGE";
      saveBtn.addEventListener("click", () => {
        if (!quickMontage) return;
        quickMontage.validate();
        const editableState = quickMontage.getState ? quickMontage.getState() : null;
        quickPhotoMontageDraft.montageState = editableState || quickPhotoMontageDraft.montageState;
        const cleanImage = quickMontage.exportClean ? quickMontage.exportClean() : "";
        const targetProjectId = String(getSelectedDossier()?.projectId || quickProjectId || "").trim();
        const payload = {
          mode: "idle",
          imageDataUrl: quickPhotoMontageDraft.imageDataUrl,
          imageMimeType: quickPhotoMontageDraft.imageMimeType,
          imageName: quickPhotoMontageDraft.imageName,
          panelCountManual: String(panelInput.value || quickPhotoMontageDraft.panelCountManual || ""),
          gridRows: Number(gridRows || 0),
          gridCols: Number(gridCols || 0),
          gridMask: Array.isArray(gridMask) ? [...gridMask] : null,
          layoutScaleX: Number(layoutScaleX || 1),
          layoutScaleY: Number(layoutScaleY || 1),
          panelFillX: Number(fillX || 1),
          panelFillY: Number(fillY || 1),
          panelOrientation: String(quickPhotoMontageDraft.panelOrientation || "portrait"),
          panelCountSource: panelFromStudy > 0 ? "study" : "manual",
          montageState: editableState,
          finalDataUrl: cleanImage || quickPhotoMontageDraft.finalDataUrl || "",
          savedAt: new Date().toISOString(),
          linkedProjectId: targetProjectId
        };
        saveQuickMontage(payload, targetProjectId);

        const dossier = getSelectedDossier();
        if (dossier && payload.finalDataUrl) {
          dossier.dp6PhotoMontage = {
            dataUrl: payload.finalDataUrl,
            source: "photomontage",
            distanceType: "insertion",
            category: "photoInsertion",
            panelCount: Number(panelInput.value || fallbackCount || 0),
            orientation: String(quickPhotoMontageDraft.panelOrientation || "portrait"),
            roofZones: Array.isArray(payload.montageState?.roofZones) ? payload.montageState.roofZones : [],
            validated: true,
            savedAt: payload.savedAt,
            origin: "quick-photomontage"
          };
          dossier.dp6Montages = Array.isArray(dossier.dp6Montages) ? dossier.dp6Montages : [];
          const quickEntry = {
            ...dossier.dp6PhotoMontage,
            montageId: "quick-photomontage",
            label: "Photomontage rapide",
            montageIndex: 1
          };
          const existingIdx = dossier.dp6Montages.findIndex((entry) => entry?.montageId === "quick-photomontage");
          if (existingIdx >= 0) dossier.dp6Montages[existingIdx] = quickEntry;
          else dossier.dp6Montages.unshift(quickEntry);
          dossier.photos = Array.isArray(dossier.photos) ? dossier.photos : [];
          const pIdx = dossier.photos.findIndex((photo) => String(photo?.category || "") === "photoInsertion" && String(photo?.origin || "") === "quick-photomontage");
          const photoPayload = { ...quickEntry, origin: "quick-photomontage" };
          if (pIdx >= 0) dossier.photos[pIdx] = photoPayload;
          else dossier.photos.push(photoPayload);
          if (dossier.installationSnapshot) {
            dossier.installationSnapshot.photos = dossier.photos;
          }
          saveAndRefreshDossiers(dossier);
        }

        downloadDataUrl(
          payload.finalDataUrl,
          `${safeText(dossier?.reference || targetProjectId || "photomontage", "photomontage")}.jpg`
        );

        quickPhotoMontageDraft = {
          ...quickPhotoMontageDraft,
          ...payload,
          mode: "editor"
        };
        state.error = "Photomontage enregistré";
        render();
      });
      gridControls.appendChild(saveBtn);

      const resetEditorBtn = document.createElement("button");
      resetEditorBtn.type = "button";
      resetEditorBtn.className = "secondary-action";
      resetEditorBtn.textContent = "RÉINITIALISER";
      resetEditorBtn.addEventListener("click", () => {
        const ok = confirm("Réinitialiser le photomontage et repartir de zéro ?");
        if (!ok) return;
        resetQuickPhotoMontage(quickProjectId);
      });
      gridControls.appendChild(resetEditorBtn);

      panelRow.appendChild(gridControls);

      if (showGridPicker) {
        const gridPicker = document.createElement("div");
        gridPicker.style.display = "grid";
        gridPicker.style.gridTemplateColumns = `repeat(${Math.max(1, gridCols)}, 24px)`;
        gridPicker.style.gap = "4px";
        gridPicker.style.padding = "6px";
        gridPicker.style.border = "1px solid #d1d5db";
        gridPicker.style.borderRadius = "6px";
        for (let i = 0; i < gridMask.length; i++) {
          const cell = document.createElement("button");
          cell.type = "button";
          cell.style.width = "24px";
          cell.style.height = "24px";
          cell.style.border = "1px solid #9ca3af";
          cell.style.borderRadius = "4px";
          cell.style.background = gridMask[i] ? "#2563eb" : "#f3f4f6";
          cell.title = `Panneau ${i + 1}`;
          cell.addEventListener("click", () => {
            const next = Array.isArray(quickPhotoMontageDraft.gridMask)
              ? [...quickPhotoMontageDraft.gridMask]
              : normalizeMask(null, gridRows, gridCols, checkedCount);
            next[i] = !next[i];
            if (!next.some(Boolean)) next[i] = true;
            quickPhotoMontageDraft.gridMask = next;
            quickPhotoMontageDraft.panelCountManual = String(next.filter(Boolean).length);
            render();
          });
          gridPicker.appendChild(cell);
        }
        editorWrap.appendChild(gridPicker);
      }

      panelRow.appendChild(orientationWrap);
      editorWrap.appendChild(panelRow);

      const mountNode = document.createElement("div");
      mountNode.className = "dp-quick-montage-canvas";
      editorWrap.appendChild(mountNode);

      const toolbar = document.createElement("div");
      toolbar.className = "dp-action-row";
      editorWrap.appendChild(toolbar);

      const quickSourceCount = Number(quickPhotoMontageDraft.panelCountManual || 0);
      const fallbackCount = quickSourceCount > 0 ? quickSourceCount : 12;
      const orientation = String(quickPhotoMontageDraft.panelOrientation || "portrait");
      const isLandscape = orientation === "landscape";
      const panelWidthPx = (isLandscape ? 46 : 24) * layoutScaleX;
      const panelHeightPx = (isLandscape ? 24 : 46) * layoutScaleY;
      const activeCols = Math.max(1, Number(gridCols || 1));
      const activeRows = Math.max(1, Number(gridRows || 1));
      const quickGrid = { cols: activeCols, rows: activeRows };
      const quickPanelLayout = {
        panelCount: fallbackCount,
        cols: quickGrid.cols,
        rows: quickGrid.rows,
        panelWidthPx,
        panelHeightPx,
        gapPx: 0,
        panelMask: Array.isArray(gridMask) ? [...gridMask] : null,
        layoutScaleX,
        layoutScaleY,
        fillX,
        fillY,
        source: panelFromStudy > 0 ? "study" : "manual",
        orientation
      };

      const gridHint = document.createElement("small");
      gridHint.textContent = `Disposition active : ${quickGrid.rows} lignes x ${quickGrid.cols} panneaux`;
      panelRow.appendChild(gridHint);

      const restoredState = quickPhotoMontageDraft.montageState
        ? JSON.parse(JSON.stringify(quickPhotoMontageDraft.montageState))
        : null;
      if (restoredState?.roofZones?.length) {
        restoredState.roofZones = restoredState.roofZones.map((zone) => {
          const zoneCount = Number(zone?.panelCount || 0);
          const legacyLayout = zone?.panelLayout || {};
          const currentLayout = zone?.panelLayoutOverride || legacyLayout;
          return {
            ...zone,
            panelCount: fallbackCount,
            panelLayoutOverride: {
              ...currentLayout,
              panelCount: fallbackCount,
              cols: quickGrid.cols,
              rows: quickGrid.rows,
              panelWidthPx,
              panelHeightPx,
              gapPx: 0,
              panelMask: Array.isArray(gridMask) ? [...gridMask] : null,
              layoutScaleX,
              layoutScaleY,
              fillX,
              fillY,
              orientation
            },
            // Conserve trace de l'ancienne valeur pour debug visuel si besoin.
            previousPanelCount: zoneCount > 0 ? zoneCount : undefined
          };
        });
      }

      const quickMontage = dpSvModule?.createDpPhotoMontage
        ? dpSvModule.createDpPhotoMontage(
            mountNode,
            quickPhotoMontageDraft.imageDataUrl,
            quickPanelLayout,
            {
              onSave: (dataUrl) => {
                quickPhotoMontageDraft.finalDataUrl = String(dataUrl || "");
                quickPhotoMontageDraft.savedAt = new Date().toISOString();
              }
            },
            restoredState || null
          )
        : null;

      const zoomInBtn = document.createElement("button");
      zoomInBtn.type = "button";
      zoomInBtn.className = "secondary-action";
      zoomInBtn.textContent = "+";
      zoomInBtn.addEventListener("click", () => quickMontage?.zoomIn?.());
      toolbar.appendChild(zoomInBtn);

      const zoomOutBtn = document.createElement("button");
      zoomOutBtn.type = "button";
      zoomOutBtn.className = "secondary-action";
      zoomOutBtn.textContent = "-";
      zoomOutBtn.addEventListener("click", () => quickMontage?.zoomOut?.());
      toolbar.appendChild(zoomOutBtn);

      const fitBtn = document.createElement("button");
      fitBtn.type = "button";
      fitBtn.className = "secondary-action";
      fitBtn.textContent = "AJUSTER À L'ÉCRAN";
      fitBtn.addEventListener("click", () => quickMontage?.fitToScreen?.());
      toolbar.appendChild(fitBtn);

      const backBtn = document.createElement("button");
      backBtn.type = "button";
      backBtn.className = "secondary-action";
      backBtn.textContent = "RETOUR DP";
      backBtn.addEventListener("click", () => {
        quickPhotoMontageDraft.mode = "idle";
        render();
      });
      toolbar.appendChild(backBtn);

      quickCard.appendChild(editorWrap);
    }

    shell.appendChild(quickCard);

    const body = document.createElement("div");
    body.className = "dp-mairie-body";

    const mainSection = document.createElement("section");
    mainSection.className = "dp-mairie-list";

    if (state.wizardOpen) {
      renderWizard(mainSection);

      // Barre d'actions du bas du wizard : Fermer + Réinitialiser + Supprimer
      const wizardFooter = document.createElement("div");
      wizardFooter.style.cssText = "display:flex;gap:10px;flex-wrap:wrap;margin-top:16px;padding-top:12px;border-top:1px solid #e0e0e0;";

      const closeWizard = document.createElement("button");
      closeWizard.type = "button";
      closeWizard.className = "secondary-action";
      closeWizard.textContent = "← Retour à la liste";
      closeWizard.addEventListener("click", () => {
        state.wizardOpen = false;
        render();
      });

      const resetWizard = document.createElement("button");
      resetWizard.type = "button";
      resetWizard.className = "secondary-action";
      resetWizard.style.cssText = "color:#e65100;border-color:#ffb74d;";
      resetWizard.textContent = "🔄 Réinitialiser ce dossier";
      resetWizard.title = "Efface toutes les données DP (photos, CERFA, documents générés) et remet à zéro. L'identifiant client est conservé.";
      resetWizard.addEventListener("click", () => {
        const current = getSelectedDossier();
        if (!current) return;
        if (!confirm(`Réinitialiser le dossier "${current.reference || current.projectId}" ?\nToutes les données DP seront effacées (photos, CERFA, documents générés).\nL'identifiant client et le devis sont conservés.`)) return;
        resetDossierContent(current);
        render();
      });

      const deleteWizard = document.createElement("button");
      deleteWizard.type = "button";
      deleteWizard.className = "secondary-action";
      deleteWizard.style.cssText = "color:#c62828;border-color:#e57373;margin-left:auto;";
      deleteWizard.textContent = "🗑 Supprimer définitivement";
      deleteWizard.title = "Supprime le dossier DP complètement. Action irréversible.";
      deleteWizard.addEventListener("click", () => {
        const current = getSelectedDossier();
        if (!current) return;
        if (!confirm(`Supprimer définitivement le dossier "${current.reference || current.projectId}" ?\nCette action est irréversible.`)) return;
        deleteDossier(current.projectId);
        state.selectedDossierId = null;
        state.wizardOpen = false;
        render();
      });

      wizardFooter.appendChild(closeWizard);
      wizardFooter.appendChild(resetWizard);
      wizardFooter.appendChild(deleteWizard);
      mainSection.appendChild(wizardFooter);

      body.appendChild(mainSection);
      shell.appendChild(body);
      renderMissingDataEditorModal(shell);
      clearElement(pageRoot);
      pageRoot.appendChild(shell);
      return;
    }

    const listHeader = document.createElement("div");
    listHeader.className = "dp-list-header";
    const listTitle = document.createElement("h3");
    listTitle.textContent = state.showArchives ? "Archives" : "DP enregistrées";
    listHeader.appendChild(listTitle);
    const search = document.createElement("input");
    search.type = "search";
    search.placeholder = state.showArchives
      ? "Rechercher client, référence DP, devis, adresse, date"
      : "Rechercher client, référence DP, devis ou adresse";
    search.value = state.showArchives ? state.archiveSearch : state.search;
    search.addEventListener("input", () => {
      if (state.showArchives) {
        state.archiveSearch = search.value;
      } else {
        state.search = search.value;
      }
      render();
    });
    listHeader.appendChild(search);
    mainSection.appendChild(listHeader);

    const storedRows = loadStoredProjects();
    const filteredRows = storedRows.filter((dossier) => {
      const isArchived = isArchivedStatus(dossier.status);
      if (state.showArchives && !isArchived) return false;
      if (!state.showArchives && isArchived) return false;
      const query = normalizeText(state.showArchives ? state.archiveSearch : state.search);
      if (!query) return true;
      return normalizeText([
        dossier.reference,
        dossier.clientSnapshot?.fullName,
        dossier.clientSnapshot?.address,
        dossier.quoteSnapshot?.reference,
        dossier.updatedAt,
        dossier.finalizedAt
      ].join(" ")).includes(query);
    });

    if (state.loading) {
      mainSection.appendChild(makeCard("Chargement", "Récupération des dossiers DP...", "info"));
      body.appendChild(mainSection);
      shell.appendChild(body);
      renderMissingDataEditorModal(shell);
      clearElement(pageRoot);
      pageRoot.appendChild(shell);
      return;
    }

    const table = document.createElement("table");
    table.className = "dp-mairie-table";
    table.innerHTML = state.showArchives
      ? `
        <thead>
          <tr>
            <th>Référence</th>
            <th>Client</th>
            <th>Adresse</th>
            <th>Devis</th>
            <th>Date finalisation</th>
            <th>Date archivage</th>
            <th>Statut</th>
            <th>Actions</th>
          </tr>
        </thead>`
      : `
        <thead>
          <tr>
            <th>Référence</th>
            <th>Client</th>
            <th>Adresse chantier</th>
            <th>Devis</th>
            <th>Date</th>
            <th>Statut</th>
            <th>Version</th>
            <th>Actions</th>
          </tr>
        </thead>`;

    const tbody = document.createElement("tbody");
    filteredRows.sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""))).forEach((dossier) => {
      const tr = document.createElement("tr");
      const clientCellText = optionalText(dossier?.clientSnapshot?.fullName)
        || optionalText(dossier?.clientSnapshot?.name)
        || [dossier?.clientSnapshot?.firstName, dossier?.clientSnapshot?.lastName].filter(Boolean).join(" ")
        || "-";
      const chantierCellText = optionalText(dossier?.quoteSnapshot?.address)
        || optionalText(dossier?.dpGeoContext?.siteAddress)
        || optionalText(dossier?.clientSnapshot?.address)
        || "-";
      const prepState = dossier?.predictivePreparation || null;
      const prepLabel = prepState?.dossierReady === true
        ? "Dossier DP pret"
        : (String(prepState?.status || "").toUpperCase() === "RUNNING"
            ? "Preparation en cours..."
            : safeText(prepState?.message, "Preparation en cours..."));
      if (state.showArchives) {
        tr.innerHTML = `
          <td>${safeText(dossier.reference, "-")}</td>
          <td>${safeText(clientCellText, "-")}</td>
          <td>${safeText(chantierCellText, "-")}</td>
          <td>${safeText(dossier.quoteSnapshot?.reference, "-")}</td>
          <td>${formatDateFr(dossier.finalizedAt)}</td>
          <td>${formatDateFr(dossier.archivedAt)}</td>
          <td>${getStatusLabel(dossier.status)}</td>
          <td></td>
        `;
      } else {
        tr.innerHTML = `
          <td>${safeText(dossier.reference, "-")}</td>
          <td>${safeText(clientCellText, "-")}</td>
          <td>${safeText(chantierCellText, "-")}</td>
          <td>${safeText(dossier.quoteSnapshot?.reference, "-")}</td>
          <td>${formatDateFr(dossier.updatedAt)}</td>
          <td>${getStatusLabel(dossier.status)}<br><small>${prepLabel}</small></td>
          <td>V${safeText(dossier.currentVersion, 1)}</td>
          <td></td>
        `;
      }
      const actionsCell = tr.lastElementChild;
      const actionsWrap = document.createElement("div");
      actionsWrap.className = "dp-action-row";

      const open = document.createElement("button");
      open.type = "button";
      open.className = "secondary-action";
      open.textContent = "Ouvrir";
      open.addEventListener("click", () => {
        state.selectedDossierId = dossier.projectId;
        state.wizardOpen = true;
        state.wizardStep = 3;
        scheduleProactivePreparation(dossier, "open-dossier");
        // Lancer le pipeline autonome en arrière-plan dès l'ouverture.
        window.setTimeout(() => {
          runAutonomousDpPipeline(dossier, { trigger: "open-dossier", silentAssist: true }).catch(() => {});
        }, 800);
        render();
      });
      actionsWrap.appendChild(open);

      if (state.showArchives) {
        const download = document.createElement("button");
        download.type = "button";
        download.className = "secondary-action";
        download.textContent = "Télécharger";
        download.addEventListener("click", () => {
          const pdfPayload = dossier.generated?.pdfMairieCompletBase64 || dossier.generated?.cerfaPdfBase64;
          if (pdfPayload) {
            downloadFromBase64(pdfPayload, `${safeText(dossier.reference, "dp")}_archive.pdf`, "application/pdf");
            return;
          }
          downloadFromBase64(dossier.generated?.archiveZipBase64 || dossier.generated?.zipBase64, `${safeText(dossier.reference, "dp")}_archive.zip`, "application/zip");
        });

        const restore = document.createElement("button");
        restore.type = "button";
        restore.className = "secondary-action";
        restore.textContent = "Restaurer";
        restore.addEventListener("click", () => {
          restoreDossier(dossier);
          render();
        });

        const delArchived = document.createElement("button");
        delArchived.type = "button";
        delArchived.className = "secondary-action";
        delArchived.style.cssText = "color:#c62828;border-color:#e57373;";
        delArchived.textContent = "Supprimer";
        delArchived.addEventListener("click", () => {
          if (!confirm(`Supprimer définitivement l'archive "${dossier.reference || dossier.projectId}" ?\nCette action est irréversible.`)) return;
          deleteDossier(dossier.projectId);
          render();
        });

        actionsWrap.appendChild(download);
        actionsWrap.appendChild(restore);
        actionsWrap.appendChild(delArchived);
      } else {
        const download = document.createElement("button");
        download.type = "button";
        download.className = "secondary-action";
        download.textContent = "Télécharger";
        download.addEventListener("click", () => {
          downloadFromBase64(dossier.generated?.pdfMairieCompletBase64 || dossier.generated?.cerfaPdfBase64, `${safeText(dossier.reference, "dp")}.pdf`, "application/pdf");
        });

        const archive = document.createElement("button");
        archive.type = "button";
        archive.className = "secondary-action";
        archive.textContent = "Archiver";
        archive.addEventListener("click", () => {
          archiveDossier(dossier);
          render();
        });

        const del = document.createElement("button");
        del.type = "button";
        del.className = "secondary-action";
        del.style.cssText = "color:#c62828;border-color:#e57373;";
        del.textContent = "Supprimer";
        del.addEventListener("click", () => {
          if (!confirm(`Supprimer définitivement le dossier DP "${dossier.reference || dossier.projectId}" ?\nCette action est irréversible.`)) return;
          deleteDossier(dossier.projectId);
          if (state.selectedDossierId === dossier.projectId) {
            state.selectedDossierId = null;
            state.wizardOpen = false;
          }
          render();
        });

        actionsWrap.appendChild(download);
        actionsWrap.appendChild(archive);
        actionsWrap.appendChild(del);
      }

      actionsCell.appendChild(actionsWrap);
      tbody.appendChild(tr);
    });

    table.appendChild(tbody);
    if (!filteredRows.length) {
      mainSection.appendChild(
        makeCard(
          state.showArchives ? "Archives" : "Dossiers DP",
          state.showArchives ? "Aucun dossier archivé pour le moment." : "Aucun dossier enregistré pour le moment.",
          "info"
        )
      );
    } else {
      mainSection.appendChild(table);
    }
    body.appendChild(mainSection);
    shell.appendChild(body);

    renderMissingDataEditorModal(shell);

    clearElement(pageRoot);
    pageRoot.appendChild(shell);
  }

  return {
    mount() {
      // Les medias vivent en IndexedDB: le cache doit etre pret avant toute lecture d'etat DP.
      primeDpMediaCacheV1()
        .catch(() => {})
        .finally(() => {
          state.dossiers = loadStoredProjects();
          loadClients();
        });
    },
    refresh() {
      loadClients();
    },
    setFilter(filter) {
      state.filter = filter;
      render();
    },
    selectProjectById(projectId) {
      const stored = getStoredProject(projectId);
      if (stored) {
        state.selectedDossierId = stored.projectId;
        state.wizardOpen = false;
        state.activeTab = "information";
        scheduleProactivePreparation(stored, "select-project");
        render();
      }
    },
    openSelectedProject() {
      openClient();
    },
    async preselectQuoteSelection(selection) {
      return preselectQuoteSelection(selection);
    },
    async applyLayoutValidationResult(payload) {
      return applyLayoutValidationResult(payload);
    }
  };
}
