# Contributing to RepoReady

Thank you for your interest in contributing to RepoReady!

## Development Setup

```bash
git clone https://github.com/codewithrituraj/Repo-Ready.git
cd repoready
npm install
npm test
```

To test the CLI globally while developing:

```bash
npm link
repoready check .
```

## Project Architecture

RepoReady is organized into independent layers:

- `src/utils/scanner.js`: Walks the target directory with `fast-glob` and builds a `scanResult` object.
- `src/analyzers/`: Independent analyzer modules. Analyzers take `scanResult` and return an array of issues. **Analyzers must never import each other.**
- `src/analyzers/index.js`: Central registry that runs all analyzers and isolates errors.
- `src/utils/scoring.js`: Computes the 0–100 health score from issue severities.
- `src/reports/`: Terminal and JSON report formatters.
- `src/generators/`: Safe file generators (`--dry-run` and confirmation prompts).

## How to Add a New Analyzer

1. Create a new file in `src/analyzers/`, for example `src/analyzers/dockerAnalyzer.js`.
2. Export an async function that accepts `scanResult` and returns an array of issues matching this exact shape:

```js
/**
 * @param {object} scanResult
 * @returns {Promise<Array<{ id: string, severity: "error" | "warning" | "info", title: string, message: string, recommendation: string }>>}
 */
export async function analyzeDocker(scanResult) {
  const issues = [];

  if (scanResult.files.includes("Dockerfile") && !scanResult.files.includes(".dockerignore")) {
    issues.push({
      id: "docker-missing-dockerignore",
      severity: "warning",
      title: "Missing .dockerignore",
      message: "A Dockerfile is present without a .dockerignore file.",
      recommendation: "Add a .dockerignore to exclude node_modules, .git, and local secrets from images."
    });
  }

  return issues;
}
```

3. Register it in `src/analyzers/index.js` by adding one line to `ANALYZERS`:

```js
import { analyzeDocker } from "./dockerAnalyzer.js";

export const ANALYZERS = [
  { name: "project", run: analyzeProject },
  { name: "readme", run: analyzeReadme },
  { name: "git", run: analyzeGit },
  { name: "package", run: analyzePackage },
  { name: "docker", run: analyzeDocker }
];
```

4. Add unit tests in `tests/` using temporary fixture directories (`mkdtemp` + `rm` in `afterEach`).
5. Run `npm test` and verify all tests pass across platforms (use `node:path` instead of hardcoded `"/"`).
