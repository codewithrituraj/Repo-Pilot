import { access, constants as fsConstants, readFile, stat } from "node:fs/promises";
import path from "node:path";
import fg from "fast-glob";
import { loadConfig } from "./config.js";

/**
 * Converts user-configured ignore entries into fast-glob ignore patterns.
 * @param {string[]} ignoreEntries
 * @returns {string[]}
 */
function buildIgnorePatterns(ignoreEntries = []) {
  const patterns = [...IGNORED_PATTERNS];
  for (const entry of ignoreEntries) {
    const clean = entry.trim().replace(/^\/+|\/+$/g, "");
    if (!clean) continue;
    patterns.push(`**/${clean}/**`, `**/${clean}`);
  }
  return Array.from(new Set(patterns));
}

/**
 * Directories and build artifacts ignored during repository scanning.
 * fast-glob uses forward-slash glob patterns across all platforms.
 */
const IGNORED_PATTERNS = [
  "**/node_modules/**",
  "**/.git/**",
  "**/dist/**",
  "**/build/**",
  "**/coverage/**",
  "**/.next/**",
  "**/.nuxt/**",
  "**/__pycache__/**",
  "**/.venv/**",
  "**/venv/**",
  "**/target/**",
  "**/.DS_Store"
];

/**
 * Custom error for expected, user-facing scan failures (missing path,
 * unreadable directory, etc.) so the CLI can display friendly messages.
 */
export class ScanError extends Error {
  constructor(message, code = "SCAN_ERROR") {
    super(message);
    this.name = "ScanError";
    this.code = code;
  }
}

/**
 * Converts a POSIX-style relative path from fast-glob into an OS-native path
 * for filesystem operations on Windows, macOS, and Linux.
 * @param {string} rootPath
 * @param {string} relativePath
 * @returns {string}
 */
function toAbsolutePath(rootPath, relativePath) {
  return path.join(rootPath, ...relativePath.split("/"));
}

/**
 * Checks whether a path exists and is a directory without throwing.
 * @param {string} targetPath
 * @returns {Promise<boolean>}
 */
async function directoryExists(targetPath) {
  try {
    const info = await stat(targetPath);
    return info.isDirectory();
  } catch {
    return false;
  }
}

/**
 * Safely reads and parses package.json if present at the repository root.
 * @param {string} rootPath
 * @returns {Promise<{ parsed: object | null, error: string | null }>}
 */
async function readPackageJson(rootPath) {
  const pkgPath = path.join(rootPath, "package.json");
  try {
    const raw = await readFile(pkgPath, "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { parsed: null, error: "package.json does not contain a JSON object." };
    }
    return { parsed, error: null };
  } catch (err) {
    if (err.code === "ENOENT") {
      return { parsed: null, error: null };
    }
    if (err instanceof SyntaxError) {
      return { parsed: null, error: `Invalid JSON in package.json: ${err.message}` };
    }
    return { parsed: null, error: `Could not read package.json: ${err.message}` };
  }
}

/**
 * Scans a repository directory and returns a structured summary of its files,
 * sizes, key files, and parsed package.json.
 * @param {string} [targetPath="."] - Path to the repository folder.
 * @returns {Promise<object>} Scan result object.
 */
export async function scanRepository(targetPath = ".") {
  const rootPath = path.resolve(targetPath);

  // Verify the target path exists, is a directory, and is readable.
  let rootStats;
  try {
    rootStats = await stat(rootPath);
  } catch (err) {
    if (err.code === "ENOENT") {
      throw new ScanError(`Path does not exist: ${rootPath}`, "ENOENT");
    }
    if (err.code === "EACCES" || err.code === "EPERM") {
      throw new ScanError(`Permission denied: cannot access ${rootPath}`, "EACCES");
    }
    throw new ScanError(`Unable to access path: ${rootPath}`, "ACCESS_ERROR");
  }

  if (!rootStats.isDirectory()) {
    throw new ScanError(`Path is not a directory: ${rootPath}`, "ENOTDIR");
  }

  try {
    await access(rootPath, fsConstants.R_OK);
  } catch {
    throw new ScanError(`Permission denied: no read access to ${rootPath}`, "EACCES");
  }

  // Load optional repopilot.config.json before scanning.
  const { config, exists: configExists, error: configError } = await loadConfig(rootPath);
  const ignorePatterns = buildIgnorePatterns(config.ignore);

  // List all non-ignored files as relative paths.
  let rawFiles;
  try {
    rawFiles = await fg("**/*", {
      cwd: rootPath,
      dot: true,
      onlyFiles: true,
      followSymbolicLinks: false,
      ignore: ignorePatterns
    });
  } catch (err) {
    if (err.code === "EACCES" || err.code === "EPERM") {
      throw new ScanError(`Permission denied while reading files in ${rootPath}`, "EACCES");
    }
    throw new ScanError(`Failed to scan directory: ${err.message}`, "SCAN_ERROR");
  }

  // Normalize to OS-native relative paths and sort for deterministic output.
  const files = rawFiles.map((file) => path.normalize(file)).sort();

  // Gather file sizes safely (skip unreadable entries without crashing).
  const fileSizes = {};
  let totalSize = 0;

  await Promise.all(
    rawFiles.map(async (posixRelPath) => {
      const normalizedRel = path.normalize(posixRelPath);
      const absPath = toAbsolutePath(rootPath, posixRelPath);
      try {
        const fileStat = await stat(absPath);
        fileSizes[normalizedRel] = fileStat.size;
        totalSize += fileStat.size;
      } catch {
        fileSizes[normalizedRel] = 0;
      }
    })
  );

  // Identify key repository files (case-insensitive check at root for README/LICENSE).
  const rootFilesLower = new Set(
    rawFiles
      .filter((file) => !file.includes("/"))
      .map((file) => file.toLowerCase())
  );

  const hasTestsFolder =
    rawFiles.some((file) => /^(tests?|__tests__|spec)\//i.test(file)) ||
    (await directoryExists(path.join(rootPath, "tests"))) ||
    (await directoryExists(path.join(rootPath, "test"))) ||
    (await directoryExists(path.join(rootPath, "__tests__")));

  const keyFiles = {
    readme:
      rootFilesLower.has("readme.md") ||
      rootFilesLower.has("readme") ||
      rootFilesLower.has("readme.txt") ||
      rootFilesLower.has("readme.rst"),
    license:
      rootFilesLower.has("license") ||
      rootFilesLower.has("license.md") ||
      rootFilesLower.has("license.txt") ||
      rootFilesLower.has("copying"),
    gitignore: rootFilesLower.has(".gitignore"),
    env: rawFiles.some((file) => path.posix.basename(file) === ".env"),
    envExample:
      rootFilesLower.has(".env.example") ||
      rootFilesLower.has(".env.sample") ||
      rootFilesLower.has(".env.template"),
    packageJson: rootFilesLower.has("package.json"),
    requirementsTxt: rootFilesLower.has("requirements.txt"),
    testsFolder: hasTestsFolder
  };

  const hasGitDir = await directoryExists(path.join(rootPath, ".git"));
  const { parsed: packageJson, error: packageJsonError } = keyFiles.packageJson
    ? await readPackageJson(rootPath)
    : { parsed: null, error: null };

  return {
    rootPath,
    files,
    fileSizes,
    totalSize,
    isEmpty: files.length === 0,
    hasGitDir,
    keyFiles,
    packageJson,
    packageJsonError,
    config,
    configExists,
    configError
  };
}
