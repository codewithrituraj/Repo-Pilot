# RepoReady

Make every code repository ready for development, collaboration and delivery.

RepoReady is a command-line tool that analyzes a project and reports what is missing, misconfigured or risky. It gives a health score out of 100 and a list of recommended actions.

## Features

- Detects project type and frameworks (Node.js, Python, Java, Go and more)
- Checks the README for essential sections
- Checks git hygiene: missing .gitignore, tracked .env files, sensitive files, oversized files
- Checks package.json configuration and missing scripts
- Generates a README and a .gitignore with safe previews
- Exports reports as JSON
- Runs fully locally. Your code is never uploaded anywhere

## Installation

```bash
npm install -g repoready
```

To run it from a local clone during development:

```bash
git clone <your-repo-url>
cd repoready
npm install
npm link
```

## Usage

Run these commands inside any project folder:

| Command | What it does |
|---|---|
| `repoready check` | Analyze the current project |
| `repoready check ./folder` | Analyze another folder |
| `repoready check --json` | Print the result as JSON |
| `repoready init` | Create a repoready.config.json |
| `repoready readme` | Generate a README.md |
| `repoready gitignore` | Generate a .gitignore |
| `repoready fix --dry-run` | Preview automatic fixes |
| `repoready report --json` | Export a JSON report |
| `repoready --help` | Show help |

## Examples

```bash
cd my-project
repoready check
```

```text
PROJECT HEALTH REPORT
Overall score: 86/100

✓ README.md found
! .gitignore is missing common ignore rules

RECOMMENDED ACTIONS
1. Add dist/ or build/ to .gitignore
```

Save a JSON report:

```bash
repoready report --json --out report.json
```

## Configuration

Run `repoready init` to create a `repoready.config.json` where you can ignore paths, disable checks and override severities.

## Contributing

Each analyzer lives in `src/analyzers/` and works independently. To add a check, create a new analyzer that returns a list of issues and register it in `src/analyzers/index.js`.

## License

MIT
