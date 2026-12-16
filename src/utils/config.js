import { access, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export const CONFIG_FILENAME = "repopilot.config.json";

export const DEFAULT_CONFIG = {
  ignore: ["dist", "build", "coverage"],
  disabledChecks: [],
  severityOverrides: {},
  maxFileSizeMB: 5,
  "secret-scanner": true
};

/**
 * Normalizes user-supplied config fields and merges with defaults.
 * @param {object} rawConfig
 * @returns {object}
 */
function normalizeConfig(rawConfig) {
  const ignore = Array.isArray(rawConfig.ignore)
    ? rawConfig.ignore.filter((item) => typeof item === "string" && item.trim().length > 0)
    : DEFAULT_CONFIG.ignore;

  const disabledChecks = Array.isArray(rawConfig.disabledChecks)
    ? rawConfig.disabledChecks.filter((item) => typeof item === "string" && item.trim().length > 0)
    : [];

  const severityOverrides = {};
  if (rawConfig.severityOverrides && typeof rawConfig.severityOverrides === "object") {
    for (const [id, severity] of Object.entries(rawConfig.severityOverrides)) {
      if (severity === "error" || severity === "warning" || severity === "info") {
        severityOverrides[id] = severity;
      }
    }
  }

  const maxFileSizeMB =
    typeof rawConfig.maxFileSizeMB === "number" && rawConfig.maxFileSizeMB > 0
      ? rawConfig.maxFileSizeMB
      : DEFAULT_CONFIG.maxFileSizeMB;

  const secretScanner =
    typeof rawConfig["secret-scanner"] === "boolean"
      ? rawConfig["secret-scanner"]
      : DEFAULT_CONFIG["secret-scanner"];

  return {
    ignore,
    disabledChecks,
    severityOverrides,
    maxFileSizeMB,
    "secret-scanner": secretScanner
  };
}

/**
 * Loads repopilot.config.json from rootPath if it exists.
 * Returns normalized config along with metadata and any parse error.
 * @param {string} rootPath
 * @returns {Promise<{ config: object, exists: boolean, configPath: string, error: string | null }>}
 */
export async function loadConfig(rootPath) {
  const configPath = path.join(rootPath, CONFIG_FILENAME);

  try {
    const raw = await readFile(configPath, "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {
        config: { ...DEFAULT_CONFIG },
        exists: true,
        configPath,
        error: `${CONFIG_FILENAME} must contain a JSON object. Using defaults.`
      };
    }
    return {
      config: normalizeConfig(parsed),
      exists: true,
      configPath,
      error: null
    };
  } catch (err) {
    if (err.code === "ENOENT") {
      return {
        config: { ...DEFAULT_CONFIG },
        exists: false,
        configPath,
        error: null
      };
    }
    return {
      config: { ...DEFAULT_CONFIG },
      exists: true,
      configPath,
      error: `Invalid ${CONFIG_FILENAME}: ${err.message}. Using defaults.`
    };
  }
}

/**
 * Plans creating repopilot.config.json in rootPath.
 * @param {string} rootPath
 * @returns {Promise<{ exists: boolean, targetPath: string, content: string }>}
 */
export async function planConfigInit(rootPath) {
  const targetPath = path.join(rootPath, CONFIG_FILENAME);
  const content = `${JSON.stringify(DEFAULT_CONFIG, null, 2)}\n`;

  let exists = false;
  try {
    await access(targetPath);
    exists = true;
  } catch {
    exists = false;
  }

  return { exists, targetPath, content };
}

/**
 * Writes repopilot.config.json to disk.
 * @param {string} targetPath
 * @param {string} content
 */
export async function writeConfigFile(targetPath, content) {
  await writeFile(targetPath, content, "utf8");
}
