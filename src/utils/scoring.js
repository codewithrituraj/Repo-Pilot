/**
 * Points deducted per issue severity.
 */
export const SEVERITY_WEIGHTS = {
  error: 15,
  warning: 7,
  info: 2
};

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
 * Calculates the repository health score from a list of issues.
 * Starts at 100, subtracts points per severity, and clamps at 0.
 * @param {Array<{ severity: "error" | "warning" | "info" }>} [issues=[]]
 * @returns {{ score: number, label: string, counts: { error: number, warning: number, info: number } }}
 */
export function calculateScore(issues = []) {
  const counts = { error: 0, warning: 0, info: 0 };
  let score = 100;

  for (const issue of issues) {
    const severity = issue.severity;
    if (Object.hasOwn(SEVERITY_WEIGHTS, severity)) {
      counts[severity] += 1;
      score -= SEVERITY_WEIGHTS[severity];
    }
  }

  const clampedScore = Math.max(0, score);
  return {
    score: clampedScore,
    label: getScoreLabel(clampedScore),
    counts
  };
}
