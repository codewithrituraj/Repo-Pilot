# RepoReady

An open-source Node.js CLI tool that analyzes any code repository and reports its health: what is missing, misconfigured, or risky — with a 0–100 health score and actionable recommendations.

## Privacy & Local Execution

RepoReady runs **100% locally** on your machine. It makes zero network requests and never uploads, transmits, or shares any of your repository files, secrets, or metadata.

## Installation

Requires **Node.js 18+**.

```bash
# Install globally from npm
npm install -g repoready

# Or run directly without installing
npx repoready check
```

For local development:

```bash
git clone https://github.com/codewithrituraj/Repo-Ready.git
cd repoready
npm install
npm link
```

## Commands

### `repoready check [path]`

Scans a repository, detects project type/languages/frameworks, runs all analyzers, calculates a health score, and prints a **PROJECT HEALTH REPORT**.

- Exits with code `1` if any `error`-level issue is found (useful in CI pipelines), and `0` otherwise.

```bash
repoready check
repoready check ./my-project
repoready check --verbose
repoready check --json
```

### `repoready report [path]`

Generates a repository health report with JSON export support.

```bash
repoready report
repoready report --json
repoready report --json --out report.json
```

### `repoready gitignore [path]`

Detects the project type (`Node.js`, `Python`, `Java`, `Go`, `Static Website`) and generates a `.gitignore`. If a `.gitignore` already exists, it previews only the missing rules and merges them without duplicating existing entries.

```bash
repoready gitignore --dry-run
repoready gitignore
repoready gitignore --yes
```

### `repoready readme [path]`

Generates a `README.md` tailored to your project metadata (`package.json`, folder name, detected frameworks, scripts, and license). Always previews first and asks before writing or overwriting.

```bash
repoready readme --dry-run
repoready readme
```

### `repoready fix [path]`

Lists auto-fixable missing essentials (`README.md`, `.gitignore`, `LICENSE`, `.env.example`), previews all generated files, and applies them after confirmation. When generating `.env.example` from `.env`, only variable keys are extracted — secret values are never copied.

```bash
repoready fix --dry-run
repoready fix
repoready fix --yes
```

### `repoready init [path]`

Creates a `repoready.config.json` file in the target repository.

```bash
repoready init --dry-run
repoready init
```

## Sample Output

```text
================================================
             PROJECT HEALTH REPORT              
================================================
Path:        /path/to/my-project
Project:     Node.js (24 files)
Languages:   JavaScript
Score:       86 / 100 (Good)  [0 error, 2 warning, 0 info]

CHECKS
────────────────────────────────────────────────
  ✓ README         Present and well-structured
  ✓ LICENSE        Present
  ! .gitignore     Missing common ignore rules
  ✓ Secrets        No exposed secrets detected
  ✓ File Sizes     No oversized files
  ! package.json   Incomplete metadata or scripts

RECOMMENDED ACTIONS
────────────────────────────────────────────────
  1. ! [warning] .gitignore is missing common ignore rules
     Consider ignoring: dist/ or build/.
     Action: Add dist/ or build/ to your .gitignore file.
  2. ! [warning] Incomplete package.json metadata
     Missing recommended field(s) in package.json: author.
     Action: Populate author in package.json.

PROJECT STRUCTURE
────────────────────────────────────────────────
  ├── .gitignore
  ├── LICENSE
  ├── package.json
  ├── README.md
  └── src/
      └── index.js
```

## Configuration (`repoready.config.json`)

Place a `repoready.config.json` in your repository root (or run `repoready init`):

```json
{
  "ignore": ["dist", "build", "coverage"],
  "disabledChecks": ["package-missing-start-script"],
  "severityOverrides": {
    "readme-missing": "warning"
  },
  "maxFileSizeMB": 5
}
```

- `ignore`: Extra folder or file names ignored by the scanner.
- `disabledChecks`: Array of issue IDs to suppress.
- `severityOverrides`: Map of issue ID to `"error"`, `"warning"`, or `"info"`.
- `maxFileSizeMB`: Threshold for oversized file warnings (default: `5`).

## Contributing

Contributions are welcome! See [CONTRIBUTING.md](CONTRIBUTING.md) for instructions on running tests and adding new analyzers.

## License

[MIT](LICENSE)
