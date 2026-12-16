import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * Maps file extensions to human-readable programming/markup languages.
 */
const EXTENSION_LANGUAGES = {
  ".js": "JavaScript",
  ".mjs": "JavaScript",
  ".cjs": "JavaScript",
  ".jsx": "JavaScript",
  ".ts": "TypeScript",
  ".tsx": "TypeScript",
  ".py": "Python",
  ".java": "Java",
  ".go": "Go",
  ".html": "HTML",
  ".htm": "HTML",
  ".css": "CSS",
  ".scss": "CSS",
  ".sass": "CSS"
};

/**
 * Maps npm dependency names to framework display names.
 */
const NPM_FRAMEWORK_MAP = [
  { pkg: "next", name: "Next.js" },
  { pkg: "react", name: "React" },
  { pkg: "vue", name: "Vue" },
  { pkg: "nuxt", name: "Nuxt" },
  { pkg: "@angular/core", name: "Angular" },
  { pkg: "svelte", name: "Svelte" },
  { pkg: "express", name: "Express" },
  { pkg: "fastify", name: "Fastify" },
  { pkg: "@nestjs/core", name: "NestJS" },
  { pkg: "vite", name: "Vite" },
  { pkg: "tailwindcss", name: "Tailwind CSS" }
];

/**
 * Maps Python dependency names to framework display names.
 */
const PYTHON_FRAMEWORK_MAP = [
  { pkg: "django", name: "Django" },
  { pkg: "flask", name: "Flask" },
  { pkg: "fastapi", name: "FastAPI" }
];

/**
 * Safely reads a UTF-8 text file, returning null if it cannot be read.
 * @param {string} filePath
 * @returns {Promise<string | null>}
 */
async function safeReadText(filePath) {
  try {
    return await readFile(filePath, "utf8");
  } catch {
    return null;
  }
}

/**
 * Detects languages from file extensions in the scan result.
 * @param {string[]} files
 * @returns {string[]}
 */
function detectLanguages(files) {
  const found = new Set();
  for (const file of files) {
    const ext = path.extname(file).toLowerCase();
    if (EXTENSION_LANGUAGES[ext]) {
      found.add(EXTENSION_LANGUAGES[ext]);
    }
  }
  return Array.from(found);
}

/**
 * Summarizes file counts by top-level folder (or "(root)" for root-level files).
 * @param {string[]} files
 * @returns {Record<string, number>}
 */
function buildFolderSummary(files) {
  const summary = {};
  for (const file of files) {
    const parts = file.split(/[/\\]/);
    const topLevel = parts.length > 1 ? parts[0] : "(root)";
    summary[topLevel] = (summary[topLevel] || 0) + 1;
  }
  return summary;
}

/**
 * Detects frameworks from package.json, Python manifests, or Java/Go markers.
 * @param {object} scanResult
 * @returns {Promise<string[]>}
 */
async function detectFrameworks(scanResult) {
  const frameworks = new Set();
  const { rootPath, files, keyFiles, packageJson } = scanResult;

  // 1. Check Node.js dependencies
  if (packageJson) {
    const allDeps = {
      ...(packageJson.dependencies || {}),
      ...(packageJson.devDependencies || {})
    };

    for (const { pkg, name } of NPM_FRAMEWORK_MAP) {
      if (Object.hasOwn(allDeps, pkg)) {
        frameworks.add(name);
      }
    }
  }

  // 2. Check Python dependencies (requirements.txt / pyproject.toml / manage.py)
  const lowerFiles = new Set(files.map((file) => file.toLowerCase()));
  if (lowerFiles.has("manage.py")) {
    frameworks.add("Django");
  }

  if (keyFiles.requirementsTxt) {
    const reqContent = await safeReadText(path.join(rootPath, "requirements.txt"));
    if (reqContent) {
      const lowerReq = reqContent.toLowerCase();
      for (const { pkg, name } of PYTHON_FRAMEWORK_MAP) {
        if (lowerReq.includes(pkg)) {
          frameworks.add(name);
        }
      }
    }
  }

  if (lowerFiles.has("pyproject.toml")) {
    const pyprojectContent = await safeReadText(path.join(rootPath, "pyproject.toml"));
    if (pyprojectContent) {
      const lowerPyproject = pyprojectContent.toLowerCase();
      for (const { pkg, name } of PYTHON_FRAMEWORK_MAP) {
        if (lowerPyproject.includes(pkg)) {
          frameworks.add(name);
        }
      }
    }
  }

  // 3. Check Java Spring Boot markers
  if (lowerFiles.has("pom.xml")) {
    const pomContent = await safeReadText(path.join(rootPath, "pom.xml"));
    if (pomContent && pomContent.toLowerCase().includes("spring-boot")) {
      frameworks.add("Spring Boot");
    }
  }

  return Array.from(frameworks);
}

/**
 * Determines the primary project type from files and languages.
 * @param {object} scanResult
 * @param {string[]} languages
 * @returns {string}
 */
function detectProjectType(scanResult, languages) {
  const { files, keyFiles } = scanResult;
  const rootFilesLower = new Set(
    files
      .filter((file) => !file.includes("/") && !file.includes("\\"))
      .map((file) => file.toLowerCase())
  );

  if (keyFiles.packageJson) {
    return "Node.js";
  }
  if (
    keyFiles.requirementsTxt ||
    rootFilesLower.has("pyproject.toml") ||
    rootFilesLower.has("setup.py") ||
    rootFilesLower.has("pipfile") ||
    languages.includes("Python")
  ) {
    return "Python";
  }
  if (
    rootFilesLower.has("pom.xml") ||
    rootFilesLower.has("build.gradle") ||
    rootFilesLower.has("build.gradle.kts") ||
    languages.includes("Java")
  ) {
    return "Java";
  }
  if (rootFilesLower.has("go.mod") || languages.includes("Go")) {
    return "Go";
  }
  if (
    files.some((file) => file.toLowerCase().endsWith(".html") || file.toLowerCase().endsWith(".htm"))
  ) {
    return "Static Website";
  }
  if (languages.includes("JavaScript") || languages.includes("TypeScript")) {
    return "Node.js";
  }

  return "Unknown";
}

/**
 * Inspects a scan result and returns project metadata:
 * type, languages, frameworks, fileCount, and folderSummary.
 * @param {object} scanResult
 * @returns {Promise<{ type: string, languages: string[], frameworks: string[], fileCount: number, folderSummary: Record<string, number> }>}
 */
export async function detectProjectInfo(scanResult) {
  const languages = detectLanguages(scanResult.files);
  const type = detectProjectType(scanResult, languages);
  const frameworks = await detectFrameworks(scanResult);
  const folderSummary = buildFolderSummary(scanResult.files);

  return {
    type,
    languages,
    frameworks,
    fileCount: scanResult.files.length,
    folderSummary
  };
}

/**
 * Finds groups of non-empty duplicate files (same byte size and SHA-256 hash).
 * @param {object} scanResult
 * @returns {Promise<string[][]>}
 */
async function findDuplicateFiles(scanResult) {
  const bySize = new Map();
  for (const [file, size] of Object.entries(scanResult.fileSizes || {})) {
    if (size <= 0) continue;
    const list = bySize.get(size) || [];
    list.push(file);
    bySize.set(size, list);
  }

  const duplicateGroups = [];
  for (const candidates of bySize.values()) {
    if (candidates.length < 2) continue;

    const byHash = new Map();
    for (const file of candidates) {
      try {
        const content = await readFile(path.join(scanResult.rootPath, file));
        const hash = createHash("sha256").update(content).digest("hex");
        const group = byHash.get(hash) || [];
        group.push(file);
        byHash.set(hash, group);
      } catch {
        // Skip unreadable files safely.
      }
    }

    for (const group of byHash.values()) {
      if (group.length > 1) {
        duplicateGroups.push(group);
      }
    }
  }

  return duplicateGroups;
}

/**
 * Independent project analyzer: inspects a scan result and returns a list of issues.
 * @param {object} scanResult
 * @returns {Promise<Array<{ id: string, severity: "error" | "warning" | "info", title: string, message: string, recommendation: string }>>}
 */
export async function analyzeProject(scanResult) {
  const issues = [];

  if (scanResult.isEmpty) {
    issues.push({
      id: "project-empty",
      category: "configuration",
      severity: "warning",
      title: "Empty repository folder",
      message: "No source or configuration files were found in this directory.",
      recommendation: "Add your project files or verify you are checking the right folder."
    });
    return issues;
  }

  if (scanResult.packageJsonError) {
    issues.push({
      id: "project-invalid-package-json",
      category: "configuration",
      severity: "error",
      title: "Invalid package.json",
      message: scanResult.packageJsonError,
      recommendation: "Fix the JSON syntax errors in package.json."
    });
  }

  const info = await detectProjectInfo(scanResult);
  if (info.type === "Unknown") {
    issues.push({
      id: "project-unknown-type",
      category: "configuration",
      severity: "info",
      title: "Unknown project type",
      message: "Could not automatically identify the project language or runtime.",
      recommendation: "Ensure standard project manifest files (e.g., package.json, requirements.txt, go.mod) are present."
    });
  }

  const duplicateGroups = await findDuplicateFiles(scanResult);
  if (duplicateGroups.length > 0) {
    const preview = duplicateGroups
      .slice(0, 3)
      .map((group) => group.join(" == "))
      .join("; ");
    const extra = duplicateGroups.length > 3 ? ` (+${duplicateGroups.length - 3} more)` : "";
    issues.push({
      id: "project-duplicate-files",
      category: "configuration",
      severity: "info",
      title: "Duplicate files detected",
      message: `Found ${duplicateGroups.length} duplicate file group(s): ${preview}${extra}.`,
      recommendation: "Review and remove redundant copies or consolidate shared files."
    });
  }

  return issues;
}
