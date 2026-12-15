import { access, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const GENERAL_RULES = [
  "# OS & Editor files",
  ".DS_Store",
  "Thumbs.db",
  ".vscode/",
  ".idea/",
  "*.swp",
  "*.log"
];

const PROJECT_TEMPLATES = {
  "Node.js": [
    "# Node.js",
    "node_modules/",
    "npm-debug.log*",
    "yarn-debug.log*",
    "pnpm-debug.log*",
    "dist/",
    "build/",
    ".next/",
    ".nuxt/",
    "coverage/",
    ".env",
    ".env.*"
  ],
  Python: [
    "# Python",
    "__pycache__/",
    "*.py[cod]",
    ".venv/",
    "venv/",
    "env/",
    "dist/",
    "build/",
    "*.egg-info/",
    ".pytest_cache/",
    ".coverage",
    ".env",
    ".env.*"
  ],
  Java: [
    "# Java",
    "target/",
    "*.class",
    "*.jar",
    "*.war",
    ".gradle/",
    "build/",
    "out/",
    ".env"
  ],
  Go: [
    "# Go",
    "bin/",
    "*.exe",
    "*.test",
    "*.out",
    "vendor/",
    ".env"
  ],
  "Static Website": [
    "# Static Website",
    "dist/",
    "build/",
    ".env"
  ],
  Unknown: [
    "# Environment & Build",
    "dist/",
    "build/",
    ".env",
    ".env.*"
  ]
};

/**
 * Generates .gitignore content tailored to the detected project type.
 * @param {string} [projectType="Unknown"]
 * @returns {string}
 */
export function generateGitignoreContent(projectType = "Unknown") {
  const specific = PROJECT_TEMPLATES[projectType] || PROJECT_TEMPLATES.Unknown;
  return [...specific, "", ...GENERAL_RULES, ""].join("\n");
}

/**
 * Normalizes a .gitignore rule line for duplicate comparison.
 * @param {string} line
 * @returns {string}
 */
function normalizeRule(line) {
  return line.trim().replace(/^\//, "").replace(/\/$/, "");
}

/**
 * Plans creating or merging a .gitignore file without duplicating existing rules.
 * @param {string} rootPath
 * @param {string} [projectType="Unknown"]
 * @returns {Promise<{ exists: boolean, targetPath: string, additions: string[], content: string, hasChanges: boolean }>}
 */
export async function planGitignoreUpdate(rootPath, projectType = "Unknown") {
  const targetPath = path.join(rootPath, ".gitignore");
  const templateContent = generateGitignoreContent(projectType);

  let exists = false;
  let existingContent = "";
  try {
    await access(targetPath);
    exists = true;
    existingContent = await readFile(targetPath, "utf8");
  } catch {
    exists = false;
  }

  if (!exists) {
    const additions = templateContent
      .split(/\r?\n/)
      .filter((line) => line.trim().length > 0 && !line.trim().startsWith("#"));
    return {
      exists: false,
      targetPath,
      additions,
      content: templateContent,
      hasChanges: true
    };
  }

  // Extract existing non-comment rules for duplicate detection.
  const existingRules = new Set(
    existingContent
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith("#"))
      .map(normalizeRule)
  );

  const templateLines = templateContent
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));

  const additions = [];
  const seenAdditions = new Set();
  for (const rule of templateLines) {
    const normalized = normalizeRule(rule);
    if (!existingRules.has(normalized) && !seenAdditions.has(normalized)) {
      additions.push(rule);
      seenAdditions.add(normalized);
    }
  }

  if (additions.length === 0) {
    return {
      exists: true,
      targetPath,
      additions: [],
      content: existingContent,
      hasChanges: false
    };
  }

  const trimmedExisting = existingContent.replace(/\s+$/, "");
  const mergedContent = `${trimmedExisting}\n\n# Added by RepoReady\n${additions.join("\n")}\n`;

  return {
    exists: true,
    targetPath,
    additions,
    content: mergedContent,
    hasChanges: true
  };
}

/**
 * Writes the planned .gitignore content to disk.
 * @param {string} targetPath
 * @param {string} content
 */
export async function writeGitignore(targetPath, content) {
  await writeFile(targetPath, content, "utf8");
}
