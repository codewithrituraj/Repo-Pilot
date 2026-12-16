import { access, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Builds the structured JSON report payload.
 * @param {object} params
 * @param {object} params.scanResult
 * @param {object} params.projectInfo
 * @param {object} params.scoreResult
 * @param {Array<object>} params.issues
 * @param {Array<object>} [params.analyzerErrors=[]]
 * @returns {object}
 */
export function buildJsonReport({
  scanResult,
  projectInfo,
  scoreResult,
  issues,
  analyzerErrors = []
}) {
  return {
    rootPath: scanResult.rootPath,
    generatedAt: new Date().toISOString(),
    project: projectInfo,
    keyFiles: scanResult.keyFiles,
    score: scoreResult,
    categories: scoreResult?.categories || {},
    issues,
    analyzerErrors
  };
}

/**
 * Formats a report payload as pretty-printed JSON.
 * @param {object} reportData
 * @returns {string}
 */
export function formatJsonReport(reportData) {
  return JSON.stringify(reportData, null, 2);
}

/**
 * Checks if a file already exists at targetPath.
 * @param {string} targetPath
 * @returns {Promise<boolean>}
 */
async function fileExists(targetPath) {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Writes the JSON report to disk. Refuses to overwrite an existing file
 * unless overwrite is explicitly allowed.
 * @param {string} outFile
 * @param {object} reportData
 * @param {object} [options]
 * @param {boolean} [options.overwrite=false]
 * @returns {Promise<{ writtenPath: string }>}
 */
export async function saveJsonReport(outFile, reportData, { overwrite = false } = {}) {
  const resolvedPath = path.resolve(outFile);
  if (!overwrite && (await fileExists(resolvedPath))) {
    throw new Error(`Refusing to overwrite existing file: ${resolvedPath}`);
  }

  await writeFile(resolvedPath, `${formatJsonReport(reportData)}\n`, "utf8");
  return { writtenPath: resolvedPath };
}
