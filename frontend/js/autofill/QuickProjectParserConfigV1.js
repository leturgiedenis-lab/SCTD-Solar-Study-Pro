export const QUICK_PROJECT_PARSER_CONFIG_V1 = Object.freeze({
  confidence: Object.freeze({
    certain: "Certain",
    probable: "Probable",
    confirm: "A confirmer"
  }),
  ignoredCivilityPrefixes: Object.freeze([
    "m",
    "m.",
    "mr",
    "mr.",
    "monsieur",
    "mme",
    "mme.",
    "madame",
    "mlle",
    "mlle.",
    "mademoiselle"
  ]),
  addressVocabulary: Object.freeze({
    streetKeywords: Object.freeze([
      "rue",
      "avenue",
      "av",
      "boulevard",
      "bd",
      "chemin",
      "impasse",
      "allee",
      "allée",
      "route",
      "place",
      "quai"
    ])
  }),
  projectVocabulary: Object.freeze([
    "consommation",
    "kwh",
    "kw",
    "kwc",
    "tuile",
    "ardoise",
    "mono",
    "monophase",
    "triphase",
    "avec batterie",
    "sans batterie",
    "autoconsommation",
    "vente totale",
    "telephone",
    "mail",
    "email",
    "projet",
    "batterie",
    "stockage"
  ]),
  roof: Object.freeze([
    {
      coveringType: "tile",
      coveringSubtype: "mechanical_tile",
      keywords: ["tuile mecanique", "tuiles mecaniques", "tuile beton"]
    },
    {
      coveringType: "tile",
      coveringSubtype: "canal_tile",
      keywords: ["tuile canal", "tuiles canal"]
    },
    {
      coveringType: "tile",
      coveringSubtype: "flat_tile",
      keywords: ["tuile plate", "tuiles plates"]
    },
    {
      coveringType: "tile",
      coveringSubtype: null,
      keywords: ["toiture tuile", "toiture en tuile", "tuile", "tuiles"]
    },
    {
      coveringType: "slate",
      coveringSubtype: "natural_slate",
      keywords: ["ardoise naturelle", "ardoises naturelles"]
    },
    {
      coveringType: "slate",
      coveringSubtype: "synthetic_slate",
      keywords: ["ardoise synthetique", "ardoises synthetiques"]
    },
    {
      coveringType: "slate",
      coveringSubtype: null,
      keywords: ["toiture ardoise", "toiture en ardoise", "ardoise", "ardoises"]
    },
    {
      coveringType: "metal",
      coveringSubtype: null,
      keywords: ["bac acier", "toiture bac acier", "bac-acier", "acier", "zinc"]
    },
    {
      coveringType: "fiber_cement",
      coveringSubtype: null,
      keywords: ["fibro", "fibrociment", "fibre ciment", "toiture fibro"]
    },
    {
      coveringType: "flat_roof",
      coveringSubtype: null,
      keywords: ["toit plat", "toiture plate", "toiture terrasse", "terrasse"]
    },
    {
      coveringType: "ground_mount",
      coveringSubtype: null,
      keywords: ["pose au sol", "au sol", "sol"]
    }
  ]),
  electricalPhase: Object.freeze([
    {
      value: "single_phase",
      keywords: ["mono", "monophase", "monophasee", "monophase", "1p", "230v", "230 v"]
    },
    {
      value: "three_phase",
      keywords: ["tri", "triphase", "triphasee", "3p", "400v", "400 v"]
    }
  ]),
  buildingType: Object.freeze([
    {
      value: "individual_house",
      keywords: ["maison", "maison individuelle", "pavillon"]
    },
    {
      value: "apartment_building",
      keywords: ["immeuble", "copropriete", "copropriété", "appartement"]
    },
    {
      value: "agricultural_hangar",
      keywords: ["hangar", "batiment agricole", "bâtiment agricole", "grange"]
    },
    {
      value: "commercial_building",
      keywords: ["entrepot", "entrepôt", "commerce", "local commercial", "atelier"]
    }
  ]),
  battery: Object.freeze({
    negativeKeywords: Object.freeze([
      "sans batterie",
      "pas de batterie",
      "aucune batterie",
      "sans stockage"
    ]),
    positiveKeywords: Object.freeze([
      "avec batterie",
      "avec stockage"
    ]),
    mentionKeywords: Object.freeze([
      "batterie",
      "stockage"
    ])
  }),
  roofToStructureKeywords: Object.freeze({
    tile: ["tuile"],
    slate: ["ardoise"],
    // Reserved for future extensions.
    metal: ["bac", "acier", "zinc"],
    fiber_cement: ["fibro"],
    flat_roof: ["terrasse", "membrane", "etancheite"]
  })
});
