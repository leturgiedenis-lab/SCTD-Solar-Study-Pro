import test from "node:test";
import assert from "node:assert/strict";

function createLocalStorageMock() {
  const map = new Map();
  return {
    get length() { return map.size; },
    key(index) { return [...map.keys()][index] ?? null; },
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(key, String(value)); },
    removeItem(key) { map.delete(key); },
    clear() { map.clear(); },
    __map: map
  };
}

globalThis.window = { localStorage: createLocalStorageMock() };
globalThis.localStorage = globalThis.window.localStorage;
globalThis.atob = (value) => Buffer.from(value, "base64").toString("binary");
globalThis.btoa = (value) => Buffer.from(value, "binary").toString("base64");

const {
  auditDpStorageV1,
  dehydrateDpMediaV1,
  isDpMediaRef,
  readDpStateV1,
  rehydrateDpMediaV1,
  writeDpStateV1
} = await import("../DpMediaStoreV1.js");

const BIG_IMAGE = `data:image/jpeg;base64,${"A".repeat(4000)}`;
const BIG_PDF_BASE64 = "B".repeat(5000);
const BIG_ZIP_BASE64 = "C".repeat(9000);

function buildDossier() {
  return {
    projectId: "proj-1",
    reference: "SCTD-TEST",
    photos: [
      { category: "photoProche1", dataUrl: BIG_IMAGE, source: "streetview-integrated" },
      { category: "photoLointaine", dataUrl: BIG_IMAGE, source: "streetview-integrated" }
    ],
    dp6PhotoMontage: { dataUrl: BIG_IMAGE, panelCount: 12 },
    generated: {
      cerfaPdfBase64: BIG_PDF_BASE64,
      pdfMairieCompletBase64: BIG_PDF_BASE64,
      zipMairieBase64: BIG_ZIP_BASE64,
      visualDelivery: { dp1PdfBase64: BIG_PDF_BASE64, dp1PngBase64: BIG_PDF_BASE64 }
    },
    layoutSnapshot: { panelCount: 18, roofCount: 1 }
  };
}

test("les artefacts PDF et ZIP generes sont externalises", () => {
  const light = dehydrateDpMediaV1(buildDossier(), "proj-1");
  assert.equal(isDpMediaRef(light.generated.pdfMairieCompletBase64), true);
  assert.equal(isDpMediaRef(light.generated.zipMairieBase64), true);
  assert.equal(light.generated.pdfMairieCompletBase64.mimeType, "application/pdf");
  assert.equal(light.generated.zipMairieBase64.mimeType, "application/zip");
});

test("les artefacts PDF et ZIP sont restitues a l'identique", () => {
  const restored = rehydrateDpMediaV1(dehydrateDpMediaV1(buildDossier(), "proj-1"));
  assert.equal(restored.generated.pdfMairieCompletBase64, BIG_PDF_BASE64);
  assert.equal(restored.generated.zipMairieBase64, BIG_ZIP_BASE64);
});

test("dehydrate remplace toutes les charges Base64 par des references", () => {
  const light = dehydrateDpMediaV1(buildDossier(), "proj-1");
  assert.equal(isDpMediaRef(light.photos[0].dataUrl), true);
  assert.equal(isDpMediaRef(light.photos[1].dataUrl), true);
  assert.equal(isDpMediaRef(light.dp6PhotoMontage.dataUrl), true);
  assert.equal(isDpMediaRef(light.generated.cerfaPdfBase64), true);
  assert.equal(isDpMediaRef(light.generated.visualDelivery.dp1PdfBase64), true);
  assert.equal(light.layoutSnapshot.panelCount, 18);
});

test("rehydrate restaure les charges d'origine", () => {
  const restored = rehydrateDpMediaV1(dehydrateDpMediaV1(buildDossier(), "proj-1"));
  assert.equal(restored.photos[0].dataUrl, BIG_IMAGE);
  assert.equal(restored.dp6PhotoMontage.dataUrl, BIG_IMAGE);
  assert.equal(restored.generated.cerfaPdfBase64, BIG_PDF_BASE64);
});

test("localStorage ne contient plus aucun Base64 apres ecriture", () => {
  window.localStorage.clear();
  const key = "dp-mairie-v1:proj-1";
  writeDpStateV1(key, buildDossier(), "proj-1");

  const raw = window.localStorage.getItem(key);
  assert.equal(raw.includes("data:image/"), false);
  assert.equal(raw.includes(BIG_PDF_BASE64), false);
  assert.ok(raw.includes("__dpMediaRef"));
  assert.ok(raw.length < 4000);

  const reloaded = readDpStateV1(key);
  assert.equal(reloaded.photos[0].dataUrl, BIG_IMAGE);
  assert.equal(reloaded.generated.visualDelivery.dp1PngBase64, BIG_PDF_BASE64);
});

test("audit expose la volumetrie sans Base64 residuel", () => {
  window.localStorage.clear();
  const key = "dp-mairie-v1:proj-1";
  writeDpStateV1(key, buildDossier(), "proj-1");
  const audit = auditDpStorageV1("proj-1", key);
  assert.equal(audit.base64ImageCount, 0);
  assert.equal(audit.imageBytes, 0);
  assert.equal(audit.mediaRefCount, 8);
  assert.ok(audit.totalBytes > 0);
});

test("audit detecte les Base64 des anciens dossiers non migres", () => {
  window.localStorage.clear();
  const key = "dp-mairie-v1:legacy";
  window.localStorage.setItem(key, JSON.stringify(buildDossier()));
  const audit = auditDpStorageV1("legacy", key);
  assert.equal(audit.base64ImageCount, 8);
  assert.ok(audit.imageBytes > 20000);
});

test("QuotaExceededError est converti en erreur DP explicite", () => {
  const previous = window.localStorage.setItem;
  window.localStorage.setItem = () => {
    const error = new Error("quota exceeded");
    error.name = "QuotaExceededError";
    throw error;
  };
  try {
    assert.throws(
      () => writeDpStateV1("dp-mairie-v1:proj-1", buildDossier(), "proj-1"),
      /DpStorageQuotaError|sature/
    );
  } finally {
    window.localStorage.setItem = previous;
  }
});
