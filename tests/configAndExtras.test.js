import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runAllAnalyzers } from "../src/analyzers/index.js";
import { analyzeProject } from "../src/analyzers/projectAnalyzer.js";
import { buildDirectoryTree } from "../src/reports/terminalReport.js";
import { loadConfig, planConfigInit } from "../src/utils/config.js";
import { scanRepository } from "../src/utils/scanner.js";

const tempDirs = [];

async function createTempDir() {
  const dir = await mkdtemp(path.join(os.tmpdir(), "repoready-cfg-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    await rm(dir, { recursive: true, force: true });
  }
});

describe("config support", () => {
  it("plans default repopilot.config.json and loads custom overrides", async () => {
    const dir = await createTempDir();
    const plan = await planConfigInit(dir);
    expect(plan.exists).toBe(false);
    expect(JSON.parse(plan.content)).toMatchObject({
      maxFileSizeMB: 5,
      disabledChecks: []
    });

    await writeFile(
      path.join(dir, "repopilot.config.json"),
      JSON.stringify({
        ignore: ["custom_ignored"],
        disabledChecks: ["git-not-initialized"],
        severityOverrides: { "readme-missing": "warning" },
        maxFileSizeMB: 1
      })
    );

    const { config, exists, error } = await loadConfig(dir);
    expect(exists).toBe(true);
    expect(error).toBeNull();
    expect(config.ignore).toEqual(["custom_ignored"]);
    expect(config.disabledChecks).toEqual(["git-not-initialized"]);
    expect(config.severityOverrides).toEqual({ "readme-missing": "warning" });
    expect(config.maxFileSizeMB).toBe(1);
  });

  it("applies ignore, disabledChecks, severityOverrides, and maxFileSizeMB during scan & analysis", async () => {
    const dir = await createTempDir();
    await mkdir(path.join(dir, "custom_ignored"), { recursive: true });
    await writeFile(path.join(dir, "custom_ignored", "skip.js"), "ignored");
    await writeFile(path.join(dir, "index.js"), "console.log(1);");
    await writeFile(path.join(dir, "medium.bin"), Buffer.alloc(1.2 * 1024 * 1024));
    await writeFile(
      path.join(dir, "repopilot.config.json"),
      JSON.stringify({
        ignore: ["custom_ignored"],
        disabledChecks: ["git-not-initialized"],
        severityOverrides: { "readme-missing": "warning" },
        maxFileSizeMB: 1
      })
    );

    const scanResult = await scanRepository(dir);
    expect(scanResult.files).not.toContain(path.join("custom_ignored", "skip.js"));

    const { issues } = await runAllAnalyzers(scanResult);
    const ids = issues.map((i) => i.id);

    expect(ids).not.toContain("git-not-initialized");
    expect(ids).toContain("git-large-files");
    const readmeIssue = issues.find((i) => i.id === "readme-missing");
    expect(readmeIssue?.severity).toBe("warning");
  });
});

describe("duplicate file detection", () => {
  it("detects files with identical size and content hash", async () => {
    const dir = await createTempDir();
    await writeFile(path.join(dir, "a.txt"), "identical content here");
    await writeFile(path.join(dir, "b.txt"), "identical content here");
    await writeFile(path.join(dir, "c.txt"), "different content");

    const scanResult = await scanRepository(dir);
    const issues = await analyzeProject(scanResult);

    const dupIssue = issues.find((i) => i.id === "project-duplicate-files");
    expect(dupIssue).toBeDefined();
    expect(dupIssue.message).toContain("a.txt");
    expect(dupIssue.message).toContain("b.txt");
  });
});

describe("buildDirectoryTree", () => {
  it("renders a depth-limited tree printout", () => {
    const files = [
      "package.json",
      path.join("src", "cli.js"),
      path.join("src", "utils", "deep", "helper.js")
    ];
    const lines = buildDirectoryTree(files, 2);
    const joined = lines.join("\n");

    expect(joined).toContain("package.json");
    expect(joined).toContain("src/");
    expect(joined).toContain("cli.js");
    expect(joined).toContain("utils/");
    expect(joined).not.toContain("helper.js");
  });
});
