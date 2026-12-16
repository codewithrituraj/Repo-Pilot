import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { planGitignoreUpdate } from "./gitignoreGenerator.js";
import { planReadmeCreate } from "./readmeGenerator.js";

/**
 * Generates an MIT LICENSE string using package.json author if available.
 * @param {object} scanResult
 * @returns {string}
 */
function generateMitLicense(scanResult) {
  const year = new Date().getFullYear();
  const author =
    typeof scanResult.packageJson?.author === "string" && scanResult.packageJson.author.trim()
      ? scanResult.packageJson.author.trim()
      : "Project Contributors";

  return `MIT License

Copyright (c) ${year} ${author}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;
}

/**
 * Generates a .env.example template by extracting only key names from .env
 * (never copying secret values), or a starter template if no .env exists.
 * @param {string} rootPath
 * @param {boolean} hasEnvFile
 * @returns {Promise<string>}
 */
async function generateEnvExampleContent(rootPath, hasEnvFile) {
  if (!hasEnvFile) {
    return "# Environment variables\n# PORT=3000\n";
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
    // Fallback if .env cannot be read.
  }

  return "# Example environment variables\n";
}

/**
 * Plans safe auto-fixes for missing repository essentials:
 * .gitignore, README.md, LICENSE, and .env.example.
 * @param {{ scanResult: object, projectInfo: object, issues: Array<object> }} context
 * @returns {Promise<Array<{ issueId: string, action: string, targetPath: string, content: string }>>}
 */
export async function planAutoFixes({ scanResult, projectInfo, issues }) {
  const fixes = [];
  const issueIds = new Set(issues.map((issue) => issue.id));

  if (
    !scanResult.keyFiles.gitignore ||
    issueIds.has("git-missing-ignore-rules") ||
    issueIds.has("git-env-not-ignored")
  ) {
    const gitignorePlan = await planGitignoreUpdate(scanResult.rootPath, projectInfo.type);
    if (gitignorePlan.hasChanges) {
      fixes.push({
        issueId: gitignorePlan.exists ? "git-missing-ignore-rules" : "git-missing-gitignore",
        action: gitignorePlan.exists ? "Update .gitignore" : "Create .gitignore",
        targetPath: gitignorePlan.targetPath,
        content: gitignorePlan.content
      });
    }
  }

  if (!scanResult.keyFiles.readme) {
    const readmePlan = await planReadmeCreate(scanResult.rootPath, { scanResult, projectInfo });
    if (!readmePlan.exists) {
      fixes.push({
        issueId: "readme-missing",
        action: "Create README.md",
        targetPath: readmePlan.targetPath,
        content: readmePlan.content
      });
    }
  }

  if (!scanResult.keyFiles.license) {
    fixes.push({
      issueId: "package-missing-license",
      action: "Create LICENSE (MIT)",
      targetPath: path.join(scanResult.rootPath, "LICENSE"),
      content: generateMitLicense(scanResult)
    });
  }

  if (!scanResult.keyFiles.envExample && issueIds.has("package-missing-env-example")) {
    const envContent = await generateEnvExampleContent(
      scanResult.rootPath,
      scanResult.keyFiles.env
    );
    fixes.push({
      issueId: "package-missing-env-example",
      action: "Create .env.example",
      targetPath: path.join(scanResult.rootPath, ".env.example"),
      content: envContent
    });
  }

  return fixes;
}

/**
 * Writes all planned auto-fixes to disk.
 * @param {Array<{ targetPath: string, content: string }>} fixes
 */
export async function applyAutoFixes(fixes) {
  for (const fix of fixes) {
    await writeFile(fix.targetPath, fix.content, "utf8");
  }
}
