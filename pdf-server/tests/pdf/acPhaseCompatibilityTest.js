import { validateElectricalPhaseCompatibility } from "../../../frontend/js/pdf-html/SctdPdfViewModel.js";

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

export function runAcPhaseCompatibilityTest() {
  const sourceContextMono = {
    quote: {
      items: [
        {
          code: 2,
          selectedProductId: "onduleur-hybride-deye-mono-6-kw-sun-6k-sg05lp1-eu-am2-p",
          designation: "Onduleur Hybride Deye Mono 6 kW - SUN-6K-SG05LP1-EU-AM2-P",
          description:
            "Compatible monophase 220/230V, phase divisee 120/240V et 2/3 phase 208V.",
          productFamily: "inverter",
          catalogProductMeta: {
            model: "SUN-6K-SG05LP1-EU-AM2-P",
            supplierReference: "SUN-6K-SG05LP1-EU-AM2-P"
          }
        },
        {
          code: 4,
          selectedProductId: "coffret-parafoudre-ac-monophas",
          designation: "Coffret parafoudre AC monophase",
          description: "Parafoudre AC 1P+N type 2",
          productFamily: "coffret",
          productCategory: "Coffret protection",
          catalogProductMeta: {
            model: "AC-1P-N",
            supplierReference: "COFFRET-AC-1P-N"
          }
        }
      ]
    },
    productCatalog: [
      {
        productId: "onduleur-hybride-deye-mono-6-kw-sun-6k-sg05lp1-eu-am2-p",
        category: "Onduleurs",
        model: "SUN-6K-SG05LP1-EU-AM2-P",
        supplierReference: "SUN-6K-SG05LP1-EU-AM2-P"
      },
      {
        productId: "coffret-parafoudre-ac-monophas",
        category: "Coffret protection",
        model: "AC-1P-N",
        supplierReference: "COFFRET-AC-1P-N"
      }
    ]
  };

  const monoResult = validateElectricalPhaseCompatibility(sourceContextMono);
  assert(monoResult.inverterPhase === "mono", "Expected inverter mono phase");
  assert(monoResult.acProtectionPhase === "mono", "Expected AC protection mono phase");
  assert(monoResult.mismatch === false, "Mono inverter + mono AC must not mismatch");
  assert(monoResult.blocking === false, "Mono inverter + mono AC must not block PDF");

  const sourceContextMismatch = {
    quote: {
      items: [
        {
          code: 2,
          selectedProductId: "inverter-mono-1p",
          designation: "Onduleur mono 1P",
          productFamily: "inverter"
        },
        {
          code: 4,
          selectedProductId: "coffret-ac-tri-3p",
          designation: "Coffret AC triphase 3P",
          productFamily: "coffret"
        }
      ]
    },
    productCatalog: []
  };

  const mismatchResult = validateElectricalPhaseCompatibility(sourceContextMismatch);
  assert(mismatchResult.mismatch === true, "Mono inverter + tri AC must mismatch");
  assert(mismatchResult.blocking === false, "Mismatch must not block PDF");

  const sourceContextUnknown = {
    quote: {
      items: [
        {
          code: 2,
          selectedProductId: "inv-unknown",
          designation: "Onduleur hybride",
          productFamily: "inverter"
        },
        {
          code: 4,
          selectedProductId: "ac-unknown",
          designation: "Coffret AC",
          productFamily: "coffret"
        }
      ]
    },
    productCatalog: []
  };

  const unknownResult = validateElectricalPhaseCompatibility(sourceContextUnknown);
  assert(unknownResult.mismatch === false, "Unknown phases must not be marked as mismatch");
  assert(mismatchResult.blocking === false, "Mismatch must not block PDF");
  assert(unknownResult.blocking === false, "Unknown phases must not block PDF");
  assert(unknownResult.code === "AC_PROTECTION_PHASE_WARNING", "Unknown phases must return warning code");

  const sourceContextDcCode4Fallback = {
    quote: {
      items: [
        {
          code: 2,
          selectedProductId: "inverter-mono-1p",
          designation: "Onduleur hybride mono LP1",
          productFamily: "inverter"
        },
        {
          code: 4,
          selectedProductId: "coffret-dc-protection",
          designation: "Ensemble de protection DC complet",
          description: "Sectionneur DC, parafoudre DC, accessoires batterie",
          productFamily: "coffret"
        },
        {
          code: 7,
          selectedProductId: "coffret-ac-mono-2p",
          designation: "Coffret AC monophase 2P",
          productFamily: "coffret"
        }
      ]
    },
    productCatalog: []
  };

  const dcCode4FallbackResult = validateElectricalPhaseCompatibility(sourceContextDcCode4Fallback);
  assert(dcCode4FallbackResult.inverterPhase === "mono", "Expected inverter phase mono in DC code4 fallback scenario");
  assert(dcCode4FallbackResult.acProtectionPhase === "mono", "Expected AC cabinet phase mono in DC code4 fallback scenario");
  assert(dcCode4FallbackResult.mismatch === false, "DC-only code4 line must not force AC mismatch");
  assert(dcCode4FallbackResult.blocking === false, "DC-only code4 line must not block quote validation");

  const sourceContextCatalogConflict = {
    quote: {
      items: [
        {
          code: 2,
          selectedProductId: "inverter-mono-1p",
          designation: "Onduleur monophasé 1P",
          productFamily: "inverter"
        },
        {
          code: 4,
          selectedProductId: "coffret-ac-mono",
          designation: "Coffret AC monophasé",
          productFamily: "coffret",
          catalogProductMeta: {
            phase: "tri"
          }
        }
      ]
    },
    productCatalog: [
      {
        productId: "coffret-ac-mono",
        category: "Coffret protection",
        model: "AC-1P-N",
        phase: "tri"
      }
    ]
  };

  const catalogConflictResult = validateElectricalPhaseCompatibility(sourceContextCatalogConflict);
  assert(catalogConflictResult.inverterPhase === "mono", "Expected inverter phase mono in catalog conflict scenario");
  assert(catalogConflictResult.acProtectionPhase === "mono", "Expected AC protection phase mono to win over catalog conflict");
  assert(catalogConflictResult.mismatch === false, "Labelled mono AC cabinet must not mismatch just because catalog says tri");
  assert(catalogConflictResult.blocking === false, "Labelled mono AC cabinet must not block PDF");

  return {
    ok: true,
    monoResult: {
      inverterPhase: monoResult.inverterPhase,
      acProtectionPhase: monoResult.acProtectionPhase,
      mismatch: monoResult.mismatch,
      blocking: monoResult.blocking
    },
    mismatchResult: {
      inverterPhase: mismatchResult.inverterPhase,
      acProtectionPhase: mismatchResult.acProtectionPhase,
      mismatch: mismatchResult.mismatch,
      blocking: mismatchResult.blocking
    },
    unknownResult: {
      code: unknownResult.code,
      required: unknownResult.required,
      blocking: unknownResult.blocking
    },
    dcCode4FallbackResult: {
      inverterPhase: dcCode4FallbackResult.inverterPhase,
      acProtectionPhase: dcCode4FallbackResult.acProtectionPhase,
      mismatch: dcCode4FallbackResult.mismatch,
      blocking: dcCode4FallbackResult.blocking
    },
    catalogConflictResult: {
      inverterPhase: catalogConflictResult.inverterPhase,
      acProtectionPhase: catalogConflictResult.acProtectionPhase,
      mismatch: catalogConflictResult.mismatch,
      blocking: catalogConflictResult.blocking
    }
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const result = runAcPhaseCompatibilityTest();
    console.log(JSON.stringify(result));
  } catch (error) {
    console.error(error);
    process.exit(1);
  }
}
