import { execFile } from "node:child_process";
import { access, chmod, mkdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import chalk from "chalk";
import { analyzeGit } from "../analyzers/gitAnalyzer.js";
import { analyzeSecrets } from "../analyzers/secretAnalyzer.js";
import { loadConfig } from "./config.js";

const execFileAsync = promisify(execFile);

export const HOOK_START_MARKER = "# repopilot-start";
export const HOOK_END_MARKER = "# repopilot-end";

export const HOOK_BLOCK = [
  HOOK_START_MARKER,
  "if command -v repopilot >/dev/null 2>&1; then",
  "  repopilot check --hook || exit $?",
  "else",
  "  npx repopilot check --hook || exit $?",
  "fi",
  HOOK_END_MARKER
].join("\n");

/**
 * Custom error for expected git hook failures (non-git repo, permissions).
 */
export class HookError extends Error {
  constructor(message) {
    super(message);
    this.name = "HookError";
  }
}

/**
 * Checks whether a file exists without throwing.
 * @param {string} targetPath
 * @returns {Promise<boolean>}
 */
async function pathExists(targetPath) {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolves the repository root and .git/hooks/pre-commit path.
 * Throws HookError if targetPath is not inside a Git repository.
 * @param {string} [targetPath="."]
 * @returns {Promise<{ rootPath: string, hooksDir: string, hookPath: string }>}
 */
export async function resolveGitHookPaths(targetPath = ".") {
  const resolvedTarget = path.resolve(targetPath);

  if (!(await pathExists(resolvedTarget))) {
    throw new HookError(`Path does not exist: ${resolvedTarget}`);
  }

  try {
    const [{ stdout: gitDirOut }, { stdout: topLevelOut }] = await Promise.all([
      execFileAsync("git", ["rev-parse", "--git-dir"], { cwd: resolvedTarget }),
      execFileAsync("git", ["rev-parse", "--show-toplevel"], { cwd: resolvedTarget })
    ]);

    const gitDirRaw = gitDirOut.trim();
    const rootPath = topLevelOut.trim() || resolvedTarget;
    const gitDir = path.isAbsolute(gitDirRaw)
      ? gitDirRaw
      : path.resolve(resolvedTarget, gitDirRaw);
    const hooksDir = path.join(gitDir, "hooks");
    const hookPath = path.join(hooksDir, "pre-commit");

    return { rootPath, hooksDir, hookPath };
  } catch {
    throw new HookError('Not a Git repository. Run "git init" first.');
  }
}

/**
 * Checks whether hook file content already contains RepoPilot's marker block.
 * @param {string} content
 * @returns {boolean}
 */
export function hasRepoPilotHookBlock(content) {
  return content.includes(HOOK_START_MARKER) && content.includes(HOOK_END_MARKER);
}

/**
 * Normalizes line endings to LF so the hook works in Git for Windows and POSIX shells.
 * @param {string} content
 * @returns {string}
 */
function normalizeLf(content) {
  return content.replace(/\r\n/g, "\n");
}

/**
 * Installs the RepoPilot pre-commit hook into .git/hooks/pre-commit.
 * Preserves any existing hook content by appending between marker comments.
 * @param {string} [targetPath="."]
 * @returns {Promise<{ status: "installed" | "appended" | "already-installed", hookPath: string }>}
 */
export async function installPreCommitHook(targetPath = ".") {
  const { hooksDir, hookPath } = await resolveGitHookPaths(targetPath);

  try {
    await mkdir(hooksDir, { recursive: true });
  } catch (err) {
    if (err.code === "EACCES" || err.code === "EPERM") {
      throw new HookError(`Permission denied creating hooks directory: ${hooksDir}`);
    }
    throw err;
  }

  let existing = null;
  try {
    existing = await readFile(hookPath, "utf8");
  } catch (err) {
    if (err.code !== "ENOENT") {
      if (err.code === "EACCES" || err.code === "EPERM") {
        throw new HookError(`Permission denied reading pre-commit hook: ${hookPath}`);
      }
      throw err;
    }
  }

  if (existing !== null && hasRepoPilotHookBlock(existing)) {
    return { status: "already-installed", hookPath };
  }

  let nextContent;
  let status;
  if (existing === null || existing.trim().length === 0) {
    nextContent = `#!/bin/sh\n\n${HOOK_BLOCK}\n`;
    status = "installed";
  } else {
    const normalized = normalizeLf(existing).replace(/\n*$/, "");
    nextContent = `${normalized}\n\n${HOOK_BLOCK}\n`;
    status = "appended";
  }

  try {
    await writeFile(hookPath, nextContent, "utf8");
    try {
      await chmod(hookPath, 0o755);
    } catch {
      // Best-effort on filesystems that do not support POSIX chmod.
    }
  } catch (err) {
    if (err.code === "EACCES" || err.code === "EPERM") {
      throw new HookError(`Permission denied writing pre-commit hook: ${hookPath}`);
    }
    throw err;
  }

  return { status, hookPath };
}

/**
 * Removes only RepoPilot's marker block from .git/hooks/pre-commit,
 * preserving any other hook commands. Removes the file if nothing else remains.
 * @param {string} [targetPath="."]
 * @returns {Promise<{ status: "removed" | "removed-block" | "not-installed", hookPath: string }>}
 */
export async function uninstallPreCommitHook(targetPath = ".") {
  const { hookPath } = await resolveGitHookPaths(targetPath);

  let existing;
  try {
    existing = await readFile(hookPath, "utf8");
  } catch (err) {
    if (err.code === "ENOENT") {
      return { status: "not-installed", hookPath };
    }
    if (err.code === "EACCES" || err.code === "EPERM") {
      throw new HookError(`Permission denied reading pre-commit hook: ${hookPath}`);
    }
    throw err;
  }

  if (!hasRepoPilotHookBlock(existing)) {
    return { status: "not-installed", hookPath };
  }

  const normalized = normalizeLf(existing);
  const blockPattern = new RegExp(
    `\\n?${HOOK_START_MARKER}[\\s\\S]*?${HOOK_END_MARKER}\\n?`,
    "g"
  );
  const stripped = normalized.replace(blockPattern, "\n").trim();

  // Check if only a bare shebang (e.g. #!/bin/sh) remains.
  const withoutShebang = stripped
    .split("\n")
    .filter((line) => !line.trim().startsWith("#!"))
    .join("\n")
    .trim();

  try {
    if (!withoutShebang) {
      await unlink(hookPath);
      return { status: "removed", hookPath };
    }

    await writeFile(hookPath, `${stripped}\n`, "utf8");
    return { status: "removed-block", hookPath };
  } catch (err) {
    if (err.code === "EACCES" || err.code === "EPERM") {
      throw new HookError(`Permission denied updating pre-commit hook: ${hookPath}`);
    }
    throw err;
  }
}

/**
 * Checks whether the RepoPilot pre-commit hook is currently installed.
 * @param {string} [targetPath="."]
 * @returns {Promise<{ installed: boolean, hookPath: string }>}
 */
export async function getPreCommitHookStatus(targetPath = ".") {
  const { hookPath } = await resolveGitHookPaths(targetPath);

  try {
    const content = await readFile(hookPath, "utf8");
    return { installed: hasRepoPilotHookBlock(content), hookPath };
  } catch (err) {
    if (err.code === "ENOENT") {
      return { installed: false, hookPath };
    }
    throw err;
  }
}

/**
 * Returns relative POSIX paths of staged files (added, copied, modified, renamed).
 * @param {string} rootPath
 * @returns {Promise<string[]>}
 */
export async function getStagedFiles(rootPath) {
  const { stdout } = await execFileAsync(
    "git",
    ["diff", "--cached", "--name-only", "--diff-filter=ACMR"],
    { cwd: rootPath }
  );

  return stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

/**
 * Runs fast, quiet pre-commit checks on staged files only (secret scanner + git hygiene).
 * Prints only errors with file, line, and fix instructions, and mentions --no-verify.
 * Skips any update check.
 * @param {string} [targetPath="."]
 * @returns {Promise<{ exitCode: 0 | 1, errorIssues: Array<object>, stagedFiles: string[] }>}
 */
export async function runHookCheck(targetPath = ".") {
  const { rootPath } = await resolveGitHookPaths(targetPath);
  const stagedFiles = await getStagedFiles(rootPath);

  if (stagedFiles.length === 0) {
    return { exitCode: 0, errorIssues: [], stagedFiles };
  }

  const { config } = await loadConfig(rootPath);
  const fileSizes = {};
  for (const relPath of stagedFiles) {
    try {
      const absPath = path.join(rootPath, ...relPath.split("/"));
      const info = await stat(absPath);
      if (info.isFile()) {
        fileSizes[relPath] = info.size;
      }
    } catch {
      // Skip files that cannot be stat'd.
    }
  }

  const stagedSet = new Set(stagedFiles.map((f) => path.basename(f).toLowerCase()));
  const [hasGitignore, hasEnvOnDisk, hasPackageJson] = await Promise.all([
    pathExists(path.join(rootPath, ".gitignore")),
    pathExists(path.join(rootPath, ".env")),
    pathExists(path.join(rootPath, "package.json"))
  ]);

  const scanResult = {
    rootPath,
    files: stagedFiles,
    fileSizes,
    totalSize: Object.values(fileSizes).reduce((sum, n) => sum + n, 0),
    isEmpty: false,
    hasGitDir: true,
    keyFiles: {
      gitignore: hasGitignore,
      env: stagedSet.has(".env") || hasEnvOnDisk,
      packageJson: hasPackageJson
    },
    config
  };

  const [secretIssues, gitIssues] = await Promise.all([
    analyzeSecrets(scanResult),
    analyzeGit(scanResult)
  ]);

  const disabledChecks = new Set(config?.disabledChecks || []);
  const severityOverrides = config?.severityOverrides || {};

  const errorIssues = [...secretIssues, ...gitIssues]
    .filter((issue) => !disabledChecks.has(issue.id))
    .map((issue) => {
      const override = severityOverrides[issue.id];
      return override ? { ...issue, severity: override } : issue;
    })
    .filter((issue) => issue.severity === "error");

  if (errorIssues.length === 0) {
    return { exitCode: 0, errorIssues: [], stagedFiles };
  }

  console.error("");
  console.error(chalk.red.bold("✖ Commit blocked by RepoPilot pre-commit check:"));
  for (const issue of errorIssues) {
    console.error(`  ${chalk.red("[error]")} ${chalk.bold(issue.title)}`);
    if (Array.isArray(issue.findings) && issue.findings.length > 0) {
      for (const finding of issue.findings) {
        console.error(
          `    - ${chalk.yellow(`${finding.file}:${finding.line}`)} (${finding.type}: ${finding.preview})`
        );
      }
    } else {
      console.error(`    - ${issue.message}`);
    }
    console.error(`    ${chalk.green("Fix:")} ${issue.recommendation}`);
  }
  console.error("");
  console.error(chalk.gray('To bypass this check once, run: "git commit --no-verify"'));

  return { exitCode: 1, errorIssues, stagedFiles };
}
