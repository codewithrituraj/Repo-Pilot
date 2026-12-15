import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runAllAnalyzers } from "../src/analyzers/index.js";
import { detectProjectInfo } from "../src/analyzers/projectAnalyzer.js";
import { buildJsonReport } from "../src/reports/jsonReport.js";
import { ScanError, scanRepository } from "../src/utils/scanner.js";
import { calculateScore } from "../src/utils/scoring.js";

const tempDirs = [];

async function createTempDir() {
  const dir = await mkdtemp(path.join(os.tmpdir(), "repoready-e2e-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    await rm(dir, { recursive: true, force: true });
  }
});

describe("RepoReady end-to-end scenarios", () => {
  it("analyzes a healthy Node.js project with high score", async () => {
    const dir = await createTempDir();
    await mkdir(path.join(dir, ".git"), { recursive: true });
    await mkdir(path.join(dir, "tests"), { recursive: true });
    await writeFile(
      path.join(dir, "package.json"),
      JSON.stringify({
        name: "healthy-node",
        version: "1.0.0",
        description: "A healthy Node.js app",
        license: "MIT",
        author: "Dev",
        scripts: { start: "node index.js", test: "vitest run" }
      })
    );
    await writeFile(path.join(dir, "index.js"), "console.log('ok');\n");
    await writeFile(path.join(dir, "tests", "index.test.js"), "// test\n");
    await writeFile(path.join(dir, ".gitignore"), "node_modules/\ndist/\n.env\n");
    await writeFile(path.join(dir, "LICENSE"), "MIT License\n");
    await writeFile(
      path.join(dir, "README.md"),
      [
        "# Healthy Node",
        "",
        "## Description",
        "A well-documented Node.js repository for end-to-end health verification.",
        "",
        "## Installation",
        "Run npm install to install all dependencies.",
        "",
        "## Usage",
        "Run npm start to launch the application.",
        "",
        "## License",
        "MIT"
      ].join("\n")
    );

    const scanResult = await scanRepository(dir);
    const projectInfo = await detectProjectInfo(scanResult);
    const { issues, analyzerErrors } = await runAllAnalyzers(scanResult);
    const scoreResult = calculateScore(issues);
    const report = buildJsonReport({ scanResult, projectInfo, scoreResult, issues, analyzerErrors });

    expect(projectInfo.type).toBe("Node.js");
    expect(analyzerErrors).toEqual([]);
    expect(issues).toEqual([]);
    expect(scoreResult.score).toBe(100);
    expect(report.score.label).toBe("Excellent");
  });

  it("analyzes a Python project", async () => {
    const dir = await createTempDir();
    await writeFile(path.join(dir, "requirements.txt"), "django==5.0\n");
    await writeFile(path.join(dir, "manage.py"), "# django\n");

    const scanResult = await scanRepository(dir);
    const projectInfo = await detectProjectInfo(scanResult);

    expect(projectInfo.type).toBe("Python");
    expect(projectInfo.languages).toContain("Python");
    expect(projectInfo.frameworks).toContain("Django");
  });

  it("handles an empty folder", async () => {
    const dir = await createTempDir();
    const scanResult = await scanRepository(dir);
    const { issues } = await runAllAnalyzers(scanResult);

    expect(scanResult.isEmpty).toBe(true);
    expect(issues.some((i) => i.id === "project-empty")).toBe(true);
  });

  it("flags a folder with .env committed / not ignored", async () => {
    const dir = await createTempDir();
    await mkdir(path.join(dir, ".git"), { recursive: true });
    await writeFile(path.join(dir, ".env"), "DB_PASS=secret123\n");
    await writeFile(path.join(dir, ".gitignore"), "node_modules/\n");

    const scanResult = await scanRepository(dir);
    const { issues } = await runAllAnalyzers(scanResult);

    const envIssue = issues.find((i) => i.id === "git-env-not-ignored");
    expect(envIssue).toBeDefined();
    expect(envIssue.severity).toBe("error");
  });

  it("handles broken package.json safely with an error issue", async () => {
    const dir = await createTempDir();
    await writeFile(path.join(dir, "package.json"), "{ invalid: json }");

    const scanResult = await scanRepository(dir);
    const { issues } = await runAllAnalyzers(scanResult);

    expect(scanResult.packageJson).toBeNull();
    expect(issues.some((i) => i.id === "project-invalid-package-json" && i.severity === "error")).toBe(
      true
    );
  });

  it("throws ScanError for a non-existent path", async () => {
    const missing = path.join(os.tmpdir(), "repoready-non-existent-path-99999");
    await expect(scanRepository(missing)).rejects.toThrow(ScanError);
  });
});
