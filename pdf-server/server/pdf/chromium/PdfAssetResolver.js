import path from "path";

export class PdfAssetResolver {
  constructor(options = {}) {
    this.rootDir = options.rootDir || process.cwd();
    this.frontendBaseUrl = options.frontendBaseUrl || "http://127.0.0.1:8000";
    this.assetsBaseUrl = options.assetsBaseUrl || "http://127.0.0.1:4174/api/pdf/assets";
  }

  resolvePublicUrl(url) {
    const raw = String(url || "").trim();
    if (!raw) {
      return "";
    }
    if (raw.startsWith("data:") || raw.startsWith("http://") || raw.startsWith("https://")) {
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
    return path.join(this.rootDir, relativePath);
  }
}