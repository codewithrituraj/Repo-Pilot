import { readFile } from "node:fs/promises";
import path from "node:path";

const MAX_SCAN_FILE_BYTES = 1024 * 1024; // 1 MB

const BINARY_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".ico",
  ".pdf",
  ".zip",
  ".tar",
  ".gz",
  ".tgz",
  ".bin",
  ".exe",
  ".dll",
  ".so",
  ".dylib",
  ".woff",
  ".woff2",
  ".ttf",
  ".eot",
  ".mp3",
  ".mp4"
]);

const LOCK_FILENAMES = new Set([
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "gemfile.lock",
  "poetry.lock",
  "cargo.lock",
  "composer.lock"
]);

const PLACEHOLDER_REGEX =
  /^(?:your_[a-z0-9_]*|.*_here|x{4,}|changeme|example[a-z0-9_-]*|placeholder[a-z0-9_-]*|dummy[a-z0-9_-]*|test_[a-z0-9_-]*|<[^>]+>)$/i;

const SECRET_RECOMMENDATION =
  "Move the secret to a .env file, add .env to .gitignore, and rotate the key if it was ever pushed.";

/**
 * High-confidence secret patterns (error severity) and generic assignments (warning severity).
 * Regexes avoid matching their own definitions.
 */
const SECRET_PATTERNS = [
  {
    name: "AWS Access Key ID",
    severity: "error",
    regex: /\b(AKIA[0-9A-Z]{16})\b/
  },
  {
    name: "GitHub Token",
    severity: "error",
    regex: /\b((?:ghp|gho)_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/
  },
  {
    name: "OpenAI / Stripe Key",
    severity: "error",
    regex: /\b(sk_live_[0-9a-zA-Z]{20,}|sk-[A-Za-z0-9\-_]{20,})\b/
  },
  {
    name: "Google API Key",
    severity: "error",
    regex: /\b(AIza[0-9A-Za-z\-_]{35})\b/
  },
  {
    name: "Slack Token",
    severity: "error",
    regex: /\b(xox[baprs]-[0-9A-Za-z-]{10,})\b/
  },
  {
    name: "Private Key Block",
    severity: "error",
    regex: new RegExp("(-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE " + "KEY-----)")
  },
  {
    name: "JWT Token",
    severity: "error",
    regex: /\b(eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b/
  },
  {
    name: "Generic Secret Assignment",
    severity: "warning",
    regex: /\b(?:password|secret|api_key|apikey|token|secret_key|access_token|private_key)\s*[:=]\s*["']([^"'\s]{8,})["']/i
  }
];

/**
 * Masks a secret value, showing only the first 4 characters followed by ****.
 * @param {string} value
 * @returns {string}
 */
function maskSecret(value) {
  const prefix = value.slice(0, 4);
  return `${prefix}****`;
}

/**
 * Checks whether a matched value looks like an obvious placeholder.
 * @param {string} value
 * @returns {boolean}
 */
function isPlaceholder(value) {
  const trimmed = value.trim();
  if (PLACEHOLDER_REGEX.test(trimmed)) {
    return true;
  }
  const lower = trimmed.toLowerCase();
  if (
    lower.includes("your_api_key") ||
    lower.includes("changeme") ||
    lower.includes("xxxx") ||
    lower === "example"
  ) {
    return true;
  }
  return false;
}

/**
 * Checks whether a file should be skipped by the content secret scanner.
 * @param {string} relativePath
 * @param {number} size
 * @returns {boolean}
 */
function shouldSkipFile(relativePath, size) {
  if (size <= 0 || size > MAX_SCAN_FILE_BYTES) {
    return true;
  }

  const base = path.basename(relativePath).toLowerCase();
  if (LOCK_FILENAMES.has(base)) {
    return true;
  }
  if (base === ".env" || base.startsWith(".env.")) {
    return true;
  }

  const ext = path.extname(base);
  if (BINARY_EXTENSIONS.has(ext)) {
    return true;
  }

  return false;
}

/**
 * Scans a single file's text line by line for secret patterns.
 * Skips lines containing "repopilot-ignore" and masks matched values.
 * @param {string} relativePath
 * @param {string} content
 * @returns {Array<{ file: string, line: number, type: string, severity: "error" | "warning", preview: string }>}
 */
function scanTextForSecrets(relativePath, content) {
  const findings = [];
  const lines = content.split(/\r?\n/);

  for (let index = 0; index < lines.length; index += 1) {
    const lineText = lines[index];
    if (lineText.includes("repopilot-ignore")) {
      continue;
    }

    for (const pattern of SECRET_PATTERNS) {
      const match = pattern.regex.exec(lineText);
      if (!match) continue;

      const secretValue = match[1] || match[0];
      if (isPlaceholder(secretValue)) {
        break;
      }

      findings.push({
        file: relativePath,
        line: index + 1,
        type: pattern.name,
        severity: pattern.severity,
        preview: maskSecret(secretValue)
      });
      break;
    }
  }

  return findings;
}

/**
 * Formats findings of a given severity into a single standardized issue.
 * @param {"error" | "warning"} severity
 * @param {Array<object>} findings
 * @returns {{ id: string, severity: "error" | "warning", title: string, message: string, recommendation: string }}
 */
function buildIssueForSeverity(severity, findings) {
  const previewList = findings
    .slice(0, 5)
    .map((f) => `${f.file}:${f.line} (${f.type}: ${f.preview})`)
    .join("; ");
  const extra = findings.length > 5 ? ` (+${findings.length - 5} more)` : "";

  if (severity === "error") {
    return {
      id: "secret-exposed",
      category: "security",
      severity: "error",
      title: "Hardcoded secrets or keys detected",
      message: `Found ${findings.length} potential secret(s): ${previewList}${extra}.`,
      recommendation: SECRET_RECOMMENDATION,
      findings
    };
  }

  return {
    id: "secret-generic-assignment",
    category: "security",
    severity: "warning",
    title: "Potential hardcoded password or token assignment",
    message: `Found ${findings.length} generic secret assignment(s): ${previewList}${extra}.`,
    recommendation: SECRET_RECOMMENDATION,
    findings
  };
}

/**
 * Independent secret scanner analyzer: inspects text files line by line for
 * hardcoded keys, tokens, and password assignments without exposing full secrets.
 * @param {object} scanResult
 * @returns {Promise<Array<{ id: string, severity: "error" | "warning" | "info", title: string, message: string, recommendation: string }>>}
 */
export async function analyzeSecrets(scanResult) {
  if (scanResult.config?.["secret-scanner"] === false) {
    return [];
  }

  const findings = [];

  for (const relativePath of scanResult.files) {
    const size = scanResult.fileSizes?.[relativePath] ?? 0;
    if (shouldSkipFile(relativePath, size)) {
      continue;
    }

    try {
      const content = await readFile(path.join(scanResult.rootPath, relativePath), "utf8");
      if (content.includes("\u0000")) {
        continue;
      }
      findings.push(...scanTextForSecrets(relativePath, content));
    } catch {
      // Skip unreadable files safely.
    }
  }

  const issues = [];
  const errorFindings = findings.filter((f) => f.severity === "error");
  const warningFindings = findings.filter((f) => f.severity === "warning");

  if (errorFindings.length > 0) {
    issues.push(buildIssueForSeverity("error", errorFindings));
  }
  if (warningFindings.length > 0) {
    issues.push(buildIssueForSeverity("warning", warningFindings));
  }

  return issues;
}
