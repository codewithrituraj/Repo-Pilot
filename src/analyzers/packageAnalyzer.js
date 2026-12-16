import { readFile } from "node:fs/promises";
import path from "node:path";

const REQUIRED_PKG_FIELDS = ["name", "version", "description", "license", "author"];
const CODE_EXTENSIONS = new Set([".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx"]);

/**
 * Checks whether any JS/TS source file references process.env.
 * @param {object} scanResult
 * @returns {Promise<boolean>}
 */
async function detectsEnvUsage(scanResult) {
  const codeFiles = scanResult.files.filter((file) =>
    CODE_EXTENSIONS.has(path.extname(file).toLowerCase())
  );

  for (const file of codeFiles) {
    try {
      const content = await readFile(path.join(scanResult.rootPath, file), "utf8");
      if (/\bprocess\.env\.[A-Za-z_][A-Za-z0-9_]*/.test(content)) {
        return true;
      }
    } catch {
      // Skip unreadable files safely.
    }
  }
  return false;
}

/**
 * Independent Node.js package & project hygiene analyzer.
 * @param {object} scanResult
 * @returns {Promise<Array<{ id: string, severity: "error" | "warning" | "info", title: string, message: string, recommendation: string }>>}
 */
export async function analyzePackage(scanResult) {
  const issues = [];

  if (!scanResult.keyFiles.license) {
    issues.push({
      id: "package-missing-license",
      category: "documentation",
      fixId: "license",
      severity: "warning",
      title: "Missing LICENSE file",
      message: "No LICENSE file was found at the repository root.",
      recommendation: "Add an open-source LICENSE file (e.g., MIT, Apache-2.0) to clarify usage terms."
    });
  }

  // Check .env.example when .env exists or code references process.env.
  const hasEnv = scanResult.keyFiles.env || (await detectsEnvUsage(scanResult));
  if (hasEnv && !scanResult.keyFiles.envExample) {
    issues.push({
      id: "package-missing-env-example",
      category: "configuration",
      fixId: "env-example",
      severity: "warning",
      title: "Missing .env.example file",
      message: "Environment variables are used, but no .env.example template was found.",
      recommendation: "Add a .env.example file listing required environment variable keys (without secret values)."
    });
  }

  // Package.json-specific checks only apply when a valid package.json is present.
  const pkg = scanResult.packageJson;
  if (!pkg) {
    return issues;
  }

  const missingFields = REQUIRED_PKG_FIELDS.filter((field) => {
    const value = pkg[field];
    if (typeof value === "string") {
      return value.trim().length === 0;
    }
    return !value;
  });

  if (missingFields.length > 0) {
    issues.push({
      id: "package-missing-fields",
      category: "configuration",
      severity: "warning",
      title: "Incomplete package.json metadata",
      message: `Missing recommended field(s) in package.json: ${missingFields.join(", ")}.`,
      recommendation: `Populate ${missingFields.join(", ")} in package.json.`
    });
  }

  const scripts = pkg.scripts && typeof pkg.scripts === "object" ? pkg.scripts : {};
  const testScript = typeof scripts.test === "string" ? scripts.test.trim() : "";

  if (!testScript || testScript.includes("no test specified")) {
    issues.push({
      id: "package-missing-test-script",
      category: "testing",
      fixId: "test-script",
      severity: "warning",
      title: 'Missing "test" script in package.json',
      message: "No working test script is configured in package.json.",
      recommendation: 'Add a "test" script (e.g., vitest, jest, or node --test) to package.json.'
    });
  }

  if (typeof scripts.start !== "string" || scripts.start.trim().length === 0) {
    issues.push({
      id: "package-missing-start-script",
      category: "configuration",
      severity: "info",
      title: 'Missing "start" script in package.json',
      message: 'No "start" script is configured in package.json.',
      recommendation: 'Add a "start" script so users know how to run the project.'
    });
  }

  return issues;
}
