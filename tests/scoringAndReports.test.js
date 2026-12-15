import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildJsonReport, formatJsonReport, saveJsonReport } from "../src/reports/jsonReport.js";
import { calculateScore, getScoreLabel, SEVERITY_WEIGHTS } from "../src/utils/scoring.js";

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
  it("starts at 100 and returns Excellent when there are no issues", () => {
    const result = calculateScore([]);
    expect(result).toEqual({
      score: 100,
      label: "Excellent",
      counts: { error: 0, warning: 0, info: 0 }
    });
  });

  it("deducts points using configured severity weights", () => {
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

    const report = buildJsonReport({
      scanResult: { rootPath: dir, keyFiles: { readme: true } },
      projectInfo: { type: "Node.js", languages: ["JavaScript"], frameworks: [], fileCount: 1 },
      scoreResult: { score: 100, label: "Excellent", counts: { error: 0, warning: 0, info: 0 } },
      issues: []
    });

    const jsonText = formatJsonReport(report);
    expect(() => JSON.parse(jsonText)).not.toThrow();

    const { writtenPath } = await saveJsonReport(outPath, report);
    expect(writtenPath).toBe(path.resolve(outPath));

    const saved = JSON.parse(await readFile(writtenPath, "utf8"));
    expect(saved.score.score).toBe(100);
    expect(saved.project.type).toBe("Node.js");
  });

  it("refuses to overwrite an existing file by default", async () => {
    const dir = await createTempDir();
    const outPath = path.join(dir, "existing.json");
    await writeFile(outPath, "{}");

    await expect(saveJsonReport(outPath, { test: true })).rejects.toThrow(/overwrite/i);
  });
});
