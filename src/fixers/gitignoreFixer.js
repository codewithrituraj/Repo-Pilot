import { access, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export const FIX_ID = "gitignore";

const REQUIRED_LINES = ["dist/", "build/", ".env", "node_modules/", ".DS_Store"];

/**
 * Normalizes a .gitignore rule for duplicate detection.
 * @param {string} rule
 * @returns {string}
 */
function normalizeRule(rule) {
  return rule.trim().replace(/^\//, "").replace(/\/$/, "").toLowerCase();
}

/**
 * Plans creating .gitignore or appending missing safe rules without overwriting existing content.
 * @param {object} context
 * @param {object} context.scanResult
 * @returns {Promise<object | null>}
 */
export async function planGitignoreFix({ scanResult }) {
  const targetPath = path.join(scanResult.rootPath, ".gitignore");

  let exists = false;
  let existingContent = "";
  try {
    await access(targetPath);
    exists = true;
    existingContent = await readFile(targetPath, "utf8");
  } catch {
    exists = false;
  }

  const linesToCheck = REQUIRED_LINES.filter((line) => {
    if (line === "node_modules/" && !scanResult.keyFiles.packageJson && exists) {
      return false;
    }
    return true;
  });

  if (!exists) {
    const content = `${linesToCheck.join("\n")}\n`;
    return {
      fixId: FIX_ID,
      action: "Create .gitignore",
      description: `Create .gitignore with ${linesToCheck.join(", ")}`,
      targetPath,
      previewTitle: ".gitignore (new file)",
      preview: content,
      async apply() {
        await writeFile(targetPath, content, "utf8");
      }
    };
  }

  const existingSet = new Set(
    existingContent
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith("#"))
      .map(normalizeRule)
  );

  const missingLines = linesToCheck.filter((line) => !existingSet.has(normalizeRule(line)));
  if (missingLines.length === 0) {
    return null;
  }

  const separator = existingContent.endsWith("\n") || existingContent.length === 0 ? "" : "\n";
  const appendedBlock = `${separator}\n# Added by RepoPilot\n${missingLines.join("\n")}\n`;

  return {
    fixId: FIX_ID,
    action: "Append missing rules to .gitignore",
    description: `Append ${missingLines.join(", ")} to .gitignore`,
    targetPath,
    previewTitle: ".gitignore (lines to add)",
    preview: missingLines.map((line) => `+ ${line}`).join("\n"),
    async apply() {
      const latest = await readFile(targetPath, "utf8");
      const sep = latest.endsWith("\n") || latest.length === 0 ? "" : "\n";
      await writeFile(targetPath, `${latest}${sep}\n# Added by RepoPilot\n${missingLines.join("\n")}\n`, "utf8");
    }
  };
}
