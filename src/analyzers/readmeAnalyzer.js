import { readFile } from "node:fs/promises";
import path from "node:path";

const MIN_README_LENGTH = 200;

/**
 * Finds the root-level README file in the scan result, if present.
 * @param {string[]} files
 * @returns {string | null}
 */
function findReadmeFile(files) {
  const candidates = new Set(["readme.md", "readme", "readme.txt", "readme.rst"]);
  for (const file of files) {
    if (!file.includes("/") && !file.includes("\\") && candidates.has(file.toLowerCase())) {
      return file;
    }
  }
  return null;
}

/**
 * Checks whether a README contains expected sections using case-insensitive
 * Markdown heading / label matching.
 * @param {string} content
 * @returns {string[]} List of missing section names.
 */
function findMissingSections(content) {
  const missing = [];
  const lines = content.split(/\r?\n/);

  const hasTitle = lines.some((line) => /^#\s+\S+/.test(line.trim()));
  if (!hasTitle) {
    missing.push("title");
  }

  const hasDescriptionHeading = lines.some((line) =>
    /^#{1,6}\s*(description|overview|about)\b/i.test(line.trim())
  );
  // Treat a non-heading paragraph of >= 30 chars as a valid description if no explicit heading exists.
  const hasIntroParagraph = lines.some(
    (line) => !line.trim().startsWith("#") && line.trim().length >= 30
  );
  if (!hasDescriptionHeading && !hasIntroParagraph) {
    missing.push("description");
  }

  const hasInstallation = lines.some((line) =>
    /^#{1,6}\s*(installation|install|setup|getting started)\b/i.test(line.trim())
  );
  if (!hasInstallation) {
    missing.push("installation");
  }

  const hasUsage = lines.some((line) =>
    /^#{1,6}\s*(usage|examples?|how to use|running)\b/i.test(line.trim())
  );
  if (!hasUsage) {
    missing.push("usage");
  }

  const hasLicense = lines.some((line) =>
    /^#{1,6}\s*(license|licensing)\b/i.test(line.trim())
  );
  if (!hasLicense) {
    missing.push("license");
  }

  return missing;
}

/**
 * Independent README analyzer: checks README presence, length, and key sections.
 * @param {object} scanResult
 * @returns {Promise<Array<{ id: string, severity: "error" | "warning" | "info", title: string, message: string, recommendation: string }>>}
 */
export async function analyzeReadme(scanResult) {
  const issues = [];

  if (!scanResult.keyFiles.readme) {
    issues.push({
      id: "readme-missing",
      category: "documentation",
      fixId: "readme",
      severity: "error",
      title: "Missing README file",
      message: "No README file was found at the repository root.",
      recommendation: "Add a README.md with title, description, installation, usage, and license."
    });
    return issues;
  }

  const readmeFile = findReadmeFile(scanResult.files);
  if (!readmeFile) {
    return issues;
  }

  let content = "";
  try {
    content = await readFile(path.join(scanResult.rootPath, readmeFile), "utf8");
  } catch (err) {
    issues.push({
      id: "readme-unreadable",
      category: "documentation",
      severity: "warning",
      title: "Could not read README",
      message: `Unable to read ${readmeFile}: ${err.message}`,
      recommendation: "Check file permissions and encoding on your README file."
    });
    return issues;
  }

  if (content.trim().length < MIN_README_LENGTH) {
    issues.push({
      id: "readme-too-short",
      category: "documentation",
      severity: "warning",
      title: "README is too short",
      message: `${readmeFile} has only ${content.trim().length} characters (recommended at least ${MIN_README_LENGTH}).`,
      recommendation: "Expand the README with clear setup instructions, usage examples, and project details."
    });
  }

  const missingSections = findMissingSections(content);
  if (missingSections.length > 0) {
    issues.push({
      id: "readme-missing-sections",
      category: "documentation",
      severity: "warning",
      title: "README is missing recommended sections",
      message: `Missing sections in ${readmeFile}: ${missingSections.join(", ")}.`,
      recommendation: `Add headings for: ${missingSections.join(", ")}.`
    });
  }

  return issues;
}
