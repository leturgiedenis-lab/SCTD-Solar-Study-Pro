import path from "path";

function isAbsoluteHttpUrl(value) {
  return /^https?:\/\//i.test(String(value || ""));
}

function isImageDataUrl(value) {
  return /^data:image\/[a-zA-Z0-9.+-]+;base64,/i.test(String(value || "").trim());
}

function isAllowedPublicPath(value) {
  const raw = String(value || "").trim();
  return raw.startsWith("/") || raw.startsWith("assets/");
}

export class AssetResolver {
  constructor(options = {}) {
    this.rootDir = options.rootDir || process.cwd();
    this.frontendBaseUrl = String(options.frontendBaseUrl || "http://127.0.0.1:8000").replace(/\/$/, "");
    this.assetsBaseUrl = String(options.assetsBaseUrl || "http://127.0.0.1:4174/api/pdf/assets").replace(/\/$/, "");
  }

  resolvePublicUrl(value) {
    const raw = String(value || "").trim();
    if (!raw || isImageDataUrl(raw) || isAbsoluteHttpUrl(raw)) {
      return raw;
    }
    if (raw.startsWith("data:")) {
      return "";
    }
    if (raw.startsWith("/")) {
      return `${this.frontendBaseUrl}${raw}`;
    }
    return `${this.frontendBaseUrl}/${raw.replace(/^\/+/, "")}`;
  }

  resolveLogoUrl(value) {
    const raw = String(value || "").trim();
    const fallback = `${this.frontendBaseUrl}/assets/logo-sctd-client.png`;
    if (!raw) {
      return fallback;
    }
    if (isImageDataUrl(raw) || isAbsoluteHttpUrl(raw)) {
      return raw;
    }
    if (isAllowedPublicPath(raw)) {
      return this.resolvePublicUrl(raw);
    }
    return fallback;
  }

  resolveTemplateAsset(relativePath) {
    const normalized = String(relativePath || "").replace(/\\/g, "/").replace(/^\/+/, "");
    return `${this.assetsBaseUrl}/${normalized}`;
  }

  resolveFsPath(relativePath) {
    return path.resolve(this.rootDir, relativePath);
  }

  resolveViewModelAssets(viewModel = {}) {
    const cloned = JSON.parse(JSON.stringify(viewModel || {}));

    if (cloned?.company) {
      cloned.company.logoUrl = this.resolveLogoUrl(cloned.company.logoUrl);
    }
    if (cloned?.cover) {
      cloned.cover.logoUrl = this.resolveLogoUrl(cloned.cover.logoUrl || cloned?.company?.logoUrl);
    }
    if (cloned?.cover?.heroImageUrl) {
      cloned.cover.heroImageUrl = this.resolvePublicUrl(cloned.cover.heroImageUrl);
    }
    if (cloned?.project?.layoutImageUrl) {
      cloned.project.layoutImageUrl = this.resolvePublicUrl(cloned.project.layoutImageUrl);
    }
    if (Array.isArray(cloned?.equipment)) {
      cloned.equipment = cloned.equipment.map((item) => ({
        ...item,
        imageUrl: this.resolvePublicUrl(item?.imageUrl || "")
      }));
    }
    if (Array.isArray(cloned?.annexes)) {
      cloned.annexes = cloned.annexes.map((item) => ({
        ...item,
        imageUrl: this.resolvePublicUrl(item?.imageUrl || "")
      }));
    }

    return cloned;
  }

  collectAssets(viewModel = {}) {
    const assets = [];
    const push = (type, label, url) => {
      const normalizedUrl = String(url || "").trim();
      if (!normalizedUrl || assets.some((item) => item.url === normalizedUrl)) {
        return;
      }
      assets.push({ type, label, url: normalizedUrl });
    };

    push("logo", "Logo", viewModel?.company?.logoUrl || "");
    push("cover", "Couverture hero", viewModel?.cover?.heroImageUrl || "");
    push("layout", "Calepinage", viewModel?.project?.layoutImageUrl || "");
    (Array.isArray(viewModel?.annexes) ? viewModel.annexes : []).forEach((item) => {
      push(item?.type || "annexe", item?.title || "Annexe", item?.imageUrl || item?.url || "");
    });
    (Array.isArray(viewModel?.equipment) ? viewModel.equipment : []).forEach((item) => {
      push("equipment", item?.name || "Materiel", item?.imageUrl || "");
    });

    return assets;
  }
}