import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { analyzeProject, detectProjectInfo } from "../src/analyzers/projectAnalyzer.js";
import { scanRepository } from "../src/utils/scanner.js";

const tempDirs = [];

async function createTempDir() {
  const dir = await mkdtemp(path.join(os.tmpdir(), "repoready-proj-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    await rm(dir, { recursive: true, force: true });
  }
});

describe("projectAnalyzer", () => {
  it("detects Node.js + React + Express project", async () => {
    const dir = await createTempDir();
    await writeFile(
      path.join(dir, "package.json"),
      JSON.stringify({
        name: "web-app",
        dependencies: { react: "^18.0.0", express: "^4.18.0" }
      })
    );
    await mkdir(path.join(dir, "src"), { recursive: true });
    await writeFile(path.join(dir, "src", "App.jsx"), "export default function App() {}");

    const scan = await scanRepository(dir);
    const info = await detectProjectInfo(scan);

    expect(info.type).toBe("Node.js");
    expect(info.languages).toContain("JavaScript");
    expect(info.frameworks).toEqual(expect.arrayContaining(["React", "Express"]));
    expect(info.fileCount).toBe(2);
    expect(info.folderSummary).toEqual({ "(root)": 1, src: 1 });
  });

  it("detects Python + Flask project", async () => {
    const dir = await createTempDir();
    await writeFile(path.join(dir, "requirements.txt"), "flask==3.0.0\n");
    await writeFile(path.join(dir, "app.py"), "from flask import Flask\n");

    const scan = await scanRepository(dir);
    const info = await detectProjectInfo(scan);

    expect(info.type).toBe("Python");
    expect(info.languages).toContain("Python");
    expect(info.frameworks).toContain("Flask");
  });

  it("detects Static Website project", async () => {
    const dir = await createTempDir();
    await writeFile(path.join(dir, "index.html"), "<h1>Hello</h1>");
    await writeFile(path.join(dir, "styles.css"), "body {}");

    const scan = await scanRepository(dir);
    const info = await detectProjectInfo(scan);

    expect(info.type).toBe("Static Website");
    expect(info.languages).toEqual(expect.arrayContaining(["HTML", "CSS"]));
  });

  it("returns structured issues for invalid package.json", async () => {
    const dir = await createTempDir();
    await writeFile(path.join(dir, "package.json"), "{ bad json");

    const scan = await scanRepository(dir);
    const issues = await analyzeProject(scan);

    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      id: "project-invalid-package-json",
      severity: "error"
    });
  });
});
