import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runCli } from "../src/cli.js";
import { buildJsonReport, formatJsonReport, saveJsonReport } from "../src/reports/jsonReport.js";
import { buildCategoryBar, printTerminalReport } from "../src/reports/terminalReport.js";
import {
  calculateScore,
  CATEGORY_KEYS,
  formatScoreBadge,
  getScoreLabel,
  SEVERITY_WEIGHTS
} from "../src/utils/scoring.js";

const tempDirs = [];

async function createTempDir() {
  const dir = await mkdtemp(path.join(os.tmpdir(), "repoready-report-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    await rm(dir, { recursive: true, force: true });
  }
});

describe("scoring", () => {
  it("starts at 100 across all categories and returns Excellent when there are no issues", () => {
    const result = calculateScore([]);
    expect(result.score).toBe(100);
    expect(result.label).toBe("Excellent");
    expect(result.counts).toEqual({ error: 0, warning: 0, info: 0 });
    expect(result.weakestCategory).toBeNull();
    for (const key of CATEGORY_KEYS) {
      expect(result.categories[key]).toEqual({
        score: 100,
        label: "Excellent",
        counts: { error: 0, warning: 0, info: 0 }
      });
    }
  });

  it("keeps legacy uncategorized overall score deduction working", () => {
    const issues = [
      { severity: "error" },
      { severity: "warning" },
      { severity: "info" }
    ];
    const expected =
      100 - SEVERITY_WEIGHTS.error - SEVERITY_WEIGHTS.warning - SEVERITY_WEIGHTS.info;

    const result = calculateScore(issues);
    expect(result.score).toBe(expected);
    expect(result.label).toBe("Good");
    expect(result.counts).toEqual({ error: 1, warning: 1, info: 1 });
  });

  it("calculates per-category scores, average overall score, and weakest category", () => {
    const issues = [
      { severity: "error", category: "security" },
      { severity: "warning", category: "testing" },
      { severity: "warning", category: "testing" },
      { severity: "info", category: "documentation" }
    ];

    const result = calculateScore(issues);
    expect(result.categories.security.score).toBe(85);
    expect(result.categories.testing.score).toBe(86);
    expect(result.categories.documentation.score).toBe(98);
    expect(result.categories.git.score).toBe(100);
    expect(result.categories.configuration.score).toBe(100);
    expect(result.score).toBe(Math.round((85 + 86 + 98 + 100 + 100) / 5));
    expect(result.weakestCategory).toEqual({
      key: "security",
      label: "Security",
      score: 85
    });
  });

  it("never drops below 0", () => {
    const manyErrors = Array.from({ length: 10 }, () => ({ severity: "error" }));
    const result = calculateScore(manyErrors);

    expect(result.score).toBe(0);
    expect(result.label).toBe("Poor");
  });

  it("maps score ranges to labels accurately", () => {
    expect(getScoreLabel(90)).toBe("Excellent");
    expect(getScoreLabel(70)).toBe("Good");
    expect(getScoreLabel(50)).toBe("Needs work");
    expect(getScoreLabel(49)).toBe("Poor");
  });
});

describe("jsonReport", () => {
  it("builds and formats valid JSON and saves it to a new file", async () => {
    const dir = await createTempDir();
    const outPath = path.join(dir, "report.json");

    const scoreResult = calculateScore([
      { severity: "error", category: "documentation" },
      { severity: "warning", category: "testing" }
    ]);

    const report = buildJsonReport({
      scanResult: { rootPath: dir, keyFiles: { readme: true } },
      projectInfo: { type: "Node.js", languages: ["JavaScript"], frameworks: [], fileCount: 1 },
      scoreResult,
      issues: []
    });

    const jsonText = formatJsonReport(report);
    expect(() => JSON.parse(jsonText)).not.toThrow();

    const { writtenPath } = await saveJsonReport(outPath, report);
    expect(writtenPath).toBe(path.resolve(outPath));

    const saved = JSON.parse(await readFile(writtenPath, "utf8"));
    expect(saved.score.score).toBe(scoreResult.score);
    expect(saved.categories.documentation.score).toBe(85);
    expect(saved.categories.testing.score).toBe(93);
    expect(saved.project.type).toBe("Node.js");
  });

  it("refuses to overwrite an existing file by default", async () => {
    const dir = await createTempDir();
    const outPath = path.join(dir, "existing.json");
    await writeFile(outPath, "{}");

    await expect(saveJsonReport(outPath, { test: true })).rejects.toThrow(/overwrite/i);
  });
});

describe("terminalReport and badge", () => {
  it("renders category bars, weakest category hint, and grouped issues", () => {
    const issues = [
      {
        id: "package-missing-test-script",
        category: "testing",
        severity: "error",
        title: "Missing test script",
        message: "No test script found.",
        recommendation: "Add a test script."
      },
      {
        id: "readme-too-short",
        category: "documentation",
        severity: "warning",
        title: "README is too short",
        message: "README is short.",
        recommendation: "Expand README."
      }
    ];
    const scoreResult = calculateScore(issues);

    expect(buildCategoryBar(80)).toBe("████████░░");
    expect(buildCategoryBar(100)).toBe("██████████");

    const logs = [];
    const spy = vi.spyOn(console, "log").mockImplementation((...args) => {
      logs.push(args.join(" "));
    });

    try {
      printTerminalReport({
        scanResult: {
          rootPath: "/tmp/demo",
          files: ["README.md"],
          keyFiles: { readme: true },
          totalSize: 100
        },
        projectInfo: { type: "Node.js", languages: ["JavaScript"], frameworks: [], fileCount: 1 },
        scoreResult,
        issues
      });
    } finally {
      spy.mockRestore();
    }

    const output = logs.join("\n");
    expect(output).toContain("CATEGORY SCORES");
    expect(output).toContain("Documentation");
    expect(output).toContain("Start with:");
    expect(output).toContain("Testing (85)");
    expect(output).toContain("ISSUES BY CATEGORY");
    expect(output).toContain("RECOMMENDED ACTIONS");
  });

  it("formats local markdown badges for different score tiers and via check --badge", async () => {
    expect(formatScoreBadge({ score: 96, label: "Excellent" })).toBe(
      "![RepoPilot Score](https://img.shields.io/badge/RepoPilot-96%2F100%20Excellent-brightgreen)"
    );
    expect(formatScoreBadge({ score: 80, label: "Good" })).toContain("-yellow)");
    expect(formatScoreBadge({ score: 55, label: "Needs work" })).toContain("-orange)");
    expect(formatScoreBadge({ score: 30, label: "Poor" })).toContain("-red)");

    const dir = await createTempDir();
    await writeFile(path.join(dir, "index.js"), "console.log(1);\n");

    const logs = [];
    const spy = vi.spyOn(console, "log").mockImplementation((...args) => {
      logs.push(args.join(" "));
    });
    const prevExitCode = process.exitCode;

    try {
      await runCli(["node", "repopilot", "check", dir, "--badge"]);
    } finally {
      spy.mockRestore();
      process.exitCode = prevExitCode;
    }

    expect(logs.length).toBe(1);
    expect(logs[0]).toMatch(/^!\[RepoPilot Score\]\(https:\/\/img\.shields\.io\/badge\/RepoPilot-/);
  });
});
