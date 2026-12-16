import { readFile } from "node:fs/promises";
import path from "node:path";

const FIVE_MB_BYTES = 5 * 1024 * 1024;

/**
 * Checks whether a relative file path looks like a sensitive credential or key file.
 * @param {string} relativePath
 * @returns {boolean}
 */
function isSensitiveFile(relativePath) {
  const base = path.basename(relativePath).toLowerCase();
  if (base.endsWith(".pem") || base.endsWith(".p12") || base.endsWith(".pfx")) {
    return true;
  }
  if (base === "id_rsa" || base === "id_dsa" || base === "id_ed25519") {
    return true;
  }
  if (base === "credentials.json" || base.startsWith("secrets.")) {
    return true;
  }
  return false;
}

/**
 * Parses .gitignore into normalized non-empty rule lines.
 * @param {string} content
 * @returns {string[]}
 */
function parseGitignoreRules(content) {
  return content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));
}

/**
 * Checks if any rule in .gitignore covers a target pattern (like ".env" or "node_modules").
 * @param {string[]} rules
 * @param {string[]} patterns
 * @returns {boolean}
 */
function hasIgnoreRule(rules, patterns) {
  return rules.some((rule) => {
    const cleaned = rule.replace(/^\//, "").replace(/\/\*?$/, "").toLowerCase();
    return patterns.some((pattern) => cleaned === pattern || cleaned.startsWith(`${pattern}.`));
  });
}

/**
 * Independent Git & security hygiene analyzer.
 * @param {object} scanResult
 * @returns {Promise<Array<{ id: string, severity: "error" | "warning" | "info", title: string, message: string, recommendation: string }>>}
 */
export async function analyzeGit(scanResult) {
  const issues = [];

  if (!scanResult.hasGitDir) {
    issues.push({
      id: "git-not-initialized",
      category: "git",
      severity: "info",
      title: "Not a Git repository",
      message: "No .git directory was found in this folder.",
      recommendation: 'Run "git init" to initialize version control.'
    });
  }

  let gitignoreRules = [];
  if (!scanResult.keyFiles.gitignore) {
    issues.push({
      id: "git-missing-gitignore",
      category: "git",
      fixId: "gitignore",
      severity: "warning",
      title: "Missing .gitignore file",
      message: "No .gitignore file was found at the repository root.",
      recommendation: "Create a .gitignore file to exclude dependencies, build outputs, and secrets."
    });
  } else {
    try {
      const content = await readFile(path.join(scanResult.rootPath, ".gitignore"), "utf8");
      gitignoreRules = parseGitignoreRules(content);
    } catch {
      gitignoreRules = [];
    }
  }

  // Check if .env is present without being ignored.
  const envIgnored = hasIgnoreRule(gitignoreRules, [".env", ".env*", "*.env"]);
  if (scanResult.keyFiles.env && !envIgnored) {
    issues.push({
      id: "git-env-not-ignored",
      category: "security",
      fixId: "gitignore",
      severity: "error",
      title: ".env file is not ignored by Git",
      message: "A .env file exists in the repository and is not covered by .gitignore.",
      recommendation: 'Add ".env" and ".env.*" to your .gitignore to prevent committing secrets.'
    });
  }

  // Check if node_modules or common build folders are missing from .gitignore.
  if (scanResult.keyFiles.gitignore) {
    const missingIgnores = [];
    if (scanResult.keyFiles.packageJson && !hasIgnoreRule(gitignoreRules, ["node_modules"])) {
      missingIgnores.push("node_modules/");
    }
    if (!hasIgnoreRule(gitignoreRules, ["dist", "build"])) {
      missingIgnores.push("dist/ or build/");
    }
    if (missingIgnores.length > 0) {
      issues.push({
        id: "git-missing-ignore-rules",
        category: "git",
        fixId: "gitignore",
        severity: "warning",
        title: ".gitignore is missing common ignore rules",
        message: `Consider ignoring: ${missingIgnores.join(", ")}.`,
        recommendation: `Add ${missingIgnores.join(" and ")} to your .gitignore file.`
      });
    }
  }

  // Check for sensitive files such as private keys or credential dumps.
  const sensitiveFiles = scanResult.files.filter(isSensitiveFile);
  if (sensitiveFiles.length > 0) {
    issues.push({
      id: "git-sensitive-files",
      category: "security",
      severity: "error",
      title: "Sensitive files detected",
      message: `Found potentially sensitive file(s): ${sensitiveFiles.join(", ")}.`,
      recommendation: "Remove sensitive keys/credentials from the repository and add them to .gitignore."
    });
  }

  // Check for oversized files using configured maxFileSizeMB (default 5 MB).
  const maxFileSizeMB = scanResult.config?.maxFileSizeMB ?? 5;
  const maxBytes = maxFileSizeMB * 1024 * 1024;
  const largeFiles = Object.entries(scanResult.fileSizes)
    .filter(([, size]) => size > maxBytes)
    .map(([file, size]) => `${file} (${(size / (1024 * 1024)).toFixed(1)} MB)`);

  if (largeFiles.length > 0) {
    issues.push({
      id: "git-large-files",
      category: "git",
      severity: "warning",
      title: `Large files over ${maxFileSizeMB} MB detected`,
      message: `Found large file(s): ${largeFiles.join(", ")}.`,
      recommendation: "Avoid committing large binaries directly to Git; use Git LFS or external storage."
    });
  }

  return issues;
}
