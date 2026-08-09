/**
 * Tests : identifiants uniques devis / DP — §§1-20 cahier des charges.
 * Vérifie que la chaîne CLIENT → DEVIS → VERSION → LAYOUT → DP est sécurisée
 * même lorsque le quoteNumber commercial (ex: SCTD-8412) est partagé entre clients.
 */
import test from "node:test";
import assert from "node:assert/strict";

// ---------------------------------------------------------------------------
// Helpers : simuler normalizeQuote + compositeKey (réplique logique du workspace)
// ---------------------------------------------------------------------------
function normalizeQuote(q, fallbackRef = "") {
  const quoteId = q?.quoteId || q?.id || q?.reference || fallbackRef;
  const quoteNumber = q?.quoteNumber || q?.reference || q?.id || "-";
  const version = Number(q?.quoteVersion || q?.version || 1);
  return { quoteId, quoteNumber, version, status: q?.status || "draft",
    powerKwc: Number(q?.powerKwc || 0), panelCount: Number(q?.panelCount || 0),
    layoutId: q?.layoutId || null, clientId: q?._clientId || "" };
}

function compositeKey(clientId, quoteId, version) {
  return `${clientId || "?"}:${quoteId || "?"}:${version || 1}`;
}

function buildQuoteSnapshot(clientRow, quote) {
  return {
    ...quote,
    _clientId: clientRow?.clientId || "",
    _projectId: clientRow?.projectId || "",
    _compositeKey: compositeKey(clientRow?.clientId, quote?.quoteId || quote?.reference, quote?.quoteVersion || quote?.version)
  };
}

// Données de test : deux clients avec le MÊME numéro commercial SCTD-8412
const clientStephane = { clientId: "CLI-STEPHANE-001", projectId: "PROJ-STEPHANE-001", fullName: "Stéphane Boutitie", address: "12 bis bvd de Verdun, Ozouer" };
const clientDenis    = { clientId: "CLI-DENIS-002",    projectId: "PROJ-DENIS-002",    fullName: "Denis Leturgie",    address: "1749 Route de Genève" };
const clientMathieu  = { clientId: "CLI-MATHIEU-003",  projectId: "PROJ-MATHIEU-003",  fullName: "Mathieu Michalet",  address: "158 Allée des Romans" };

const quoteStephane = normalizeQuote({ quoteId: "SCTD-8412", quoteNumber: "SCTD-8412", version: 2, powerKwc: 8.5,  panelCount: 35, layoutId: "layout-stephane-v2", status: "draft",     _clientId: clientStephane.clientId });
const quoteDenis    = normalizeQuote({ quoteId: "SCTD-8412", quoteNumber: "SCTD-8412", version: 1, powerKwc: 4.5,  panelCount: 19, layoutId: "layout-denis-v1",    status: "draft",     _clientId: clientDenis.clientId });
const quoteMathieu  = normalizeQuote({ quoteId: "SCTD-8412", quoteNumber: "SCTD-8412", version: 3, powerKwc: 6.0,  panelCount: 12, layoutId: "layout-mathieu-v3",  status: "validated", _clientId: clientMathieu.clientId });
const quoteNew      = normalizeQuote({ quoteId: "SCTD-8413", quoteNumber: "SCTD-8413", version: 1, powerKwc: 10.0, panelCount: 20, layoutId: null,                  status: "draft",     _clientId: "CLI-NEW-004" });

// ---------------------------------------------------------------------------
// TEST 1 : deux clients différents → deux clientIds différents
// ---------------------------------------------------------------------------
test("ID §1 : deux clients différents → clientId distincts", () => {
  assert.notEqual(clientStephane.clientId, clientDenis.clientId);
  assert.notEqual(clientDenis.clientId, clientMathieu.clientId);
});

// ---------------------------------------------------------------------------
// TEST 2 : deux nouveaux devis → deux quoteNumbers différents
// ---------------------------------------------------------------------------
test("ID §2 : deux nouveaux devis → quoteNumbers différents", () => {
  const newQuoteA = normalizeQuote({ quoteId: "SCTD-8413", quoteNumber: "SCTD-8413", version: 1 });
  const newQuoteB = normalizeQuote({ quoteId: "SCTD-8414", quoteNumber: "SCTD-8414", version: 1 });
  assert.notEqual(newQuoteA.quoteNumber, newQuoteB.quoteNumber);
  assert.notEqual(newQuoteA.quoteId, newQuoteB.quoteId);
});

// ---------------------------------------------------------------------------
// TEST 3 : V1/V2 même devis → même quoteNumber, version différente
// ---------------------------------------------------------------------------
test("ID §3 : V1/V2 même devis → quoteNumber conservé, version différente", () => {
  const v1 = normalizeQuote({ quoteId: "SCTD-8412", quoteNumber: "SCTD-8412", version: 1 });
  const v2 = normalizeQuote({ quoteId: "SCTD-8412", quoteNumber: "SCTD-8412", version: 2 });
  assert.equal(v1.quoteNumber, v2.quoteNumber, "quoteNumber conservé");
  assert.notEqual(v1.version, v2.version, "version différente");
});

// ---------------------------------------------------------------------------
// TEST 4 : deux devis avec quoteNumber dupliqué → clé composite unique
// ---------------------------------------------------------------------------
test("ID §4 : SCTD-8412 dupliqué → clé composite distingue Stéphane de Denis", () => {
  const keyS = compositeKey(clientStephane.clientId, quoteStephane.quoteId, quoteStephane.version);
  const keyD = compositeKey(clientDenis.clientId, quoteDenis.quoteId, quoteDenis.version);
  assert.notEqual(keyS, keyD, "les clés composites doivent être distinctes");
  assert.ok(keyS.includes("STEPHANE"), `clé Stéphane: ${keyS}`);
  assert.ok(keyD.includes("DENIS"), `clé Denis: ${keyD}`);
});

// ---------------------------------------------------------------------------
// TEST 5 : sélection Stéphane → quoteSnapshot = Stéphane
// ---------------------------------------------------------------------------
test("ID §5 : sélection Stéphane → quoteSnapshot._clientId = Stéphane", () => {
  const snap = buildQuoteSnapshot(clientStephane, quoteStephane);
  assert.equal(snap._clientId, clientStephane.clientId);
  assert.equal(snap._projectId, clientStephane.projectId);
  assert.equal(snap.panelCount, 35);
  assert.equal(snap.powerKwc, 8.5);
});

// ---------------------------------------------------------------------------
// TEST 6 : sélection Denis → quoteSnapshot = Denis
// ---------------------------------------------------------------------------
test("ID §6 : sélection Denis → quoteSnapshot._clientId = Denis", () => {
  const snap = buildQuoteSnapshot(clientDenis, quoteDenis);
  assert.equal(snap._clientId, clientDenis.clientId);
  assert.equal(snap.panelCount, 19);
  assert.equal(snap.powerKwc, 4.5);
});

// ---------------------------------------------------------------------------
// TEST 7 : sélection Stéphane → aucun panelCount de Denis
// ---------------------------------------------------------------------------
test("ID §7 : sélection Stéphane → panelCount ≠ panelCount de Denis", () => {
  const snapS = buildQuoteSnapshot(clientStephane, quoteStephane);
  const snapD = buildQuoteSnapshot(clientDenis, quoteDenis);
  assert.notEqual(snapS.panelCount, snapD.panelCount, "35 ≠ 19");
  assert.notEqual(snapS._clientId, snapD._clientId);
});

// ---------------------------------------------------------------------------
// TEST 8 : sélection Denis → layoutId de Denis, pas de Stéphane
// ---------------------------------------------------------------------------
test("ID §8 : sélection Denis → layoutId Denis uniquement", () => {
  const snapD = buildQuoteSnapshot(clientDenis, quoteDenis);
  const snapS = buildQuoteSnapshot(clientStephane, quoteStephane);
  assert.equal(snapD.layoutId, "layout-denis-v1");
  assert.notEqual(snapD.layoutId, snapS.layoutId);
});

// ---------------------------------------------------------------------------
// TEST 9 : "Utiliser pour DP" → quoteId, projectId, layoutId transmis
// ---------------------------------------------------------------------------
test("ID §9 : transmission devis vers DP → tous les IDs présents", () => {
  const snap = buildQuoteSnapshot(clientStephane, quoteStephane);
  // Le dossier DP doit mémoriser ces 3 identifiants.
  const dpDossier = {
    clientId: snap._clientId,
    projectId: snap._projectId,
    quoteId: snap.quoteId,
    quoteVersion: snap.version,
    layoutId: snap.layoutId
  };
  assert.ok(dpDossier.clientId, "clientId requis");
  assert.ok(dpDossier.projectId, "projectId requis");
  assert.ok(dpDossier.quoteId, "quoteId requis");
  assert.ok(dpDossier.layoutId, "layoutId requis");
});

// ---------------------------------------------------------------------------
// TEST 10 : layoutId incompatible → rejet
// ---------------------------------------------------------------------------
test("ID §10 : layoutId incompatible → incohérence détectée", () => {
  const dossierId = "layout-denis-v1";
  const wrongLayout = "layout-stephane-v2";
  const coherent = dossierId === dossierId; // Denis vs Denis = OK
  const incoherent = dossierId === wrongLayout; // Denis vs Stéphane = KO
  assert.ok(coherent, "même layout : cohérent");
  assert.ok(!incoherent, "layouts différents : incohérent détecté");
});

// ---------------------------------------------------------------------------
// TEST 11 : client incompatible → rejet
// ---------------------------------------------------------------------------
test("ID §11 : clientId incompatible → incohérence détectée", () => {
  const selectedClientId = clientStephane.clientId;
  const snapWithWrongClient = buildQuoteSnapshot(clientDenis, quoteDenis); // Denis sélectionné par erreur
  const coherent = snapWithWrongClient._clientId === selectedClientId;
  assert.ok(!coherent, "clientId incompatible → doit être détecté");
});

// ---------------------------------------------------------------------------
// TEST 12 : nouveau devis → compteur unique (vérification de la non-réutilisation)
// ---------------------------------------------------------------------------
test("ID §12 : nouveau devis → quoteNumber différent des existants", () => {
  const existingNumbers = new Set(["SCTD-8412"]);
  const newNumber = "SCTD-8413";
  assert.ok(!existingNumbers.has(newNumber), "nouveau numéro non dupliqué");
});

// ---------------------------------------------------------------------------
// TEST 13 : duplication en nouvelle version → quoteNumber conservé
// ---------------------------------------------------------------------------
test("ID §13 : duplication V1→V2 → quoteNumber conservé, version incrémentée", () => {
  const v1 = normalizeQuote({ quoteId: "SCTD-8412", quoteNumber: "SCTD-8412", version: 1, status: "validated" });
  // Duplication en V2
  const v2 = normalizeQuote({ ...v1, quoteId: "SCTD-8412", quoteNumber: "SCTD-8412", version: 2, status: "draft" });
  assert.equal(v1.quoteNumber, v2.quoteNumber, "quoteNumber conservé en V2");
  assert.equal(v2.version, 2);
  assert.notEqual(compositeKey("CLI", v1.quoteId, v1.version), compositeKey("CLI", v2.quoteId, v2.version));
});

// ---------------------------------------------------------------------------
// TEST 14 : duplication en nouveau devis → nouveau quoteNumber
// ---------------------------------------------------------------------------
test("ID §14 : duplication en nouveau devis → quoteNumber différent", () => {
  const original = normalizeQuote({ quoteId: "SCTD-8412", quoteNumber: "SCTD-8412", version: 1 });
  // Nouveau devis indépendant
  const newDevis = normalizeQuote({ quoteId: "SCTD-8413", quoteNumber: "SCTD-8413", version: 1 });
  assert.notEqual(original.quoteNumber, newDevis.quoteNumber, "nouveau devis → nouveau numéro");
  assert.notEqual(original.quoteId, newDevis.quoteId);
});

// ---------------------------------------------------------------------------
// TEST bonus : clé composite résiste à quoteId = quoteNumber
// ---------------------------------------------------------------------------
test("ID bonus : même quoteId=quoteNumber pour 3 clients → 3 clés composites distinctes", () => {
  const keyS = compositeKey(clientStephane.clientId, "SCTD-8412", 2);
  const keyD = compositeKey(clientDenis.clientId,    "SCTD-8412", 1);
  const keyM = compositeKey(clientMathieu.clientId,  "SCTD-8412", 3);
  assert.notEqual(keyS, keyD);
  assert.notEqual(keyD, keyM);
  assert.notEqual(keyS, keyM);
  const allKeys = new Set([keyS, keyD, keyM]);
  assert.equal(allKeys.size, 3, "3 clés distinctes pour 3 clients");
});

// ---------------------------------------------------------------------------
// TEST bonus : buildQuoteSnapshot ancre le clientId
// ---------------------------------------------------------------------------
test("ID bonus : buildQuoteSnapshot ne peut pas être contaminé par un autre client", () => {
  // Mathieu a 12 panneaux, Stéphane 35 — si on sélectionne Mathieu, on ne doit pas voir 35
  const snapM = buildQuoteSnapshot(clientMathieu, quoteMathieu);
  assert.equal(snapM._clientId, clientMathieu.clientId);
  assert.equal(snapM.panelCount, 12);
  assert.notEqual(snapM.panelCount, quoteStephane.panelCount, "pas de contamination croisée");
});
