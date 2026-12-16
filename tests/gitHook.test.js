import { execFile } from "node:child_process";
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runCli } from "../src/cli.js";
import {
  getPreCommitHookStatus,
  HOOK_END_MARKER,
  HOOK_START_MARKER,
  HookError,
  installPreCommitHook,
  uninstallPreCommitHook
} from "../src/utils/gitHook.js";

const execFileAsync = promisify(execFile);
const tempDirs = [];

async function createTempGitRepo() {
  const dir = await mkdtemp(path.join(os.tmpdir(), "repopilot-hook-"));
  tempDirs.push(dir);
  await execFileAsync("git", ["init"], { cwd: dir });
  await execFileAsync("git", ["config", "user.email", "test@example.com"], { cwd: dir });
  await execFileAsync("git", ["config", "user.name", "Test User"], { cwd: dir });
  return dir;
}

async function createTempPlainDir() {
  const dir = await mkdtemp(path.join(os.tmpdir(), "repopilot-non-git-"));
  tempDirs.push(dir);
  return dir;
}

async function exists(targetPath) {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    await rm(dir, { recursive: true, force: true });
  }
});

describe("git pre-commit hook", () => {
  it("installs, reports status, and uninstalls cleanly in a temporary git repo", async () => {
    const dir = await createTempGitRepo();

    const beforeStatus = await getPreCommitHookStatus(dir);
    expect(beforeStatus.installed).toBe(false);

    const installResult = await installPreCommitHook(dir);
    expect(installResult.status).toBe("installed");

    const hookContent = await readFile(installResult.hookPath, "utf8");
    expect(hookContent).toContain("#!/bin/sh");
    expect(hookContent).toContain(HOOK_START_MARKER);
    expect(hookContent).toContain(HOOK_END_MARKER);
    expect(hookContent).toContain("command -v repopilot");
    expect(hookContent).toContain("repopilot check --hook");
    expect(hookContent).toContain("npx repopilot check --hook");
    expect(hookContent).not.toContain("\r\n");

    const afterStatus = await getPreCommitHookStatus(dir);
    expect(afterStatus.installed).toBe(true);

    const uninstallResult = await uninstallPreCommitHook(dir);
    expect(uninstallResult.status).toBe("removed");
    expect(await exists(installResult.hookPath)).toBe(false);
  });

  it("preserves an existing pre-commit hook on install and uninstall", async () => {
    const dir = await createTempGitRepo();
    const hookPath = path.join(dir, ".git", "hooks", "pre-commit");
    const existingScript = "#!/bin/sh\necho 'custom hook'\nnpm test\n";
    await writeFile(hookPath, existingScript, "utf8");

    const installResult = await installPreCommitHook(dir);
    expect(installResult.status).toBe("appended");

    const combined = await readFile(hookPath, "utf8");
    expect(combined).toContain("echo 'custom hook'");
    expect(combined).toContain("npm test");
    expect(combined).toContain(HOOK_START_MARKER);
    expect(combined).toContain(HOOK_END_MARKER);

    const uninstallResult = await uninstallPreCommitHook(dir);
    expect(uninstallResult.status).toBe("removed-block");

    const remaining = await readFile(hookPath, "utf8");
    expect(remaining).toContain("echo 'custom hook'");
    expect(remaining).toContain("npm test");
    expect(remaining).not.toContain(HOOK_START_MARKER);
    expect(remaining).not.toContain(HOOK_END_MARKER);
  });

  it("throws HookError when run outside a git repository", async () => {
    const dir = await createTempPlainDir();
    await expect(installPreCommitHook(dir)).rejects.toThrow(HookError);
    await expect(getPreCommitHookStatus(dir)).rejects.toThrow(HookError);
  });

  it("returns exitCode 1 when a fake secret is staged and 0 when staged files are clean", async () => {
    const dir = await createTempGitRepo();
    await writeFile(path.join(dir, "clean.js"), "export const ok = true;\n", "utf8");
    await execFileAsync("git", ["add", "clean.js"], { cwd: dir });

    const prevExitCode = process.exitCode;
    process.exitCode = 0;

    try {
      await runCli(["node", "repopilot", "check", dir, "--hook"]);
      expect(process.exitCode).toBe(0);

      const fakeAwsKey = "AKIA" + "IOSFODNN7EXAMPLE";
      await writeFile(
        path.join(dir, "secret.js"),
        `const a = 1;\nexport const awsKey = "${fakeAwsKey}";\n`,
        "utf8"
      );
      await execFileAsync("git", ["add", "secret.js"], { cwd: dir });

      const errors = [];
      const errSpy = vi.spyOn(console, "error").mockImplementation((...args) => {
        errors.push(args.join(" "));
      });

      try {
        await runCli(["node", "repopilot", "check", dir, "--hook"]);
      } finally {
        errSpy.mockRestore();
      }

      expect(process.exitCode).toBe(1);
      const output = errors.join("\n");
      expect(output).toContain("secret.js:2");
      expect(output).toContain("Fix:");
      expect(output).toContain("git commit --no-verify");
    } finally {
      process.exitCode = prevExitCode;
    }
  });
});
