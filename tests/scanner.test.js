import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ScanError, scanRepository } from "../src/utils/scanner.js";

const tempDirs = [];

async function createTempDir() {
  const dir = await mkdtemp(path.join(os.tmpdir(), "repoready-scan-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    // Restore permissions in case a permission test changed them.
    await chmod(dir, 0o755).catch(() => {});
    await rm(dir, { recursive: true, force: true });
  }
});

describe("scanRepository", () => {
  it("lists files, ignores node_modules/dist/.git, and detects key files", async () => {
    const dir = await createTempDir();

    await writeFile(path.join(dir, "README.md"), "# Demo\n");
    await writeFile(path.join(dir, "LICENSE"), "MIT\n");
    await writeFile(path.join(dir, ".gitignore"), "node_modules/\n");
    await writeFile(path.join(dir, ".env.example"), "PORT=3000\n");
    await writeFile(path.join(dir, "package.json"), JSON.stringify({ name: "demo" }));

    await mkdir(path.join(dir, "src"), { recursive: true });
    await writeFile(path.join(dir, "src", "index.js"), "console.log('hi');\n");

    await mkdir(path.join(dir, "tests"), { recursive: true });
    await writeFile(path.join(dir, "tests", "app.test.js"), "// test\n");

    await mkdir(path.join(dir, "node_modules", "pkg"), { recursive: true });
    await writeFile(path.join(dir, "node_modules", "pkg", "index.js"), "ignored");

    await mkdir(path.join(dir, "dist"), { recursive: true });
    await writeFile(path.join(dir, "dist", "bundle.js"), "ignored");

    await mkdir(path.join(dir, ".git"), { recursive: true });
    await writeFile(path.join(dir, ".git", "HEAD"), "ref: refs/heads/main\n");

    const result = await scanRepository(dir);

    expect(result.rootPath).toBe(path.resolve(dir));
    expect(result.isEmpty).toBe(false);
    expect(result.hasGitDir).toBe(true);
    expect(result.files).not.toContain(path.join("node_modules", "pkg", "index.js"));
    expect(result.files).not.toContain(path.join("dist", "bundle.js"));
    expect(result.files).toContain(path.join("src", "index.js"));
    expect(result.keyFiles).toEqual({
      readme: true,
      license: true,
      gitignore: true,
      env: false,
      envExample: true,
      packageJson: true,
      requirementsTxt: false,
      testsFolder: true
    });
    expect(result.packageJson).toEqual({ name: "demo" });
    expect(result.packageJsonError).toBeNull();
    expect(result.fileSizes["README.md"]).toBeGreaterThan(0);
  });

  it("handles invalid package.json safely without crashing", async () => {
    const dir = await createTempDir();
    await writeFile(path.join(dir, "package.json"), "{ invalid json");

    const result = await scanRepository(dir);

    expect(result.keyFiles.packageJson).toBe(true);
    expect(result.packageJson).toBeNull();
    expect(result.packageJsonError).toMatch(/Invalid JSON/);
  });

  it("handles an empty folder", async () => {
    const dir = await createTempDir();
    const result = await scanRepository(dir);

    expect(result.isEmpty).toBe(true);
    expect(result.files).toEqual([]);
  });

  it("throws ScanError when path does not exist", async () => {
    const missing = path.join(os.tmpdir(), "repoready-does-not-exist-xyz");
    await expect(scanRepository(missing)).rejects.toThrow(ScanError);
  });

  it("throws ScanError when path is a file instead of a directory", async () => {
    const dir = await createTempDir();
    const filePath = path.join(dir, "file.txt");
    await writeFile(filePath, "hello");

    await expect(scanRepository(filePath)).rejects.toThrow(ScanError);
  });
});
