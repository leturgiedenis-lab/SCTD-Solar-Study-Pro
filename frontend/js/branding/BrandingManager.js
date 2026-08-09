const OFFICIAL_LOGO_MAP = {
  main: "/assets/logo-sctd-client.png"
};

export function getOfficialSctdLogoUrl(variant = "main") {
  const key = typeof variant === "string" && variant.trim() ? variant.trim() : "main";
  const fallback = OFFICIAL_LOGO_MAP.main;
  const fromConfig = window.__APP_CONFIG__?.officialLogoUrl;

  if (key === "main" && typeof fromConfig === "string" && fromConfig.trim()) {
    const normalized = fromConfig.trim();
    return normalized.startsWith("/") || /^https?:\/\//i.test(normalized)
      ? normalized
      : `/${normalized}`;
  }

  return OFFICIAL_LOGO_MAP[key] || fallback;
}
