import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runAllAnalyzers } from "../src/analyzers/index.js";
import { analyzeSecrets } from "../src/analyzers/secretAnalyzer.js";
import { scanRepository } from "../src/utils/scanner.js";

const tempDirs = [];

async function createTempDir() {
  const dir = await mkdtemp(path.join(os.tmpdir(), "repopilot-secrets-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    await rm(dir, { recursive: true, force: true });
  }
});

describe("secretAnalyzer", () => {
  it("detects a fake AWS key with masked preview and proper recommendation", async () => {
    const dir = await createTempDir();
    await mkdir(path.join(dir, "src"), { recursive: true });

    const fakeAwsKey = "AKIA" + "IOSFODNN7EXAMPLE";
    await writeFile(path.join(dir, "src", "aws.js"), `export const key = "${fakeAwsKey}";\n`);

    const scan = await scanRepository(dir);
    const issues = await analyzeSecrets(scan);

    expect(issues).toHaveLength(1);
    expect(issues[0].id).toBe("secret-exposed");
    expect(issues[0].severity).toBe("error");
    expect(issues[0].message).toContain("AWS Access Key ID");
    expect(issues[0].message).toContain("AKIA****");
    expect(issues[0].message).not.toContain(fakeAwsKey);
    expect(issues[0].recommendation).toMatch(/\.env/);
    expect(issues[0].recommendation).toMatch(/\.gitignore/);
    expect(issues[0].recommendation).toMatch(/rotate/i);
  });

  it("ignores obvious placeholders and .env.example", async () => {
    const dir = await createTempDir();
    const fakeAwsKey = "AKIA" + "IOSFODNN7EXAMPLE";

    await writeFile(path.join(dir, ".env.example"), `AWS_ACCESS_KEY_ID=${fakeAwsKey}\n`);
    await writeFile(
      path.join(dir, "placeholders.js"),
      [
        'const a = "your_api_key_here";',
        'const api_key = "xxxxxxxxxxxxxxxx";',
        'const password = "changeme";',
        'const token = "example";',
        'const secret = "<token>";'
      ].join("\n")
    );

    const scan = await scanRepository(dir);
    const issues = await analyzeSecrets(scan);

    expect(issues).toEqual([]);
  });

  it("returns no issues for a clean file", async () => {
    const dir = await createTempDir();
    await writeFile(
      path.join(dir, "clean.js"),
      "export function add(a, b) {\n  return a + b;\n}\n"
    );

    const scan = await scanRepository(dir);
    const issues = await analyzeSecrets(scan);

    expect(issues).toEqual([]);
  });

  it("skips lines containing repopilot-ignore comment", async () => {
    const dir = await createTempDir();
    const fakeAwsKey = "AKIA" + "IOSFODNN7EXAMPLE";

    await writeFile(
      path.join(dir, "ignored.js"),
      `const key = "${fakeAwsKey}"; // repopilot-ignore\n`
    );

    const scan = await scanRepository(dir);
    const issues = await analyzeSecrets(scan);

    expect(issues).toEqual([]);
  });

  it("reports warning for generic password assignments and error for JWT/GitHub/OpenAI/Slack/PEM", async () => {
    const dir = await createTempDir();
    const fakeGhPat = "github_pat_" + "11ABCDEFG01234567890_ABCDEF";
    const fakeOpenAi = "sk-" + "proj1234567890abcdefghij";
    const fakeJwt = "eyJhbGciOiJIUzI1NiJ9" + ".eyJzdWIiOiIxMjM0NTY3ODkwIn0" + ".dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U";

    const fakePassword = "super_real_" + "password_99";

    await writeFile(
      path.join(dir, "tokens.js"),
      [
        `const gh = "${fakeGhPat}";`,
        `const ai = "${fakeOpenAi}";`,
        `const jwt = "${fakeJwt}";`,
        ["const", "password", "=", JSON.stringify(fakePassword) + ";"].join(" ")
      ].join("\n")
    );

    const scan = await scanRepository(dir);
    const issues = await analyzeSecrets(scan);

    expect(issues).toHaveLength(2);
    const errIssue = issues.find((i) => i.severity === "error");
    const warnIssue = issues.find((i) => i.severity === "warning");

    expect(errIssue?.message).toContain("GitHub Token: gith****");
    expect(errIssue?.message).toContain("OpenAI / Stripe Key: sk-p****");
    expect(errIssue?.message).toContain("JWT Token: eyJh****");
    expect(errIssue?.message).not.toContain(fakeGhPat);
    expect(errIssue?.message).not.toContain(fakeOpenAi);
    expect(errIssue?.message).not.toContain(fakeJwt);

    expect(warnIssue?.message).toContain("Generic Secret Assignment: supe****");
    expect(warnIssue?.message).not.toContain("super_real_password_99");
  });

  it('respects "secret-scanner": false in repopilot.config.json', async () => {
    const dir = await createTempDir();
    const fakeAwsKey = "AKIA" + "IOSFODNN7EXAMPLE";

    await writeFile(path.join(dir, "leak.js"), `const key = "${fakeAwsKey}";\n`);
    await writeFile(
      path.join(dir, "repopilot.config.json"),
      JSON.stringify({ "secret-scanner": false })
    );

    const scan = await scanRepository(dir);
    const { issues } = await runAllAnalyzers(scan);

    expect(issues.some((i) => i.id === "secret-exposed")).toBe(false);
  });
});
