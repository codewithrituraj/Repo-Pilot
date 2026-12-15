import path from "node:path";
import chalk from "chalk";

const SEVERITY_ORDER = {
  error: 0,
  warning: 1,
  info: 2
};

/**
 * Colors a score value based on its health tier.
 * @param {number} score
 * @param {string} text
 * @returns {string}
 */
function colorScore(score, text) {
  if (score >= 90) return chalk.green.bold(text);
  if (score >= 70) return chalk.cyan.bold(text);
  if (score >= 50) return chalk.yellow.bold(text);
  return chalk.red.bold(text);
}

/**
 * Formats a check symbol colored by status.
 * @param {"pass" | "warning" | "error" | "info"} status
 * @returns {string}
 */
function formatSymbol(status) {
  if (status === "pass") return chalk.green("✓");
  if (status === "error") return chalk.red("✗");
  return chalk.yellow("!");
}

/**
 * Builds high-level check rows showing passed (✓), warning (!), or error (✗) status.
 * @param {object} scanResult
 * @param {Array<object>} issues
 * @returns {Array<{ status: "pass" | "warning" | "error", label: string, detail: string }>}
 */
function buildCheckSummary(scanResult, issues) {
  const issueById = new Map(issues.map((issue) => [issue.id, issue]));
  const checks = [];

  // 1. README check
  if (issueById.has("readme-missing")) {
    checks.push({ status: "error", label: "README", detail: "Missing README file" });
  } else if (issueById.has("readme-too-short") || issueById.has("readme-missing-sections")) {
    checks.push({ status: "warning", label: "README", detail: "Present, needs improvement" });
  } else {
    checks.push({ status: "pass", label: "README", detail: "Present and well-structured" });
  }

  // 2. LICENSE check
  if (issueById.has("package-missing-license")) {
    checks.push({ status: "warning", label: "LICENSE", detail: "Missing LICENSE file" });
  } else {
    checks.push({ status: "pass", label: "LICENSE", detail: "Present" });
  }

  // 3. Git & .gitignore check
  if (issueById.has("git-missing-gitignore")) {
    checks.push({ status: "warning", label: ".gitignore", detail: "Missing .gitignore file" });
  } else if (issueById.has("git-missing-ignore-rules")) {
    checks.push({ status: "warning", label: ".gitignore", detail: "Missing common ignore rules" });
  } else {
    checks.push({ status: "pass", label: ".gitignore", detail: "Configured" });
  }

  // 4. Secrets & .env security check
  if (issueById.has("git-env-not-ignored") || issueById.has("git-sensitive-files")) {
    checks.push({ status: "error", label: "Secrets", detail: "Exposed .env or sensitive files" });
  } else {
    checks.push({ status: "pass", label: "Secrets", detail: "No exposed secrets detected" });
  }

  // 5. Large files check
  if (issueById.has("git-large-files")) {
    checks.push({ status: "warning", label: "File Sizes", detail: "Files over 5 MB found" });
  } else {
    checks.push({ status: "pass", label: "File Sizes", detail: "No oversized files" });
  }

  // 6. Node.js package.json check (if applicable)
  if (scanResult.keyFiles.packageJson) {
    if (issueById.has("project-invalid-package-json")) {
      checks.push({ status: "error", label: "package.json", detail: "Invalid JSON syntax" });
    } else if (
      issueById.has("package-missing-fields") ||
      issueById.has("package-missing-test-script")
    ) {
      checks.push({ status: "warning", label: "package.json", detail: "Incomplete metadata or scripts" });
    } else {
      checks.push({ status: "pass", label: "package.json", detail: "Valid and complete" });
    }
  }

  return checks;
}

/**
 * Builds a depth-limited tree printout from a list of relative file paths.
 * @param {string[]} files
 * @param {number} [maxDepth=2]
 * @returns {string[]}
 */
export function buildDirectoryTree(files, maxDepth = 2) {
  const root = new Map();

  for (const file of files) {
    const parts = file.split(path.sep);
    let current = root;
    const limit = Math.min(parts.length, maxDepth);

    for (let i = 0; i < limit; i += 1) {
      const part = parts[i];
      const isTruncatedDir = i === maxDepth - 1 && parts.length > maxDepth;
      const key = isTruncatedDir ? `${part}/` : part;
      if (!current.has(key)) {
        current.set(key, new Map());
      }
      current = current.get(key);
    }
  }

  const lines = [];
  function renderNode(node, prefix) {
    const entries = Array.from(node.entries()).sort(([a], [b]) => a.localeCompare(b));
    entries.forEach(([name, children], index) => {
      const isLast = index === entries.length - 1;
      const connector = isLast ? "└── " : "├── ";
      const displayName = children.size > 0 && !name.endsWith("/") ? `${name}/` : name;
      lines.push(`${prefix}${connector}${displayName}`);
      if (children.size > 0) {
        const nextPrefix = prefix + (isLast ? "    " : "│   ");
        renderNode(children, nextPrefix);
      }
    });
  }

  renderNode(root, "");
  return lines;
}

/**
 * Renders the full PROJECT HEALTH REPORT to the terminal using chalk.
 * @param {object} params
 * @param {object} params.scanResult
 * @param {object} params.projectInfo
 * @param {{ score: number, label: string, counts: object }} params.scoreResult
 * @param {Array<object>} params.issues
 * @param {Array<{ analyzer: string, message: string }>} [params.analyzerErrors=[]]
 * @param {{ verbose?: boolean }} [options={}]
 */
export function printTerminalReport(
  {
    scanResult,
    projectInfo,
    scoreResult,
    issues,
    analyzerErrors = []
  },
  { verbose = false } = {}
) {
  const { score, label, counts } = scoreResult;

  console.log("");
  console.log(chalk.bold.cyan("================================================"));
  console.log(chalk.bold.cyan("             PROJECT HEALTH REPORT              "));
  console.log(chalk.bold.cyan("================================================"));
  console.log(`${chalk.bold("Path:")}        ${scanResult.rootPath}`);
  console.log(`${chalk.bold("Project:")}     ${projectInfo.type} (${projectInfo.fileCount} files)`);
  console.log(
    `${chalk.bold("Languages:")}   ${
      projectInfo.languages.length > 0 ? projectInfo.languages.join(", ") : chalk.gray("None")
    }`
  );
  if (projectInfo.frameworks.length > 0) {
    console.log(`${chalk.bold("Frameworks:")}  ${chalk.magenta(projectInfo.frameworks.join(", "))}`);
  }
  console.log(
    `${chalk.bold("Score:")}       ${colorScore(score, `${score} / 100 (${label})`)}` +
      chalk.gray(`  [${counts.error} error, ${counts.warning} warning, ${counts.info} info]`)
  );

  console.log("");
  console.log(chalk.bold("CHECKS"));
  console.log(chalk.gray("─".repeat(48)));
  for (const check of buildCheckSummary(scanResult, issues)) {
    console.log(
      `  ${formatSymbol(check.status)} ${chalk.bold(check.label.padEnd(14))} ${chalk.gray(check.detail)}`
    );
  }

  console.log("");
  console.log(chalk.bold("RECOMMENDED ACTIONS"));
  console.log(chalk.gray("─".repeat(48)));

  if (issues.length === 0) {
    console.log(chalk.green("  ✓ Everything looks great! No recommended actions."));
  } else {
    const sorted = [...issues].sort(
      (a, b) => (SEVERITY_ORDER[a.severity] ?? 3) - (SEVERITY_ORDER[b.severity] ?? 3)
    );

    sorted.forEach((issue, index) => {
      const num = `${index + 1}.`;
      const symbol = formatSymbol(issue.severity);
      const sevText =
        issue.severity === "error"
          ? chalk.red("[error]")
          : issue.severity === "warning"
            ? chalk.yellow("[warning]")
            : chalk.cyan("[info]");

      console.log(`  ${chalk.bold(num)} ${symbol} ${sevText} ${chalk.bold(issue.title)}`);
      console.log(`     ${issue.message}`);
      console.log(`     ${chalk.green("Action:")} ${issue.recommendation}`);
    });
  }

  console.log("");
  console.log(chalk.bold("PROJECT STRUCTURE"));
  console.log(chalk.gray("─".repeat(48)));
  const treeLines = buildDirectoryTree(scanResult.files, verbose ? 3 : 2);
  for (const line of treeLines) {
    console.log(`  ${chalk.gray(line)}`);
  }

  if (verbose) {
    console.log("");
    console.log(chalk.bold("VERBOSE DETAILS"));
    console.log(chalk.gray("─".repeat(48)));
    const totalKB = (scanResult.totalSize / 1024).toFixed(1);
    console.log(`  Total Size:  ${totalKB} KB`);
    console.log(
      `  Config File: ${scanResult.configExists ? "repoready.config.json (loaded)" : "None (using defaults)"}`
    );
    if (scanResult.configError) {
      console.log(`  ${chalk.yellow(`Config Warning: ${scanResult.configError}`)}`);
    }
    console.log(`  Max File MB: ${scanResult.config?.maxFileSizeMB ?? 5} MB`);
  }

  if (analyzerErrors.length > 0) {
    console.log("");
    for (const err of analyzerErrors) {
      console.log(chalk.yellow(`! Analyzer "${err.analyzer}" failed: ${err.message}`));
    }
  }

  console.log("");
}
