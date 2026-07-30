import path from "path";

function isAbsoluteHttpUrl(value) {
  return /^https?:\/\//i.test(String(value || ""));
}

export class AssetResolver {
  constructor(options = {}) {
    this.rootDir = options.rootDir || process.cwd();
    this.frontendBaseUrl = String(options.frontendBaseUrl || "http://127.0.0.1:8000").replace(/\/$/, "");
    this.assetsBaseUrl = String(options.assetsBaseUrl || "http://127.0.0.1:4174/api/pdf/assets").replace(/\/$/, "");
  }

  resolvePublicUrl(value) {
    const raw = String(value || "").trim();
    if (!raw || raw.startsWith("data:") || isAbsoluteHttpUrl(raw)) {
      return raw;
    }
    if (raw.startsWith("/")) {
      return `${this.frontendBaseUrl}${raw}`;
    }
    return `${this.frontendBaseUrl}/${raw.replace(/^\/+/, "")}`;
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

    if (cloned?.company?.logoUrl) {
      cloned.company.logoUrl = this.resolvePublicUrl(cloned.company.logoUrl);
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