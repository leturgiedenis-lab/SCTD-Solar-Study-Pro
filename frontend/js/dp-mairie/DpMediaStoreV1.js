/**
 * DpMediaStoreV1.js
 * Stockage des médias DP Mairie (photos, captures Street View, photomontages, PDF générés)
 * dans IndexedDB, et sérialisation allégée de l'état DP vers localStorage.
 *
 * localStorage ne contient plus que des références { __dpMediaRef } : plus de Base64.
 */

const DB_NAME = "sctd-dp-media-v1";
const DB_VERSION = 1;
const STORE_NAME = "media";
const EXTERNALIZE_MIN_BYTES = 1024;

// Cache mémoire id -> payload original (dataUrl ou base64 brut) pour permettre des lectures synchrones.
const mediaCache = new Map();
let dbPromise = null;
let cachePrimed = false;

export const DP_MEDIA_TYPES = Object.freeze({
  HOUSE_PHOTO: "house_photo",
  STREETVIEW_NEAR: "streetview_near",
  STREETVIEW_FAR: "streetview_far",
  PHOTOMONTAGE: "photomontage",
  LAYOUT_CAPTURE: "layout_capture",
  GENERATED_PIECE: "generated_piece",
  GENERATED_DOCUMENT: "generated_document",
  GENERATED_ARCHIVE: "generated_archive",
  OTHER: "other"
});

function hasIndexedDb() {
  return typeof indexedDB !== "undefined" && indexedDB !== null;
}

function openDb() {
  if (!hasIndexedDb()) {
    return Promise.reject(new Error("IndexedDB indisponible"));
  }
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("projectId", "projectId", { unique: false });
        store.createIndex("type", "type", { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Ouverture IndexedDB impossible"));
  });
  return dbPromise;
}

function runTransaction(mode, handler) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, mode);
    const store = tx.objectStore(STORE_NAME);
    let result;
    try {
      result = handler(store);
    } catch (error) {
      reject(error);
      return;
    }
    tx.oncomplete = () => {
      const isHolder = result && typeof result === "object" && Object.prototype.hasOwnProperty.call(result, "__requestValue");
      resolve(isHolder ? result.__requestValue : result);
    };
    tx.onerror = () => reject(tx.error || new Error("Transaction IndexedDB en echec"));
    tx.onabort = () => reject(tx.error || new Error("Transaction IndexedDB annulee"));
  }));
}

function requestValue(request) {
  const holder = { __requestValue: undefined };
  request.onsuccess = () => { holder.__requestValue = request.result; };
  return holder;
}

export function isDpMediaRef(value) {
  return Boolean(value && typeof value === "object" && typeof value.__dpMediaRef === "string" && value.__dpMediaRef);
}

function createMediaId(projectId, type) {
  const pid = String(projectId || "unknown").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);
  const random = Math.random().toString(36).slice(2, 10);
  return `dpm_${pid}_${String(type || "other")}_${Date.now().toString(36)}_${random}`;
}

function parseDataUrlMime(value) {
  const match = /^data:([^;,]+)[;,]/.exec(String(value || ""));
  return match ? match[1] : "application/octet-stream";
}

function base64ToBlob(base64, mimeType) {
  const clean = String(base64 || "").replace(/\s/g, "");
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new Blob([bytes], { type: mimeType || "application/octet-stream" });
}

export function dataUrlToBlob(dataUrl) {
  const payload = String(dataUrl || "");
  const commaIndex = payload.indexOf(",");
  if (!payload.startsWith("data:") || commaIndex === -1) {
    return null;
  }
  return base64ToBlob(payload.slice(commaIndex + 1), parseDataUrlMime(payload));
}

export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("Lecture blob impossible"));
    reader.readAsDataURL(blob);
  });
}

/** Enregistre un media (Blob ou dataUrl) et retourne son identifiant. */
export async function saveMedia(projectId, type, blobOrDataUrl, meta = {}) {
  const isBlob = typeof Blob !== "undefined" && blobOrDataUrl instanceof Blob;
  const blob = isBlob ? blobOrDataUrl : dataUrlToBlob(blobOrDataUrl);
  if (!blob) {
    throw new Error("Media DP invalide");
  }
  const id = String(meta.id || createMediaId(projectId, type));
  const encoding = String(meta.encoding || "dataurl");
  const record = {
    id,
    projectId: String(projectId || ""),
    type: String(type || DP_MEDIA_TYPES.OTHER),
    mimeType: blob.type || String(meta.mimeType || "application/octet-stream"),
    encoding,
    bytes: blob.size,
    blob,
    createdAt: new Date().toISOString()
  };
  await runTransaction("readwrite", (store) => store.put(record));
  if (!isBlob) {
    mediaCache.set(id, String(blobOrDataUrl));
  }
  return id;
}

/** Retourne l'enregistrement complet (avec blob) d'un media. */
export async function getMedia(id) {
  const key = String(id || "");
  if (!key) return null;
  const holder = await runTransaction("readonly", (store) => requestValue(store.get(key)));
  return holder || null;
}

/** Retourne le media sous sa forme d'origine (dataUrl ou base64 brut). */
export async function getMediaPayload(id) {
  const key = String(id || "");
  if (mediaCache.has(key)) {
    return mediaCache.get(key);
  }
  const record = await getMedia(key);
  if (!record?.blob) return "";
  const dataUrl = await blobToDataUrl(record.blob);
  const payload = record.encoding === "base64" ? dataUrl.slice(dataUrl.indexOf(",") + 1) : dataUrl;
  mediaCache.set(key, payload);
  return payload;
}

export async function deleteMedia(id) {
  const key = String(id || "");
  if (!key) return;
  mediaCache.delete(key);
  await runTransaction("readwrite", (store) => store.delete(key));
}

export async function listProjectMedia(projectId) {
  const pid = String(projectId || "");
  const holder = await runTransaction("readonly", (store) => requestValue(store.index("projectId").getAll(pid)));
  const rows = Array.isArray(holder) ? holder : [];
  return rows.map(({ blob, ...rest }) => ({ ...rest, bytes: blob?.size ?? rest.bytes ?? 0 }));
}

export async function deleteProjectMedia(projectId) {
  const rows = await listProjectMedia(projectId);
  await Promise.all(rows.map((row) => deleteMedia(row.id)));
  return rows.length;
}

/** Charge tous les medias en cache memoire pour permettre des lectures synchrones. */
export async function primeDpMediaCacheV1() {
  if (cachePrimed || !hasIndexedDb()) return cachePrimed;
  const holder = await runTransaction("readonly", (store) => requestValue(store.getAll())).catch(() => null);
  const rows = Array.isArray(holder) ? holder : [];
  await Promise.all(rows.map(async (row) => {
    if (!row?.blob || mediaCache.has(row.id)) return;
    const dataUrl = await blobToDataUrl(row.blob).catch(() => "");
    if (!dataUrl) return;
    mediaCache.set(row.id, row.encoding === "base64" ? dataUrl.slice(dataUrl.indexOf(",") + 1) : dataUrl);
  }));
  cachePrimed = true;
  return true;
}

// Toute propriete se terminant par "Base64" transporte un fichier encode.
const BASE64_FILE_KEY_PATTERN = /base64$/i;
const BASE64_MIME_BY_KIND = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
  zip: "application/zip",
  archive: "application/zip",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
};
// Signatures Base64 de debut de fichier, utilisees quand le nom ne renseigne pas le type.
const BASE64_MAGIC_MIME = [
  ["JVBERi", "application/pdf"],
  ["UEsDB", "application/zip"],
  ["iVBORw", "image/png"],
  ["/9j/", "image/jpeg"],
  ["R0lGOD", "image/gif"],
  ["UklGR", "image/webp"]
];

function resolveBase64FileMime(key, value) {
  const normalizedKey = String(key || "").toLowerCase();
  for (const kind of Object.keys(BASE64_MIME_BY_KIND)) {
    if (normalizedKey.includes(kind)) {
      return BASE64_MIME_BY_KIND[kind];
    }
  }
  const head = String(value || "").slice(0, 12);
  for (const [magic, mimeType] of BASE64_MAGIC_MIME) {
    if (head.startsWith(magic)) {
      return mimeType;
    }
  }
  return "application/octet-stream";
}

function looksLikeBase64(value) {
  return /^[A-Za-z0-9+/=\s]+$/.test(String(value || "").slice(0, 160));
}

function shouldExternalize(key, value) {
  if (typeof value !== "string" || value.length < EXTERNALIZE_MIN_BYTES) {
    return null;
  }
  if (value.startsWith("data:")) {
    return { encoding: "dataurl", mimeType: parseDataUrlMime(value) };
  }
  if (BASE64_FILE_KEY_PATTERN.test(String(key || "")) && looksLikeBase64(value)) {
    return { encoding: "base64", mimeType: resolveBase64FileMime(key, value) };
  }
  return null;
}

function inferMediaType(key, path) {
  const blob = `${path}.${key}`.toLowerCase();
  if (blob.includes("zip") || blob.includes("archive")) return DP_MEDIA_TYPES.GENERATED_ARCHIVE;
  if (blob.includes("pdfmairie") || blob.includes("cerfa")) return DP_MEDIA_TYPES.GENERATED_DOCUMENT;
  if (blob.includes("montage")) return DP_MEDIA_TYPES.PHOTOMONTAGE;
  if (blob.includes("near") || blob.includes("proche")) return DP_MEDIA_TYPES.STREETVIEW_NEAR;
  if (blob.includes("far") || blob.includes("lointaine")) return DP_MEDIA_TYPES.STREETVIEW_FAR;
  if (blob.includes("layoutcapture") || blob.includes("calepinage")) return DP_MEDIA_TYPES.LAYOUT_CAPTURE;
  if (blob.includes("base64") || blob.includes("dppiecesstatus") || blob.includes("visualdelivery")) return DP_MEDIA_TYPES.GENERATED_PIECE;
  if (blob.includes("photo")) return DP_MEDIA_TYPES.HOUSE_PHOTO;
  return DP_MEDIA_TYPES.OTHER;
}

/**
 * Remplace toute charge Base64 par une reference media.
 * Le blob est ecrit en IndexedDB de maniere asynchrone; le cache memoire reste immediatement lisible.
 */
export function dehydrateDpMediaV1(value, projectId, key = "", path = "") {
  if (Array.isArray(value)) {
    return value.map((entry, index) => dehydrateDpMediaV1(entry, projectId, String(index), `${path}.${key}`));
  }
  if (value && typeof value === "object") {
    if (isDpMediaRef(value)) return value;
    const next = {};
    Object.entries(value).forEach(([childKey, childValue]) => {
      next[childKey] = dehydrateDpMediaV1(childValue, projectId, childKey, `${path}.${key}`);
    });
    return next;
  }
  const descriptor = shouldExternalize(key, value);
  if (!descriptor) return value;

  const type = inferMediaType(key, path);
  const id = createMediaId(projectId, type);
  mediaCache.set(id, value);
  const blob = descriptor.encoding === "base64"
    ? base64ToBlob(value, descriptor.mimeType)
    : dataUrlToBlob(value);
  if (blob) {
    saveMedia(projectId, type, blob, { id, encoding: descriptor.encoding, mimeType: descriptor.mimeType })
      .catch((error) => console.warn("[DP_MEDIA_STORE] ecriture IndexedDB impossible", error?.message || error));
  }
  return {
    __dpMediaRef: id,
    type,
    mimeType: descriptor.mimeType,
    encoding: descriptor.encoding,
    bytes: value.length
  };
}

/** Restaure les charges Base64 depuis le cache memoire. */
export function rehydrateDpMediaV1(value) {
  if (Array.isArray(value)) {
    return value.map((entry) => rehydrateDpMediaV1(entry));
  }
  if (value && typeof value === "object") {
    if (isDpMediaRef(value)) {
      return mediaCache.get(value.__dpMediaRef) ?? "";
    }
    const next = {};
    Object.entries(value).forEach(([childKey, childValue]) => {
      next[childKey] = rehydrateDpMediaV1(childValue);
    });
    return next;
  }
  return value;
}

function countBase64Payloads(value, accumulator = { count: 0, bytes: 0, refs: 0 }) {
  if (Array.isArray(value)) {
    value.forEach((entry) => countBase64Payloads(entry, accumulator));
    return accumulator;
  }
  if (value && typeof value === "object") {
    if (isDpMediaRef(value)) {
      accumulator.refs += 1;
      return accumulator;
    }
    Object.entries(value).forEach(([key, childValue]) => {
      if (typeof childValue === "string" && shouldExternalize(key, childValue)) {
        accumulator.count += 1;
        accumulator.bytes += childValue.length;
        return;
      }
      countBase64Payloads(childValue, accumulator);
    });
    return accumulator;
  }
  return accumulator;
}

function localStorageUsageBytes() {
  if (typeof window === "undefined" || !window.localStorage) return 0;
  let total = 0;
  for (let index = 0; index < window.localStorage.length; index += 1) {
    const key = window.localStorage.key(index);
    if (!key) continue;
    total += key.length + (window.localStorage.getItem(key) || "").length;
  }
  return total;
}

/** Audit de l'occupation du stockage DP pour un projet. */
export function auditDpStorageV1(projectId, storageKey) {
  if (typeof window === "undefined" || !window.localStorage) return null;
  const raw = window.localStorage.getItem(storageKey) || "";
  let parsed = null;
  try {
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    parsed = null;
  }
  const stats = parsed ? countBase64Payloads(parsed) : { count: 0, bytes: 0, refs: 0 };
  const audit = {
    projectId: String(projectId || ""),
    storageKey,
    totalBytes: raw.length,
    jsonBytes: raw.length - stats.bytes,
    imageBytes: stats.bytes,
    base64ImageCount: stats.count,
    mediaRefCount: stats.refs,
    localStorageUsage: localStorageUsageBytes()
  };
  console.info("[DP_STORAGE_AUDIT]", audit);
  return audit;
}

function purgeDisposableDpKeys() {
  if (typeof window === "undefined" || !window.localStorage) return 0;
  const removable = [];
  for (let index = 0; index < window.localStorage.length; index += 1) {
    const key = window.localStorage.key(index);
    if (!key) continue;
    if (key.startsWith("dp-mairie:cadastre:")) {
      removable.push(key);
    }
  }
  removable.forEach((key) => window.localStorage.removeItem(key));
  return removable.length;
}

/**
 * Ecriture DP sans Base64 dans localStorage, avec gestion explicite du quota.
 * Retourne l'audit post-ecriture.
 */
export function writeDpStateV1(storageKey, payload, projectId = "") {
  if (typeof window === "undefined" || !window.localStorage) return null;
  const light = dehydrateDpMediaV1(payload, projectId);
  const serialized = JSON.stringify(light);
  try {
    window.localStorage.setItem(storageKey, serialized);
  } catch (error) {
    const isQuota = error?.name === "QuotaExceededError" || error?.code === 22 || /quota/i.test(String(error?.message || ""));
    if (!isQuota) throw error;
    purgeDisposableDpKeys();
    try {
      window.localStorage.setItem(storageKey, serialized);
    } catch (retryError) {
      const quotaError = new Error("Le stockage local du dossier DP est sature. Les medias ont ete deportes, liberez de l'espace navigateur.");
      quotaError.name = "DpStorageQuotaError";
      quotaError.cause = retryError;
      throw quotaError;
    }
  }
  return light;
}

/** Lecture DP avec restauration des medias et migration unique des anciens Base64. */
export function readDpStateV1(storageKey) {
  if (typeof window === "undefined" || !window.localStorage) return null;
  const raw = window.localStorage.getItem(storageKey);
  if (!raw) return null;
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const hydrated = rehydrateDpMediaV1(parsed);
  if (countBase64Payloads(parsed).count > 0) {
    // Ancien dossier: on deporte les charges Base64 et on reecrit un etat leger.
    const projectId = String(storageKey).replace(/^dp-mairie-v1:/, "").split(":")[0];
    try {
      writeDpStateV1(storageKey, hydrated, projectId);
    } catch (error) {
      console.warn("[DP_MEDIA_STORE] migration Base64 impossible", error?.message || error);
    }
  }
  return hydrated;
}
