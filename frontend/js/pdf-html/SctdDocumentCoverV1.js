const DOCUMENT_COVER_PRESETS_V1 = Object.freeze({
  "full-report": {
    model: "COVER_STUDY",
    title: "Etude photovoltaique",
    subtitle: "Dossier d'etude et de conception"
  },
  study: {
    model: "COVER_STUDY",
    title: "Etude photovoltaique",
    subtitle: "Dossier d'etude et de conception"
  },
  quote: {
    model: "COVER_QUOTE",
    title: "Proposition commerciale",
    subtitle: "Offre etude, materiels et prestations"
  },
  "dp-mairie": {
    model: "COVER_DP",
    title: "Declaration Prealable",
    subtitle: "Dossier de presentation mairie"
  },
  "installer-dossier": {
    model: "COVER_INSTALLER",
    title: "Dossier poseur",
    subtitle: "Preparation chantier et execution"
  },
  "technical-dossier": {
    model: "COVER_TECHNICAL",
    title: "Dossier technique",
    subtitle: "Dimensionnement et pieces techniques"
  },
  "single-line-diagram": {
    model: "COVER_TECHNICAL",
    title: "Schema unifilaire",
    subtitle: "Synoptique electrique du projet"
  },
  "digital-twin-report": {
    model: "COVER_TECHNICAL",
    title: "Rapport Digital Twin",
    subtitle: "Synthese et coherence du jumeau numerique"
  },
  "profitability-study": {
    model: "COVER_STUDY",
    title: "Etude de rentabilite",
    subtitle: "Projection economique du projet"
  },
  "global-client-pdf": {
    model: "COVER_STUDY",
    title: "Dossier client global",
    subtitle: "Synthese complete du projet photovoltaique"
  }
});

const FALLBACK_PRESET_V1 = Object.freeze({
  model: "COVER_STUDY",
  title: "Dossier photovoltaique",
  subtitle: "SCTD Solar Study Pro"
});

const COVER_VARIANTS_V1 = Object.freeze({
  PREMIUM: "premium",
  INSTITUTIONAL: "institutional",
  TECHNICAL: "technical"
});

const DEFAULT_COMPANY_PRESENTATION_V1 = [
  "SCTD INDUSTRIES accompagne ses clients dans la conception, l'etude et la realisation de projets photovoltaiques performants.",
  "Fort de 23 annees d'experience, notre savoir-faire associe expertise terrain, maitrise technique et outils numeriques developpes en interne.",
  "Ce dossier a ete prepare avec SCTD Solar Study Pro, une solution concue par SCTD INDUSTRIES pour centraliser les donnees du projet, securiser les etudes et produire des documents coherents a chaque etape."
].join("\n\n");

const COVER_BENEFITS_V1 = Object.freeze([
  {
    code: "ETUDE PERSONNALISEE",
    text: "Chaque projet est etudie selon le batiment, la consommation et les objectifs du client."
  },
  {
    code: "CONCEPTION TECHNIQUE",
    text: "Calepinage, materiel, production et schemas sont centralises dans un meme environnement."
  },
  {
    code: "DOSSIER COHERENT",
    text: "Les differentes pieces sont generees a partir des memes donnees projet."
  },
  {
    code: "SUIVI SCTD INDUSTRIES",
    text: "Le projet reste organise depuis l'etude jusqu'a la realisation."
  }
]);

function formatDateFr(value) {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) {
    return "-";
  }
  return date.toLocaleDateString("fr-FR");
}

function formatPowerKwc(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return "-";
  }
  return `${number.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kWc`;
}

function toUpperDisplay(value, fallback = "-") {
  const text = String(value || "").trim();
  return text ? text.toUpperCase() : fallback;
}

function normalizeVariant(value) {
  const variant = String(value || "").trim().toLowerCase();
  if (variant === COVER_VARIANTS_V1.INSTITUTIONAL || variant === COVER_VARIANTS_V1.TECHNICAL || variant === COVER_VARIANTS_V1.PREMIUM) {
    return variant;
  }
  return COVER_VARIANTS_V1.PREMIUM;
}

function resolvePreset(documentType) {
  return DOCUMENT_COVER_PRESETS_V1[String(documentType || "").trim()] || FALLBACK_PRESET_V1;
}

function resolveSiteAddress(input = {}) {
  const line = String(input.siteAddress || input.address || "").trim();
  if (line) {
    return line;
  }

  const street = String(input.street || "").trim();
  const postcode = String(input.postalCode || input.postcode || "").trim();
  const city = String(input.city || "").trim();
  const parts = [street, [postcode, city].filter(Boolean).join(" ")].filter(Boolean);
  return parts.join(", ");
}

export function buildSctdDocumentCoverV1(input = {}) {
  const preset = resolvePreset(input.documentType);
  const coverOptions = input.coverOptions && typeof input.coverOptions === "object"
    ? input.coverOptions
    : {};

  const projectName = String(input.projectName || "Installation photovoltaique").trim();
  const clientName = String(input.client || "Client non renseigne").trim();
  const siteAddress = resolveSiteAddress(input);
  const generatedAt = input.generatedAt || new Date().toISOString();
  const version = String(input.version || "V1").trim() || "V1";
  const softwareVersion = String(input.softwareVersion || "V40").trim() || "V40";

  return {
    enabled: coverOptions.enabled !== false,
    model: preset.model,
    variant: normalizeVariant(coverOptions.variant),
    title: String(input.title || preset.title || FALLBACK_PRESET_V1.title),
    subtitle: String(input.subtitle || preset.subtitle || FALLBACK_PRESET_V1.subtitle),
    suiteLabel: "SCTD Solar Study Pro",
    strapline: "Etude, conception et gestion de projets photovoltaiques",
    softwareDesignStatement: "Logiciel concu et developpe par SCTD INDUSTRIES",
    softwareModule: {
      title: "SCTD SOLAR STUDY PRO",
      text: "Une solution metier developpee par SCTD INDUSTRIES pour concevoir, documenter et suivre les projets photovoltaiques.",
      version: softwareVersion
    },
    companyPresentation: String(input.companyPresentation || DEFAULT_COMPANY_PRESENTATION_V1),
    benefits: [...COVER_BENEFITS_V1],
    heroImageUrl: String(input.heroImage || "").trim(),
    logoUrl: String(input.logo || "").trim(),
    options: {
      withHeroImage: coverOptions.withHeroImage !== false,
      showCompanyPresentation: coverOptions.showCompanyPresentation !== false,
      showBenefits: coverOptions.showBenefits !== false,
      showSoftwareDesignStatement: coverOptions.showSoftwareDesignStatement !== false
    },
    projectBox: {
      clientLabel: "CLIENT",
      client: toUpperDisplay(clientName),
      projectLabel: "PROJET",
      project: projectName,
      power: formatPowerKwc(input.powerKwc),
      addressLabel: "ADRESSE",
      address: siteAddress || "-",
      referenceLabel: "REFERENCE",
      reference: String(input.projectReference || "-").trim() || "-",
      documentLabel: "DOCUMENT",
      document: String(input.documentLabel || preset.title || "-").trim() || "-",
      versionLabel: "VERSION",
      version,
      dateLabel: "DATE",
      date: formatDateFr(generatedAt)
    },
    generatedAt
  };
}

export { COVER_VARIANTS_V1, DOCUMENT_COVER_PRESETS_V1 };