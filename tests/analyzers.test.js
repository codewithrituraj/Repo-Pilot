import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { analyzeGit } from "../src/analyzers/gitAnalyzer.js";
import { runAllAnalyzers } from "../src/analyzers/index.js";
import { analyzePackage } from "../src/analyzers/packageAnalyzer.js";
import { analyzeReadme } from "../src/analyzers/readmeAnalyzer.js";
import { scanRepository } from "../src/utils/scanner.js";

const tempDirs = [];

async function createTempDir() {
  const dir = await mkdtemp(path.join(os.tmpdir(), "repoready-analyzers-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    await rm(dir, { recursive: true, force: true });
  }
});

describe("readmeAnalyzer", () => {
  it("reports missing README", async () => {
    const dir = await createTempDir();
    await writeFile(path.join(dir, "index.js"), "console.log(1);");

    const scan = await scanRepository(dir);
    const issues = await analyzeReadme(scan);

    expect(issues.some((i) => i.id === "readme-missing" && i.severity === "error")).toBe(true);
  });

  it("reports short README and missing sections", async () => {
    const dir = await createTempDir();
    await writeFile(path.join(dir, "README.md"), "# My App\n\nShort text.");

    const scan = await scanRepository(dir);
    const issues = await analyzeReadme(scan);

    expect(issues.some((i) => i.id === "readme-too-short")).toBe(true);
    expect(issues.some((i) => i.id === "readme-missing-sections")).toBe(true);
  });

  it("passes when README has length >= 200 and all key sections", async () => {
    const dir = await createTempDir();
    const fullReadme = [
      "# RepoReady",
      "",
      "## Description",
      "A comprehensive repository health analyzer for local developer workflows and open source projects.",
      "",
      "## Installation",
      "Run npm install -g repoready to install the CLI globally on your machine.",
      "",
      "## Usage",
      "Run repoready check inside any project directory to inspect issues.",
      "",
      "## License",
      "MIT License."
    ].join("\n");
    await writeFile(path.join(dir, "README.md"), fullReadme);

    const scan = await scanRepository(dir);
    const issues = await analyzeReadme(scan);

    expect(issues).toEqual([]);
  });
});

describe("gitAnalyzer", () => {
  it("flags missing .gitignore, unignored .env, sensitive files, and large files", async () => {
    const dir = await createTempDir();
    await writeFile(path.join(dir, ".env"), "SECRET=123");
    await writeFile(path.join(dir, "id_rsa"), "PRIVATE KEY");
    await writeFile(path.join(dir, "big.bin"), Buffer.alloc(5 * 1024 * 1024 + 10));

    const scan = await scanRepository(dir);
    const issues = await analyzeGit(scan);
    const ids = issues.map((i) => i.id);

    expect(ids).toContain("git-not-initialized");
    expect(ids).toContain("git-missing-gitignore");
    expect(ids).toContain("git-env-not-ignored");
    expect(ids).toContain("git-sensitive-files");
    expect(ids).toContain("git-large-files");
  });

  it("does not flag .env when .gitignore ignores it", async () => {
    const dir = await createTempDir();
    await mkdir(path.join(dir, ".git"), { recursive: true });
    await writeFile(path.join(dir, ".gitignore"), ".env\nnode_modules/\ndist/\n");
    await writeFile(path.join(dir, ".env"), "SECRET=123");
    await writeFile(path.join(dir, "package.json"), JSON.stringify({ name: "app" }));

    const scan = await scanRepository(dir);
    const issues = await analyzeGit(scan);

    expect(issues).toEqual([]);
  });
});

describe("packageAnalyzer", () => {
  it("flags missing metadata fields, scripts, LICENSE, and .env.example", async () => {
    const dir = await createTempDir();
    await writeFile(path.join(dir, "package.json"), JSON.stringify({ name: "demo" }));
    await writeFile(path.join(dir, ".env"), "API_KEY=abc");

    const scan = await scanRepository(dir);
    const issues = await analyzePackage(scan);
    const ids = issues.map((i) => i.id);

    expect(ids).toContain("package-missing-license");
    expect(ids).toContain("package-missing-env-example");
    expect(ids).toContain("package-missing-fields");
    expect(ids).toContain("package-missing-test-script");
    expect(ids).toContain("package-missing-start-script");
  });
});

describe("runAllAnalyzers registry", () => {
  it("catches a throwing analyzer and continues running the others", async () => {
    const dir = await createTempDir();
    await writeFile(path.join(dir, "index.js"), "console.log(1);");
    const scan = await scanRepository(dir);

    const customRegistry = [
      {
        name: "broken",
        run: async () => {
          throw new Error("boom");
        }
      },
      {
        name: "readme",
        run: analyzeReadme
      }
    ];

    const { issues, analyzerErrors } = await runAllAnalyzers(scan, customRegistry);

    expect(analyzerErrors).toEqual([{ analyzer: "broken", message: "boom" }]);
    expect(issues.some((i) => i.id === "readme-missing")).toBe(true);
  });

  it("assigns a valid category to every issue emitted by all analyzers", async () => {
    const dir = await createTempDir();
    await writeFile(path.join(dir, "package.json"), JSON.stringify({ name: "demo" }));
    await writeFile(path.join(dir, ".env"), "API_KEY=abc\n");
    const scan = await scanRepository(dir);

    const { issues } = await runAllAnalyzers(scan);
    const validCategories = new Set([
      "documentation",
      "git",
      "security",
      "testing",
      "configuration"
    ]);

    expect(issues.length).toBeGreaterThan(0);
    for (const issue of issues) {
      expect(validCategories.has(issue.category)).toBe(true);
    }
  });
});
