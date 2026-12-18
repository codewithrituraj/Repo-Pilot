import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import chalk from "chalk";
import { Command } from "commander";
import ora from "ora";
import { runAllAnalyzers } from "./analyzers/index.js";
import { detectProjectInfo } from "./analyzers/projectAnalyzer.js";
import { applyFixes, planFixes } from "./fixers/index.js";
import { planGitignoreUpdate, writeGitignore } from "./generators/gitignoreGenerator.js";
import { planReadmeCreate, writeReadme } from "./generators/readmeGenerator.js";
import { buildJsonReport, formatJsonReport, saveJsonReport } from "./reports/jsonReport.js";
import { printTerminalReport } from "./reports/terminalReport.js";
import { planConfigInit, writeConfigFile } from "./utils/config.js";
import { askTextInput, confirmAction, printFilePreview } from "./utils/formatter.js";
import {
  getPreCommitHookStatus,
  HookError,
  installPreCommitHook,
  runHookCheck,
  uninstallPreCommitHook
} from "./utils/gitHook.js";
import { ScanError, scanRepository } from "./utils/scanner.js";
import { calculateScore, formatScoreBadge } from "./utils/scoring.js";
import { runSelfUpdate } from "./utils/updater.js";

// Resolve package.json relative to this file so it works from any working directory.
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const packageJsonPath = path.resolve(__dirname, "..", "package.json");
const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf8"));

/**
 * Shared helper that scans a repository, detects project info, runs all
 * analyzers, and computes the health score.
 * @param {string} targetPath
 * @param {{ silent?: boolean }} [options]
 */
async function analyzeTarget(targetPath = ".", { silent = false } = {}) {
  const spinner = silent ? null : ora("Scanning repository...").start();

  try {
    const scanResult = await scanRepository(targetPath);

    if (scanResult.isEmpty) {
      if (spinner) {
        spinner.warn(chalk.yellow("Scan complete — folder is empty."));
      }
      return { scanResult, empty: true };
    }

    if (spinner) {
      spinner.text = "Running analyzers...";
    }
    const projectInfo = await detectProjectInfo(scanResult);
    const { issues, analyzerErrors } = await runAllAnalyzers(scanResult);
    const scoreResult = calculateScore(issues);

    if (spinner) {
      spinner.succeed("Repository analysis complete.");
    }

    return {
      scanResult,
      projectInfo,
      issues,
      analyzerErrors,
      scoreResult,
      empty: false
    };
  } catch (err) {
    if (spinner) {
      spinner.fail(chalk.red("Scan failed."));
    }
    throw err;
  }
}

/**
 * Handles friendly error reporting without stack traces.
 * @param {unknown} err
 */
function handleCliError(err) {
  if (err instanceof ScanError || err instanceof HookError) {
    console.error(chalk.red(err.message));
  } else {
    const message = err instanceof Error ? err.message : String(err);
    console.error(chalk.red(`Error: ${message}`));
  }
  process.exitCode = 1;
}

/**
 * Runs the `check` command against the given folder path.
 * Exits with code 1 if any error-level issue is found.
 * @param {string} [targetPath="."]
 * @param {{ json?: boolean, badge?: boolean, verbose?: boolean }} [options={}]
 */
async function handleCheck(targetPath = ".", options = {}) {
  if (options.hook) {
    try {
      const { exitCode } = await runHookCheck(targetPath);
      process.exitCode = exitCode;
    } catch (err) {
      handleCliError(err);
    }
    return;
  }

  const isJsonOutput = Boolean(options.json);
  const isBadgeOutput = Boolean(options.badge);

  try {
    const analysis = await analyzeTarget(targetPath, { silent: isJsonOutput || isBadgeOutput });

    if (analysis.empty) {
      if (isBadgeOutput) {
        console.log(formatScoreBadge(calculateScore([])));
      } else if (isJsonOutput) {
        console.log(
          formatJsonReport({
            rootPath: analysis.scanResult.rootPath,
            generatedAt: new Date().toISOString(),
            isEmpty: true,
            score: calculateScore([]),
            issues: []
          })
        );
      } else {
        console.log(chalk.gray(`Path: ${analysis.scanResult.rootPath}`));
        console.log(chalk.yellow("No files were found in this directory."));
      }
      return;
    }

    if (isBadgeOutput) {
      console.log(formatScoreBadge(analysis.scoreResult));
    } else if (isJsonOutput) {
      console.log(formatJsonReport(buildJsonReport(analysis)));
    } else {
      printTerminalReport(analysis, { verbose: Boolean(options.verbose) });
    }

    const hasErrorIssue = analysis.issues.some((issue) => issue.severity === "error");
    if (hasErrorIssue) {
      process.exitCode = 1;
    }
  } catch (err) {
    handleCliError(err);
  }
}

/**
 * Runs the `report` command with optional --json and --out <file> flags.
 * @param {string} [targetPath="."]
 * @param {{ json?: boolean, out?: string }} [options={}]
 */
async function handleReport(targetPath = ".", options = {}) {
  const isJsonOutput = Boolean(options.json);

  try {
    const analysis = await analyzeTarget(targetPath, { silent: isJsonOutput });

    if (analysis.empty) {
      if (isJsonOutput) {
        const emptyReport = {
          rootPath: analysis.scanResult.rootPath,
          generatedAt: new Date().toISOString(),
          isEmpty: true,
          score: calculateScore([]),
          issues: []
        };
        if (options.out) {
          await saveJsonReport(options.out, emptyReport);
        }
        console.log(formatJsonReport(emptyReport));
      } else {
        console.log(chalk.gray(`Path: ${analysis.scanResult.rootPath}`));
        console.log(chalk.yellow("No files were found in this directory."));
      }
      return;
    }

    const reportData = buildJsonReport(analysis);

    if (options.out) {
      const { writtenPath } = await saveJsonReport(options.out, reportData);
      if (!isJsonOutput) {
        console.log(chalk.green(`✔ Report saved to ${writtenPath}`));
      }
    }

    if (isJsonOutput) {
      console.log(formatJsonReport(reportData));
    } else if (!options.out) {
      printTerminalReport(analysis);
    }
  } catch (err) {
    handleCliError(err);
  }
}

/**
 * Runs the `gitignore` command: detects project type, previews changes,
 * and creates or merges .gitignore without duplicating rules.
 * @param {string} [targetPath="."]
 * @param {{ dryRun?: boolean, yes?: boolean }} [options={}]
 */
async function handleGitignore(targetPath = ".", options = {}) {
  try {
    const scanResult = await scanRepository(targetPath);
    const projectInfo = await detectProjectInfo(scanResult);
    const plan = await planGitignoreUpdate(scanResult.rootPath, projectInfo.type);

    if (!plan.hasChanges) {
      console.log(chalk.green("✔ .gitignore already includes all recommended rules for this project."));
      return;
    }

    if (plan.exists) {
      console.log(chalk.cyan(`Detected ${projectInfo.type} project. Lines to add to .gitignore:`));
      printFilePreview(".gitignore additions", plan.additions.join("\n"));
    } else {
      console.log(chalk.cyan(`Detected ${projectInfo.type} project. New .gitignore preview:`));
      printFilePreview(".gitignore", plan.content);
    }

    if (options.dryRun) {
      console.log(chalk.yellow("Dry run: no files were modified."));
      return;
    }

    const promptMessage = plan.exists
      ? `Merge ${plan.additions.length} rule(s) into ${plan.targetPath}?`
      : `Create ${plan.targetPath}?`;
    const confirmed = await confirmAction(promptMessage, { yes: Boolean(options.yes) });
    if (!confirmed) {
      console.log(chalk.gray("Aborted. No files were modified."));
      return;
    }

    await writeGitignore(plan.targetPath, plan.content);
    console.log(chalk.green(`✔ Saved ${plan.targetPath}`));
  } catch (err) {
    handleCliError(err);
  }
}

/**
 * Runs the `readme` command: generates a README.md preview and asks before writing.
 * @param {string} [targetPath="."]
 * @param {{ dryRun?: boolean, yes?: boolean }} [options={}]
 */
async function handleReadme(targetPath = ".", options = {}) {
  try {
    const scanResult = await scanRepository(targetPath);
    const projectInfo = await detectProjectInfo(scanResult);
    const plan = await planReadmeCreate(scanResult.rootPath, { scanResult, projectInfo });

    printFilePreview("README.md", plan.content);

    if (options.dryRun) {
      console.log(chalk.yellow("Dry run: no files were modified."));
      return;
    }

    if (plan.exists) {
      console.log(chalk.yellow(`Warning: ${plan.targetPath} already exists.`));
    }

    const promptMessage = plan.exists
      ? `Overwrite existing ${plan.targetPath}?`
      : `Create ${plan.targetPath}?`;
    const confirmed = await confirmAction(promptMessage, { yes: Boolean(options.yes) });
    if (!confirmed) {
      console.log(chalk.gray("Aborted. No files were modified."));
      return;
    }

    await writeReadme(plan.targetPath, plan.content);
    console.log(chalk.green(`✔ Saved ${plan.targetPath}`));
  } catch (err) {
    handleCliError(err);
  }
}

/**
 * Runs the `fix` command: lists fixable issues, previews every change,
 * asks for confirmation, applies safe fixes, and reports before/after scores.
 * @param {string} [targetPath="."]
 * @param {{ dryRun?: boolean, yes?: boolean, only?: string }} [options={}]
 */
async function handleFix(targetPath = ".", options = {}) {
  try {
    const analysis = await analyzeTarget(targetPath);
    if (analysis.empty) {
      console.log(chalk.yellow("Folder is empty. Nothing to fix."));
      return;
    }

    let author;
    const needsLicense =
      !analysis.scanResult.keyFiles.license && (!options.only || options.only === "license");
    if (needsLicense && !options.dryRun && !options.yes && process.stdin.isTTY) {
      const defaultAuthor =
        typeof analysis.scanResult.packageJson?.author === "string" &&
        analysis.scanResult.packageJson.author.trim()
          ? analysis.scanResult.packageJson.author.trim()
          : "Project Contributors";
      author = await askTextInput("Author name for MIT LICENSE", defaultAuthor);
    }

    const fixes = await planFixes({
      ...analysis,
      only: options.only,
      author
    });

    if (fixes.length === 0) {
      console.log(chalk.green("✔ No auto-fixable issues found."));
      return;
    }

    console.log("");
    console.log(chalk.bold.cyan("Auto-fixable Issues & Planned Changes"));
    console.log(chalk.gray("─".repeat(48)));
    fixes.forEach((fix, index) => {
      console.log(
        `  ${index + 1}. ${chalk.magenta(`[${fix.fixId}]`)} ${chalk.bold(fix.action)} — ${fix.description}`
      );
      console.log(`     ${chalk.gray(fix.targetPath)}`);
    });

    for (const fix of fixes) {
      printFilePreview(fix.previewTitle || path.basename(fix.targetPath), fix.preview);
    }

    if (options.dryRun) {
      console.log(chalk.yellow("Dry run: no files were created or modified."));
      return;
    }

    const approvedFixes = [];
    const generalFixes = fixes.filter((f) => !f.requiresExplicitConfirm);
    const explicitFixes = fixes.filter((f) => f.requiresExplicitConfirm);

    if (generalFixes.length > 0) {
      const confirmed = await confirmAction(
        `Apply ${generalFixes.length} fix(es) to ${analysis.scanResult.rootPath}?`,
        { yes: Boolean(options.yes) }
      );
      if (confirmed) {
        approvedFixes.push(...generalFixes);
      }
    }

    for (const fix of explicitFixes) {
      const confirmed = await confirmAction(
        `Add placeholder "test" script to package.json?`,
        { yes: Boolean(options.yes) }
      );
      if (confirmed) {
        approvedFixes.push(fix);
      }
    }

    if (approvedFixes.length === 0) {
      console.log(chalk.gray("Aborted. No files were modified."));
      return;
    }

    const { applied, errors } = await applyFixes(approvedFixes);
    for (const err of errors) {
      console.error(chalk.red(`✖ Failed [${err.fixId}] (${err.targetPath}): ${err.message}`));
    }

    if (applied.length > 0) {
      console.log(chalk.green(`✔ Applied ${applied.length} fix(es).`));
    }

    const updated = await analyzeTarget(targetPath, { silent: true });
    const beforeScore = analysis.scoreResult.score;
    const afterScore = updated.scoreResult.score;
    console.log(
      chalk.cyan(
        `Score: ${beforeScore}/100 (${analysis.scoreResult.label}) → ${afterScore}/100 (${updated.scoreResult.label})`
      )
    );
    if (updated.issues.length > 0) {
      console.log(
        chalk.gray(
          `${updated.issues.length} issue(s) still need manual attention. Run "repopilot check" for details.`
        )
      );
    }
  } catch (err) {
    handleCliError(err);
  }
}

/**
 * Runs the `init` command: creates a repopilot.config.json file safely.
 * @param {string} [targetPath="."]
 * @param {{ dryRun?: boolean, yes?: boolean }} [options={}]
 */
async function handleInit(targetPath = ".", options = {}) {
  try {
    const rootPath = path.resolve(targetPath);
    const plan = await planConfigInit(rootPath);

    printFilePreview("repopilot.config.json", plan.content);

    if (options.dryRun) {
      console.log(chalk.yellow("Dry run: no files were modified."));
      return;
    }

    if (plan.exists) {
      console.log(chalk.yellow(`Warning: ${plan.targetPath} already exists.`));
    }

    const promptMessage = plan.exists
      ? `Overwrite existing ${plan.targetPath}?`
      : `Create ${plan.targetPath}?`;
    const confirmed = await confirmAction(promptMessage, { yes: Boolean(options.yes) });
    if (!confirmed) {
      console.log(chalk.gray("Aborted. No files were modified."));
      return;
    }

    await writeConfigFile(plan.targetPath, plan.content);
    console.log(chalk.green(`✔ Saved ${plan.targetPath}`));
  } catch (err) {
    handleCliError(err);
  }
}

/**
 * Installs the RepoPilot pre-commit hook.
 * @param {string} [targetPath="."]
 */
async function handleHookInstall(targetPath = ".") {
  try {
    const result = await installPreCommitHook(targetPath);
    if (result.status === "already-installed") {
      console.log(chalk.yellow(`RepoPilot pre-commit hook is already installed at ${result.hookPath}`));
    } else if (result.status === "appended") {
      console.log(
        chalk.green(`✔ Added RepoPilot block to existing pre-commit hook at ${result.hookPath}`)
      );
    } else {
      console.log(chalk.green(`✔ Installed RepoPilot pre-commit hook at ${result.hookPath}`));
    }
  } catch (err) {
    handleCliError(err);
  }
}

/**
 * Uninstalls only the RepoPilot block from the pre-commit hook.
 * @param {string} [targetPath="."]
 */
async function handleHookUninstall(targetPath = ".") {
  try {
    const result = await uninstallPreCommitHook(targetPath);
    if (result.status === "not-installed") {
      console.log(chalk.yellow("RepoPilot pre-commit hook is not installed."));
    } else if (result.status === "removed-block") {
      console.log(
        chalk.green(
          `✔ Removed RepoPilot block from ${result.hookPath} (other hook commands preserved).`
        )
      );
    } else {
      console.log(chalk.green(`✔ Removed RepoPilot pre-commit hook (${result.hookPath}).`));
    }
  } catch (err) {
    handleCliError(err);
  }
}

/**
 * Prints whether the RepoPilot pre-commit hook is installed.
 * @param {string} [targetPath="."]
 */
async function handleHookStatus(targetPath = ".") {
  try {
    const { installed, hookPath } = await getPreCommitHookStatus(targetPath);
    if (installed) {
      console.log(chalk.green(`✔ RepoPilot pre-commit hook is installed (${hookPath}).`));
    } else {
      console.log(chalk.yellow(`RepoPilot pre-commit hook is not installed (${hookPath}).`));
    }
  } catch (err) {
    handleCliError(err);
  }
}

/**
 * Checks for updates on npm and updates repopilot-cli globally.
 * @param {{ check?: boolean, yes?: boolean }} [options={}]
 */
async function handleUpdate(options = {}) {
  try {
    await runSelfUpdate({
      currentVersion: packageJson.version,
      checkOnly: Boolean(options.check),
      yes: Boolean(options.yes)
    });
  } catch (err) {
    handleCliError(err);
  }
}

/**
 * Configures and runs the RepoPilot CLI.
 * @param {string[]} argv - Command-line arguments (typically process.argv).
 */
export function runCli(argv = process.argv) {
  const program = new Command();

  program
    .name("repopilot")
    .description(packageJson.description)
    .version(packageJson.version);

  program
    .command("check [path]")
    .description("Analyze a repository and report its health score and issues")
    .option("--json", "Output the check result as JSON")
    .option("--badge", "Print a Markdown health badge for your README")
    .option("--hook", "Run fast staged-file secret and git hygiene checks for pre-commit hooks")
    .option("--verbose", "Show detailed tree view, sizes, and config info")
    .action(async (targetPath, options) => {
      await handleCheck(targetPath, options);
    });

  program
    .command("init [path]")
    .description("Create a repopilot.config.json configuration file")
    .option("--dry-run", "Preview config without writing")
    .option("--yes", "Skip confirmation prompt")
    .action(async (targetPath, options) => {
      await handleInit(targetPath, options);
    });

  program
    .command("readme [path]")
    .description("Generate or inspect a README.md for the repository")
    .option("--dry-run", "Preview without writing files")
    .option("--yes", "Skip confirmation prompt")
    .action(async (targetPath, options) => {
      await handleReadme(targetPath, options);
    });

  program
    .command("gitignore [path]")
    .description("Generate or inspect a .gitignore for the repository")
    .option("--dry-run", "Preview without writing files")
    .option("--yes", "Skip confirmation prompt")
    .action(async (targetPath, options) => {
      await handleGitignore(targetPath, options);
    });

  program
    .command("fix [path]")
    .description("Auto-fix safe repository issues (license, gitignore, env-example, readme, test-script)")
    .option("--dry-run", "Preview changes without writing files")
    .option("--yes", "Apply fixes without confirmation prompt")
    .option("--only <fixId>", "Apply only a single fixer (e.g., license, gitignore, env-example, readme, test-script)")
    .action(async (targetPath, options) => {
      await handleFix(targetPath, options);
    });

  program
    .command("report [path]")
    .description("Generate a repository health report")
    .option("--json", "Output the report as JSON")
    .option("--out <file>", "Save the JSON report to a file")
    .action(async (targetPath, options) => {
      await handleReport(targetPath, options);
    });

  const hookCommand = program
    .command("hook")
    .description("Manage the RepoPilot Git pre-commit hook");

  hookCommand
    .command("install [path]")
    .description("Install the RepoPilot pre-commit hook in .git/hooks/pre-commit")
    .action(async (targetPath) => {
      await handleHookInstall(targetPath);
    });

  hookCommand
    .command("uninstall [path]")
    .description("Remove the RepoPilot block from .git/hooks/pre-commit")
    .action(async (targetPath) => {
      await handleHookUninstall(targetPath);
    });

  hookCommand
    .command("status [path]")
    .description("Show whether the RepoPilot pre-commit hook is installed")
    .action(async (targetPath) => {
      await handleHookStatus(targetPath);
    });

  program
    .command("update")
    .description("Check for updates and update repopilot-cli globally")
    .option("--check", "Only check if a newer version is available without installing")
    .option("--yes", "Install the update without confirmation prompt")
    .action(async (options) => {
      await handleUpdate(options);
    });

  return program.parseAsync(argv);
}
