# Changelog

All notable changes to this project will be documented in this file.

## [Unreleased]

### Added
- `repopilot update` command (`--check`, `--yes`) to check the npm registry for a newer release and update `repopilot-cli` globally.

## [0.2.0] - 2026-12-16

### Added
- Secret scanner analyzer (`src/analyzers/secretAnalyzer.js`) detecting hardcoded AWS, GitHub, OpenAI/Stripe, Google, Slack, JWT, private key blocks, and generic secret assignments with masked previews (`abcd****`), `repopilot-ignore` line suppression, placeholder filtering, and `"secret-scanner"` toggle in `repopilot.config.json`.
- Dedicated `src/fixers/` modules (`licenseFixer`, `gitignoreFixer`, `envExampleFixer`, `readmeFixer`, `testScriptFixer`) linked via `fixId` on fixable analyzer issues, supporting `repopilot fix --only <fixId>`, `--dry-run`, `--yes`, safe non-overwriting writes, and before/after health scores.
- Category score breakdown across `documentation`, `git`, `security`, `testing`, and `configuration`, with per-category visual bars and weakest-category highlight (`Start with: <Category> (<score>)`) in terminal reports, plus category scores in JSON reports.
- Local Markdown health badge output via `repopilot check --badge`.
- Git pre-commit hook support (`repopilot hook install`, `repopilot hook uninstall`, `repopilot hook status`) and `repopilot check --hook` mode for fast staged-file secret and git hygiene checks, preserving existing hooks with `# repopilot-start` / `# repopilot-end` markers and supporting `git commit --no-verify` bypass.

### Changed
- Renamed package from RepoReady to `repopilot-cli` with the `repopilot` CLI binary.
- Renamed the project configuration file to `repopilot.config.json`.
- Updated minimum Node.js engine requirement to `>=20.0.0`.

## [0.1.0] - 2026-12-15

### Added
- CLI entrypoint (`repopilot`) with `check`, `report`, `init`, `readme`, `gitignore`, and `fix` commands.
- Cross-platform repository scanner (`fast-glob`) with `repopilot.config.json` ignore support.
- Independent analyzers: `projectAnalyzer`, `readmeAnalyzer`, `gitAnalyzer`, and `packageAnalyzer` plus error-isolated registry.
- Duplicate file detection (size + SHA-256 hash) and configurable oversized file detection.
- Health scoring (`0–100` with severity weights), terminal health report with depth-limited directory tree, and JSON export (`--json`, `--out`).
- Safe file generators (`.gitignore` smart merge, `README.md`, `LICENSE`, `.env.example`, `repopilot.config.json`) with `--dry-run`, preview, and confirmation prompts.
- Vitest test suite and GitHub Actions CI matrix (Ubuntu, Windows, macOS on Node 18 and 20).
