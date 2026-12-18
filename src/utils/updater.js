import { spawn } from "node:child_process";
import chalk from "chalk";
import ora from "ora";
import { confirmAction } from "./formatter.js";

const DEFAULT_REGISTRY_URL = "https://registry.npmjs.org/repopilot-cli/latest";

/**
 * Compares two semver strings (e.g. "0.2.0" vs "0.2.1").
 * Returns -1 if a < b, 0 if a === b, 1 if a > b.
 * @param {string} a
 * @param {string} b
 * @returns {-1 | 0 | 1}
 */
export function compareSemver(a, b) {
  const parse = (v) =>
    String(v || "0.0.0")
      .replace(/^v/, "")
      .split("-")[0]
      .split(".")
      .map((n) => Number.parseInt(n, 10) || 0);

  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length, 3);

  for (let i = 0; i < len; i += 1) {
    const na = pa[i] ?? 0;
    const nb = pb[i] ?? 0;
    if (na < nb) return -1;
    if (na > nb) return 1;
  }
  return 0;
}

/**
 * Fetches the latest published version of repopilot-cli from the npm registry.
 * @param {{ fetchImpl?: typeof fetch, registryUrl?: string, timeoutMs?: number }} [options]
 * @returns {Promise<string>}
 */
export async function fetchLatestVersion({
  fetchImpl = fetch,
  registryUrl = DEFAULT_REGISTRY_URL,
  timeoutMs = 8000
} = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(registryUrl, {
      signal: controller.signal,
      headers: { Accept: "application/json" }
    });
    if (!response.ok) {
      throw new Error(`Registry responded with HTTP ${response.status}`);
    }
    const data = await response.json();
    if (!data || typeof data.version !== "string" || !data.version.trim()) {
      throw new Error("Invalid version metadata returned by npm registry.");
    }
    return data.version.trim();
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error("Timed out while checking npm registry for updates.");
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Runs `npm install -g repopilot-cli@latest` across platforms.
 * @returns {Promise<void>}
 */
export function installGlobalUpdate() {
  return new Promise((resolve, reject) => {
    const child = spawn("npm", ["install", "-g", "repopilot-cli@latest"], {
      stdio: "inherit",
      shell: process.platform === "win32"
    });

    child.on("error", (err) => {
      reject(err);
    });

    child.on("close", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`npm install -g exited with code ${code}`));
      }
    });
  });
}

/**
 * Checks for a newer version of repopilot-cli and optionally installs it globally.
 * @param {object} options
 * @param {string} options.currentVersion
 * @param {boolean} [options.checkOnly=false]
 * @param {boolean} [options.yes=false]
 * @param {typeof fetch} [options.fetchImpl]
 * @param {Function} [options.installFn]
 * @param {Function} [options.confirmFn]
 * @returns {Promise<{ updated: boolean, updateAvailable: boolean, currentVersion: string, latestVersion: string }>}
 */
export async function runSelfUpdate({
  currentVersion,
  checkOnly = false,
  yes = false,
  fetchImpl = fetch,
  installFn = installGlobalUpdate,
  confirmFn = confirmAction
}) {
  const spinner = ora("Checking for updates...").start();
  let latestVersion;

  try {
    latestVersion = await fetchLatestVersion({ fetchImpl });
    spinner.stop();
  } catch (err) {
    spinner.fail(chalk.red("Failed to check for updates."));
    throw err;
  }

  const cmp = compareSemver(currentVersion, latestVersion);
  if (cmp >= 0) {
    console.log(chalk.green(`✔ You are already on the latest version (v${currentVersion}).`));
    return { updated: false, updateAvailable: false, currentVersion, latestVersion };
  }

  console.log(
    chalk.cyan(`Update available: v${currentVersion} → `) + chalk.green.bold(`v${latestVersion}`)
  );

  if (checkOnly) {
    console.log(chalk.gray('Run "repopilot update" to install the latest version globally.'));
    return { updated: false, updateAvailable: true, currentVersion, latestVersion };
  }

  const confirmed = await confirmFn(
    `Update repopilot-cli globally from v${currentVersion} to v${latestVersion}?`,
    { yes }
  );
  if (!confirmed) {
    console.log(chalk.gray("Aborted. No update was installed."));
    return { updated: false, updateAvailable: true, currentVersion, latestVersion };
  }

  try {
    await installFn();
    console.log(chalk.green(`✔ Updated repopilot-cli to v${latestVersion}.`));
    return { updated: true, updateAvailable: true, currentVersion, latestVersion };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(
      `${message}. If this is a permission error, try: sudo npm install -g repopilot-cli@latest`
    );
  }
}
