import { analyzeGit } from "./gitAnalyzer.js";
import { analyzePackage } from "./packageAnalyzer.js";
import { analyzeProject } from "./projectAnalyzer.js";
import { analyzeReadme } from "./readmeAnalyzer.js";
import { analyzeSecrets } from "./secretAnalyzer.js";

/**
 * Registry of all active repository analyzers.
 * Add new analyzers here (one entry) and they will run automatically.
 */
export const ANALYZERS = [
  { name: "project", run: analyzeProject },
  { name: "readme", run: analyzeReadme },
  { name: "git", run: analyzeGit },
  { name: "package", run: analyzePackage },
  { name: "secrets", run: analyzeSecrets }
];

/**
 * Runs all registered analyzers against a scan result and merges their issues.
 * If an individual analyzer throws, the error is captured and the remaining
 * analyzers continue to execute.
 * @param {object} scanResult
 * @param {Array<{ name: string, run: Function }>} [registry=ANALYZERS]
 * @returns {Promise<{ issues: Array<object>, analyzerErrors: Array<{ analyzer: string, message: string }> }>}
 */
export async function runAllAnalyzers(scanResult, registry = ANALYZERS) {
  const issues = [];
  const analyzerErrors = [];

  for (const analyzer of registry) {
    try {
      const result = await analyzer.run(scanResult);
      if (Array.isArray(result)) {
        issues.push(...result);
      }
    } catch (err) {
      analyzerErrors.push({
        analyzer: analyzer.name,
        message: err instanceof Error ? err.message : String(err)
      });
    }
  }

  const disabledChecks = new Set(scanResult.config?.disabledChecks || []);
  const severityOverrides = scanResult.config?.severityOverrides || {};

  const filteredIssues = issues
    .filter((issue) => !disabledChecks.has(issue.id))
    .map((issue) => {
      const override = severityOverrides[issue.id];
      return override ? { ...issue, severity: override } : issue;
    });

  return { issues: filteredIssues, analyzerErrors };
}
