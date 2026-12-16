import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runAllAnalyzers } from "../src/analyzers/index.js";
import { detectProjectInfo } from "../src/analyzers/projectAnalyzer.js";
import { applyFixes, planFixes } from "../src/fixers/index.js";
import { runCli } from "../src/cli.js";
import { scanRepository } from "../src/utils/scanner.js";
import { calculateScore } from "../src/utils/scoring.js";

const tempDirs = [];

async function createTempDir() {
  const dir = await mkdtemp(path.join(os.tmpdir(), "repopilot-fixers-"));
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

describe("fixers & repopilot fix", () => {
  it("creates missing LICENSE, .gitignore, .env.example, README.md, and test script, improving score", async () => {
    const dir = await createTempDir();
    await writeFile(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "fixer-app", version: "1.0.0", description: "Demo", author: "Ada" }, null, 2)
    );
    await writeFile(path.join(dir, ".env"), "API_KEY=secret_value\nPORT=3000\n");

    const scanBefore = await scanRepository(dir);
    const projectInfo = await detectProjectInfo(scanBefore);
    const { issues: issuesBefore } = await runAllAnalyzers(scanBefore);
    const scoreBefore = calculateScore(issuesBefore).score;

    // Verify fixable issues carry fixId.
    const fixIds = issuesBefore.filter((i) => i.fixId).map((i) => i.fixId);
    expect(fixIds).toEqual(
      expect.arrayContaining(["license", "gitignore", "env-example", "readme", "test-script"])
    );

    const planned = await planFixes({ scanResult: scanBefore, projectInfo, issues: issuesBefore });
    const { applied, errors } = await applyFixes(planned);

    expect(errors).toEqual([]);
    expect(applied.length).toBe(5);

    expect(await exists(path.join(dir, "LICENSE"))).toBe(true);
    expect(await exists(path.join(dir, ".gitignore"))).toBe(true);
    expect(await exists(path.join(dir, ".env.example"))).toBe(true);
    expect(await exists(path.join(dir, "README.md"))).toBe(true);

    const envExample = await readFile(path.join(dir, ".env.example"), "utf8");
    expect(envExample).toContain("API_KEY=");
    expect(envExample).not.toContain("secret_value");

    // Confirm .env itself was never modified.
    const envRaw = await readFile(path.join(dir, ".env"), "utf8");
    expect(envRaw).toBe("API_KEY=secret_value\nPORT=3000\n");

    const pkgAfter = JSON.parse(await readFile(path.join(dir, "package.json"), "utf8"));
    expect(pkgAfter.scripts.test).toContain("No tests configured yet");

    const scanAfter = await scanRepository(dir);
    const { issues: issuesAfter } = await runAllAnalyzers(scanAfter);
    const scoreAfter = calculateScore(issuesAfter).score;
    expect(scoreAfter).toBeGreaterThan(scoreBefore);
  });

  it("never overwrites existing LICENSE, README.md, .env.example, and only appends missing .gitignore rules", async () => {
    const dir = await createTempDir();
    await writeFile(path.join(dir, "LICENSE"), "Custom Apache License\n");
    await writeFile(path.join(dir, "README.md"), "# Custom README\n");
    await writeFile(path.join(dir, ".env.example"), "CUSTOM_KEY=\n");
    await writeFile(path.join(dir, ".gitignore"), "# keep my comment\nnode_modules/\n");
    await writeFile(path.join(dir, ".env"), "SECRET=123\n");

    const scanResult = await scanRepository(dir);
    const projectInfo = await detectProjectInfo(scanResult);
    const { issues } = await runAllAnalyzers(scanResult);

    const planned = await planFixes({ scanResult, projectInfo, issues });
    expect(planned.map((p) => p.fixId)).toEqual(["gitignore"]);

    await applyFixes(planned);

    expect(await readFile(path.join(dir, "LICENSE"), "utf8")).toBe("Custom Apache License\n");
    expect(await readFile(path.join(dir, "README.md"), "utf8")).toBe("# Custom README\n");
    expect(await readFile(path.join(dir, ".env.example"), "utf8")).toBe("CUSTOM_KEY=\n");

    const gitignore = await readFile(path.join(dir, ".gitignore"), "utf8");
    expect(gitignore).toContain("# keep my comment");
    expect(gitignore).toContain("dist/");
    expect(gitignore).toContain("build/");
    expect(gitignore).toContain(".env");
    expect(gitignore).toContain(".DS_Store");
  });

  it("supports --only <fixId> to apply a single fix", async () => {
    const dir = await createTempDir();
    await writeFile(path.join(dir, "index.js"), "console.log(1);\n");

    const scanResult = await scanRepository(dir);
    const projectInfo = await detectProjectInfo(scanResult);
    const { issues } = await runAllAnalyzers(scanResult);

    const planned = await planFixes({ scanResult, projectInfo, issues, only: "license" });
    expect(planned).toHaveLength(1);
    expect(planned[0].fixId).toBe("license");

    await applyFixes(planned);
    expect(await exists(path.join(dir, "LICENSE"))).toBe(true);
    expect(await exists(path.join(dir, "README.md"))).toBe(false);
    expect(await exists(path.join(dir, ".gitignore"))).toBe(false);
  });

  it("writes nothing when run with --dry-run", async () => {
    const dir = await createTempDir();
    await writeFile(path.join(dir, "package.json"), JSON.stringify({ name: "dry-run-test" }));

    await runCli(["node", "repopilot", "fix", dir, "--dry-run"]);

    expect(await exists(path.join(dir, "LICENSE"))).toBe(false);
    expect(await exists(path.join(dir, "README.md"))).toBe(false);
    expect(await exists(path.join(dir, ".gitignore"))).toBe(false);
  });

  it("reports write errors and continues applying remaining fixes", async () => {
    const results = await applyFixes([
      {
        fixId: "broken",
        targetPath: "/non-existent-dir/file.txt",
        apply: async () => {
          throw new Error("EACCES: permission denied");
        }
      },
      {
        fixId: "ok",
        targetPath: "ok.txt",
        apply: async () => {}
      }
    ]);

    expect(results.errors).toHaveLength(1);
    expect(results.errors[0].fixId).toBe("broken");
    expect(results.applied).toHaveLength(1);
    expect(results.applied[0].fixId).toBe("ok");
  });
});
