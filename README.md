# RepoPilot

Make every code repository ready for development, collaboration and delivery.

RepoPilot is a command-line tool that analyzes a project and reports what is missing, misconfigured or risky. It gives a health score out of 100 and a list of recommended actions.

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
npm install -g repopilot-cli
```

To run it from a local clone during development:

```bash
git clone https://github.com/codewithrituraj/Repo-Ready.git
cd repoready
npm install
npm link
```

## Usage

Run these commands inside any project folder:

| Command | What it does |
|---|---|
| `repopilot check` | Analyze the current project |
| `repopilot check ./folder` | Analyze another folder |
| `repopilot check --json` | Print the result as JSON |
| `repopilot init` | Create a repopilot.config.json |
| `repopilot readme` | Generate a README.md |
| `repopilot gitignore` | Generate a .gitignore |
| `repopilot fix --dry-run` | Preview automatic fixes |
| `repopilot report --json` | Export a JSON report |
| `repopilot --help` | Show help |

Pass `--dry-run` to preview changes without writing files, or `--yes` to `init`, `readme`, `gitignore`, or `fix` to skip the confirmation prompt.

## Examples

```bash
cd my-project
repopilot check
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
repopilot report --json --out report.json
```

## Configuration

Run `repopilot init` to create a `repopilot.config.json` where you can ignore paths, disable checks and override severities.

## Contributing

Each analyzer lives in `src/analyzers/` and works independently. To add a check, create a new analyzer that returns a list of issues and register it in `src/analyzers/index.js`.

## License

MIT
