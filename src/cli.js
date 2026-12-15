import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import chalk from "chalk";
import { Command } from "commander";
import ora from "ora";
import { runAllAnalyzers } from "./analyzers/index.js";
import { detectProjectInfo } from "./analyzers/projectAnalyzer.js";
import { applyAutoFixes, planAutoFixes } from "./generators/fixGenerator.js";
import { planGitignoreUpdate, writeGitignore } from "./generators/gitignoreGenerator.js";
import { planReadmeCreate, writeReadme } from "./generators/readmeGenerator.js";
import { buildJsonReport, formatJsonReport, saveJsonReport } from "./reports/jsonReport.js";
import { printTerminalReport } from "./reports/terminalReport.js";
import { planConfigInit, writeConfigFile } from "./utils/config.js";
import { confirmAction, printFilePreview } from "./utils/formatter.js";
import { ScanError, scanRepository } from "./utils/scanner.js";
import { calculateScore } from "./utils/scoring.js";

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
  if (err instanceof ScanError) {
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
 * @param {{ json?: boolean, verbose?: boolean }} [options={}]
 */
async function handleCheck(targetPath = ".", options = {}) {
  const isJsonOutput = Boolean(options.json);

  try {
    const analysis = await analyzeTarget(targetPath, { silent: isJsonOutput });

    if (analysis.empty) {
      if (isJsonOutput) {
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

    if (isJsonOutput) {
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
 * Runs the `fix` command: lists auto-fixable issues, previews generated files,
 * and applies them after confirmation.
 * @param {string} [targetPath="."]
 * @param {{ dryRun?: boolean, yes?: boolean }} [options={}]
 */
async function handleFix(targetPath = ".", options = {}) {
  try {
    const analysis = await analyzeTarget(targetPath);
    if (analysis.empty) {
      console.log(chalk.yellow("Folder is empty. Nothing to fix."));
      return;
    }

    const fixes = await planAutoFixes(analysis);
    if (fixes.length === 0) {
      console.log(chalk.green("✔ No auto-fixable missing files found."));
      return;
    }

    console.log("");
    console.log(chalk.bold.cyan("Auto-fixable Issues"));
    console.log(chalk.gray("─".repeat(48)));
    fixes.forEach((fix, index) => {
      console.log(`  ${index + 1}. ${chalk.bold(fix.action)} → ${chalk.gray(fix.targetPath)}`);
    });

    for (const fix of fixes) {
      printFilePreview(path.basename(fix.targetPath), fix.content);
    }

    if (options.dryRun) {
      console.log(chalk.yellow("Dry run: no files were created or modified."));
      return;
    }

    const confirmed = await confirmAction(
      `Apply ${fixes.length} fix(es) to ${analysis.scanResult.rootPath}?`,
      { yes: Boolean(options.yes) }
    );
    if (!confirmed) {
      console.log(chalk.gray("Aborted. No files were modified."));
      return;
    }

    await applyAutoFixes(fixes);
    console.log(chalk.green(`✔ Applied ${fixes.length} fix(es).`));
  } catch (err) {
    handleCliError(err);
  }
}

/**
 * Runs the `init` command: creates a repoready.config.json file safely.
 * @param {string} [targetPath="."]
 * @param {{ dryRun?: boolean, yes?: boolean }} [options={}]
 */
async function handleInit(targetPath = ".", options = {}) {
  try {
    const rootPath = path.resolve(targetPath);
    const plan = await planConfigInit(rootPath);

    printFilePreview("repoready.config.json", plan.content);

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
 * Configures and runs the RepoReady CLI.
 * @param {string[]} argv - Command-line arguments (typically process.argv).
 */
export function runCli(argv = process.argv) {
  const program = new Command();

  program
    .name("repoready")
    .description(packageJson.description)
    .version(packageJson.version);

  program
    .command("check [path]")
    .description("Analyze a repository and report its health score and issues")
    .option("--json", "Output the check result as JSON")
    .option("--verbose", "Show detailed tree view, sizes, and config info")
    .action(async (targetPath, options) => {
      await handleCheck(targetPath, options);
    });

  program
    .command("init [path]")
    .description("Create a repoready.config.json configuration file")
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
    .description("Auto-fix missing repository essentials (.gitignore, README, LICENSE, .env.example)")
    .option("--dry-run", "List auto-fixable issues and preview files without writing")
    .option("--yes", "Skip confirmation prompt")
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

  program.parse(argv);
}
