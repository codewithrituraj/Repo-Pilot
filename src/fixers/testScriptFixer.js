import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export const FIX_ID = "test-script";

const PLACEHOLDER_TEST_SCRIPT = 'echo "No tests configured yet" && exit 0';

/**
 * Plans adding a basic "test" script placeholder to package.json if missing or default.
 * Requires explicit user confirmation in the CLI.
 * @param {object} context
 * @param {object} context.scanResult
 * @returns {Promise<object | null>}
 */
export async function planTestScriptFix({ scanResult }) {
  const pkg = scanResult.packageJson;
  if (!pkg) {
    return null;
  }

  const scripts = pkg.scripts && typeof pkg.scripts === "object" ? pkg.scripts : {};
  const existingTest = typeof scripts.test === "string" ? scripts.test.trim() : "";

  if (existingTest && !existingTest.includes("no test specified")) {
    return null;
  }

  const targetPath = path.join(scanResult.rootPath, "package.json");

  return {
    fixId: FIX_ID,
    requiresExplicitConfirm: true,
    action: 'Add "test" script to package.json',
    description: `Set scripts.test to ${JSON.stringify(PLACEHOLDER_TEST_SCRIPT)}`,
    targetPath,
    previewTitle: "package.json (scripts.test addition)",
    preview: `+ "test": ${JSON.stringify(PLACEHOLDER_TEST_SCRIPT)}`,
    async apply() {
      const raw = await readFile(targetPath, "utf8");
      const parsed = JSON.parse(raw);
      parsed.scripts = parsed.scripts && typeof parsed.scripts === "object" ? parsed.scripts : {};
      parsed.scripts.test = PLACEHOLDER_TEST_SCRIPT;
      await writeFile(targetPath, `${JSON.stringify(parsed, null, 2)}\n`, "utf8");
    }
  };
}
