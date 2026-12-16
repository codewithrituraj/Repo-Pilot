import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runAllAnalyzers } from "../src/analyzers/index.js";
import { detectProjectInfo } from "../src/analyzers/projectAnalyzer.js";
import { applyAutoFixes, planAutoFixes } from "../src/generators/fixGenerator.js";
import {
  generateGitignoreContent,
  planGitignoreUpdate
} from "../src/generators/gitignoreGenerator.js";
import { generateReadmeContent, planReadmeCreate } from "../src/generators/readmeGenerator.js";
import { scanRepository } from "../src/utils/scanner.js";

const tempDirs = [];

async function createTempDir() {
  const dir = await mkdtemp(path.join(os.tmpdir(), "repoready-gen-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    await rm(dir, { recursive: true, force: true });
  }
});

describe("gitignoreGenerator", () => {
  it("generates language-specific + general rules", () => {
    const nodeIgnore = generateGitignoreContent("Node.js");
    expect(nodeIgnore).toContain("node_modules/");
    expect(nodeIgnore).toContain(".DS_Store");

    const pyIgnore = generateGitignoreContent("Python");
    expect(pyIgnore).toContain("__pycache__/");
    expect(pyIgnore).toContain(".venv/");
  });

  it("merges missing rules into existing .gitignore without duplicating", async () => {
    const dir = await createTempDir();
    await writeFile(path.join(dir, ".gitignore"), "node_modules/\n.env\n");

    const plan = await planGitignoreUpdate(dir, "Node.js");
    expect(plan.exists).toBe(true);
    expect(plan.hasChanges).toBe(true);
    expect(plan.additions).not.toContain("node_modules/");
    expect(plan.additions).not.toContain(".env");
    expect(plan.additions).toContain("dist/");

    // Count occurrences of node_modules in merged content: should appear only once.
    const matches = plan.content.match(/node_modules\//g) || [];
    expect(matches).toHaveLength(1);
  });
});

describe("readmeGenerator", () => {
  it("generates README content from package.json and project info", async () => {
    const dir = await createTempDir();
    await writeFile(
      path.join(dir, "package.json"),
      JSON.stringify({
        name: "cool-cli",
        description: "A cool CLI tool.",
        license: "MIT",
        scripts: { start: "node index.js", test: "vitest run" }
      })
    );

    const scanResult = await scanRepository(dir);
    const projectInfo = await detectProjectInfo(scanResult);
    const content = generateReadmeContent({ scanResult, projectInfo });

    expect(content).toContain("# cool-cli");
    expect(content).toContain("A cool CLI tool.");
    expect(content).toContain("npm install");
    expect(content).toContain("npm run test");
    expect(content).toContain("MIT");
  });

  it("detects when README.md already exists", async () => {
    const dir = await createTempDir();
    await writeFile(path.join(dir, "README.md"), "# Existing");
    const scanResult = await scanRepository(dir);
    const projectInfo = await detectProjectInfo(scanResult);

    const plan = await planReadmeCreate(dir, { scanResult, projectInfo });
    expect(plan.exists).toBe(true);
  });
});

describe("fixGenerator", () => {
  it("plans and applies missing .gitignore, README.md, LICENSE, and .env.example without copying secrets", async () => {
    const dir = await createTempDir();
    await writeFile(path.join(dir, "package.json"), JSON.stringify({ name: "fix-demo", author: "Ada" }));
    await writeFile(path.join(dir, ".env"), "SECRET_KEY=super_secret_value\nPORT=4000\n");

    const scanResult = await scanRepository(dir);
    const projectInfo = await detectProjectInfo(scanResult);
    const { issues } = await runAllAnalyzers(scanResult);

    const fixes = await planAutoFixes({ scanResult, projectInfo, issues });
    const actions = fixes.map((f) => f.action);

    expect(actions).toContain("Create .gitignore");
    expect(actions).toContain("Create README.md");
    expect(actions).toContain("Create LICENSE (MIT)");
    expect(actions).toContain("Create .env.example");

    await applyAutoFixes(fixes);

    const envExample = await readFile(path.join(dir, ".env.example"), "utf8");
    expect(envExample).toContain("SECRET_KEY=");
    expect(envExample).toContain("PORT=");
    expect(envExample).not.toContain("super_secret_value");
  });

  it("updates existing .gitignore when .env is not ignored", async () => {
    const dir = await createTempDir();
    await writeFile(path.join(dir, "package.json"), JSON.stringify({ name: "env-fix" }));
    await writeFile(path.join(dir, ".gitignore"), "node_modules/\ndist/\n");
    await writeFile(path.join(dir, ".env"), "PORT=3000\n");

    const scanResult = await scanRepository(dir);
    const projectInfo = await detectProjectInfo(scanResult);
    const { issues } = await runAllAnalyzers(scanResult);

    const fixes = await planAutoFixes({ scanResult, projectInfo, issues });
    expect(fixes.some((f) => f.action === "Update .gitignore")).toBe(true);

    await applyAutoFixes(fixes);
    const updatedGitignore = await readFile(path.join(dir, ".gitignore"), "utf8");
    expect(updatedGitignore).toContain(".env");
  });
});
