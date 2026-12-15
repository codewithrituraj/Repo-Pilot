# Changelog

All notable changes to this project will be documented in this file.

## [0.1.0] - 2026-12-15

### Added
- CLI entrypoint (`repoready`) with `check`, `report`, `init`, `readme`, `gitignore`, and `fix` commands.
- Cross-platform repository scanner (`fast-glob`) with `repoready.config.json` ignore support.
- Independent analyzers: `projectAnalyzer`, `readmeAnalyzer`, `gitAnalyzer`, and `packageAnalyzer` plus error-isolated registry.
- Duplicate file detection (size + SHA-256 hash) and configurable oversized file detection.
- Health scoring (`0–100` with severity weights), terminal health report with depth-limited directory tree, and JSON export (`--json`, `--out`).
- Safe file generators (`.gitignore` smart merge, `README.md`, `LICENSE`, `.env.example`, `repoready.config.json`) with `--dry-run`, preview, and confirmation prompts.
- Vitest test suite and GitHub Actions CI matrix (Ubuntu, Windows, macOS on Node 18 and 20).
