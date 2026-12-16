/**
 * Central scoring configuration: severity deduction weights and category definitions.
 */
export const SCORING_CONFIG = {
  severityWeights: {
    error: 15,
    warning: 7,
    info: 2
  },
  categories: [
    { key: "documentation", label: "Documentation" },
    { key: "git", label: "Git" },
    { key: "security", label: "Security" },
    { key: "testing", label: "Testing" },
    { key: "configuration", label: "Configuration" }
  ]
};

/**
 * Points deducted per issue severity.
 */
export const SEVERITY_WEIGHTS = SCORING_CONFIG.severityWeights;

/**
 * Ordered list of category keys.
 */
export const CATEGORY_KEYS = SCORING_CONFIG.categories.map((c) => c.key);

/**
 * Mapping from category key to display label.
 */
export const CATEGORY_LABELS = Object.fromEntries(
  SCORING_CONFIG.categories.map((c) => [c.key, c.label])
);

/**
 * Maps a numeric health score (0-100) to a human-readable label.
 * @param {number} score
 * @returns {"Excellent" | "Good" | "Needs work" | "Poor"}
 */
export function getScoreLabel(score) {
  if (score >= 90) return "Excellent";
  if (score >= 70) return "Good";
  if (score >= 50) return "Needs work";
  return "Poor";
}

/**
 * Calculates per-category scores and overall repository health score.
 * Each category starts at 100, subtracts points per severity, and clamps at 0.
 * Overall score is the rounded average of category scores when categorized issues
 * are present, falling back to direct severity deduction for uncategorized inputs.
 * @param {Array<{ severity: "error" | "warning" | "info", category?: string }>} [issues=[]]
 * @returns {{
 *   score: number,
 *   label: string,
 *   counts: { error: number, warning: number, info: number },
 *   categories: Record<string, { score: number, label: string, counts: { error: number, warning: number, info: number } }>,
 *   weakestCategory: { key: string, label: string, score: number } | null
 * }}
 */
export function calculateScore(issues = []) {
  const weights = SCORING_CONFIG.severityWeights;
  const counts = { error: 0, warning: 0, info: 0 };
  const rawCategoryScores = {};
  const categoryCounts = {};

  for (const { key } of SCORING_CONFIG.categories) {
    rawCategoryScores[key] = 100;
    categoryCounts[key] = { error: 0, warning: 0, info: 0 };
  }

  let legacyScore = 100;
  let hasCategorizedIssue = false;

  for (const issue of issues) {
    const severity = issue?.severity;
    const hasValidSeverity = Object.hasOwn(weights, severity);
    if (hasValidSeverity) {
      counts[severity] += 1;
      legacyScore -= weights[severity];
    }

    const category = issue?.category;
    if (category && Object.hasOwn(rawCategoryScores, category)) {
      hasCategorizedIssue = true;
      if (hasValidSeverity) {
        categoryCounts[category][severity] += 1;
        rawCategoryScores[category] -= weights[severity];
      }
    }
  }

  const categories = {};
  let totalCategoryScore = 0;
  let weakestCategory = null;

  for (const { key, label } of SCORING_CONFIG.categories) {
    const catScore = Math.max(0, rawCategoryScores[key]);
    categories[key] = {
      score: catScore,
      label: getScoreLabel(catScore),
      counts: categoryCounts[key]
    };
    totalCategoryScore += catScore;

    if (!weakestCategory || catScore < weakestCategory.score) {
      weakestCategory = { key, label, score: catScore };
    }
  }

  const overallScore = hasCategorizedIssue
    ? Math.round(totalCategoryScore / SCORING_CONFIG.categories.length)
    : Math.max(0, legacyScore);

  return {
    score: overallScore,
    label: getScoreLabel(overallScore),
    counts,
    categories,
    weakestCategory: weakestCategory && weakestCategory.score < 100 ? weakestCategory : null
  };
}

/**
 * Formats a local Markdown badge line for the given score result without making
 * any network requests.
 * @param {{ score: number, label: string }} scoreResult
 * @returns {string}
 */
export function formatScoreBadge(scoreResult) {
  const score = Math.max(0, Math.min(100, Math.round(scoreResult?.score ?? 0)));
  const label = scoreResult?.label || getScoreLabel(score);

  let color = "red";
  if (score >= 90) {
    color = "brightgreen";
  } else if (score >= 70) {
    color = "yellow";
  } else if (score >= 50) {
    color = "orange";
  }

  const badgeText = encodeURIComponent(`${score}/100 ${label}`);
  return `![RepoPilot Score](https://img.shields.io/badge/RepoPilot-${badgeText}-${color})`;
}
