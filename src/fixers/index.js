import { planEnvExampleFix } from "./envExampleFixer.js";
import { planGitignoreFix } from "./gitignoreFixer.js";
import { planLicenseFix } from "./licenseFixer.js";
import { planReadmeFix } from "./readmeFixer.js";
import { planTestScriptFix } from "./testScriptFixer.js";

/**
 * Registry of all independent repository fixers.
 */
export const FIXERS = [
  { fixId: "license", plan: planLicenseFix },
  { fixId: "gitignore", plan: planGitignoreFix },
  { fixId: "env-example", plan: planEnvExampleFix },
  { fixId: "readme", plan: planReadmeFix },
  { fixId: "test-script", plan: planTestScriptFix }
];

/**
 * Plans all applicable safe fixes, optionally filtered by --only <fixId>.
 * @param {object} context
 * @param {object} context.scanResult
 * @param {object} context.projectInfo
 * @param {Array<object>} context.issues
 * @param {string} [context.only]
 * @param {string} [context.author]
 * @returns {Promise<Array<object>>}
 */
export async function planFixes({ scanResult, projectInfo, issues, only, author }) {
  const targetFixers = only
    ? FIXERS.filter((fixer) => fixer.fixId === only)
    : FIXERS;

  if (only && targetFixers.length === 0) {
    const available = FIXERS.map((f) => f.fixId).join(", ");
    throw new Error(`Unknown fixId "${only}". Available fixers: ${available}`);
  }

  const planned = [];
  for (const fixer of targetFixers) {
    const plan = await fixer.plan({ scanResult, projectInfo, issues, author });
    if (plan) {
      planned.push(plan);
    }
  }

  return planned;
}

/**
 * Applies planned fixes one by one. If a file cannot be written, captures the
 * error and continues with the remaining fixes.
 * @param {Array<object>} plannedFixes
 * @returns {Promise<{ applied: Array<object>, errors: Array<{ fixId: string, targetPath: string, message: string }> }>}
 */
export async function applyFixes(plannedFixes) {
  const applied = [];
  const errors = [];

  for (const fix of plannedFixes) {
    try {
      await fix.apply();
      applied.push(fix);
    } catch (err) {
      errors.push({
        fixId: fix.fixId,
        targetPath: fix.targetPath,
        message: err instanceof Error ? err.message : String(err)
      });
    }
  }

  return { applied, errors };
}
