import { access, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export const FIX_ID = "env-example";

/**
 * Checks whether a file already exists at targetPath.
 * @param {string} targetPath
 * @returns {Promise<boolean>}
 */
async function fileExists(targetPath) {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Extracts only key names from .env (with values blanked). Never modifies .env.
 * @param {string} rootPath
 * @param {boolean} hasEnv
 * @returns {Promise<string>}
 */
async function buildEnvExample(rootPath, hasEnv) {
  if (!hasEnv) {
    return "# Example environment variables\n# PORT=\n";
  }

  try {
    const raw = await readFile(path.join(rootPath, ".env"), "utf8");
    const keys = raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith("#") && line.includes("="))
      .map((line) => `${line.split("=")[0].trim()}=`);

    if (keys.length > 0) {
      return `# Example environment variables (fill in your own values)\n${keys.join("\n")}\n`;
    }
  } catch {
    // Fall back to starter template if .env is unreadable.
  }

  return "# Example environment variables\n";
}

/**
 * Plans creating a missing .env.example file. Never overwrites existing .env.example or touches .env.
 * @param {object} context
 * @param {object} context.scanResult
 * @param {Array<object>} context.issues
 * @returns {Promise<object | null>}
 */
export async function planEnvExampleFix({ scanResult, issues }) {
  if (scanResult.keyFiles.envExample) {
    return null;
  }

  const needsEnvExample =
    scanResult.keyFiles.env || issues.some((issue) => issue.id === "package-missing-env-example");
  if (!needsEnvExample) {
    return null;
  }

  const targetPath = path.join(scanResult.rootPath, ".env.example");
  if (await fileExists(targetPath)) {
    return null;
  }

  const content = await buildEnvExample(scanResult.rootPath, scanResult.keyFiles.env);

  return {
    fixId: FIX_ID,
    action: "Create .env.example",
    description: "Create .env.example from environment keys (values blanked)",
    targetPath,
    previewTitle: ".env.example (new file)",
    preview: content,
    async apply() {
      if (await fileExists(targetPath)) {
        throw new Error(`.env.example already exists at ${targetPath}`);
      }
      await writeFile(targetPath, content, "utf8");
    }
  };
}
