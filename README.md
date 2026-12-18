# RepoPilot

Make every code repository ready for development, collaboration and delivery.

RepoPilot is a command-line tool that analyzes a project and reports what is missing, misconfigured or risky. It gives a health score out of 100 and a list of recommended actions.

## Features

- Detects project type and frameworks (Node.js, Python, Java, Go and more)
- Checks the README for essential sections
- Checks git hygiene: missing .gitignore, tracked .env files, sensitive files, oversized files
- Scans source files locally for hardcoded secrets (AWS, GitHub, OpenAI/Stripe, Google, Slack, JWTs, private keys) with masked previews
- Checks package.json configuration and missing scripts
- Breaks down health scores across 5 categories (`documentation`, `git`, `security`, `testing`, `configuration`) and highlights the weakest category
- Automatically fixes safe repository issues (`license`, `gitignore`, `env-example`, `readme`, `test-script`) with previews and before/after scores
- Installs a fast Git pre-commit hook (`repopilot hook install`) to block commits containing staged secrets or Git hygiene errors
- Generates a README and a .gitignore with safe previews
- Exports reports as JSON or prints a Markdown health badge (`--badge`)
- Runs fully locally. Your code is never uploaded anywhere

## Installation

Requires Node.js 20 or later.

```bash
npm install -g repopilot-cli
```

To update an existing global installation:

```bash
repopilot update
```

Or using npm directly:

```bash
npm update -g repopilot-cli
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
| `repopilot check --badge` | Print a Markdown health badge line for your README |
| `repopilot check --hook` | Run fast staged-file secret and git hygiene checks |
| `repopilot hook install` | Install the pre-commit hook in `.git/hooks/pre-commit` |
| `repopilot hook status` | Check whether the RepoPilot pre-commit hook is installed |
| `repopilot hook uninstall` | Remove RepoPilot's block from `.git/hooks/pre-commit` |
| `repopilot init` | Create a repopilot.config.json |
| `repopilot readme` | Generate a README.md |
| `repopilot gitignore` | Generate a .gitignore |
| `repopilot fix` | Interactively apply safe automatic fixes |
| `repopilot fix --dry-run` | Preview automatic fixes |
| `repopilot fix --only <fixId>` | Apply a single fix (`license`, `gitignore`, `env-example`, `readme`, `test-script`) |
| `repopilot report --json` | Export a JSON report |
| `repopilot update` | Check for updates and update `repopilot-cli` globally |
| `repopilot update --check` | Check if a newer version is available without installing |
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

Run `repopilot init` to create a `repopilot.config.json` where you can ignore paths, disable checks, override severities, and toggle `"secret-scanner": true | false`. Add `repopilot-ignore` in a comment to skip a specific line during secret scanning.

## Git Hook

Install a fast pre-commit hook that checks only staged files for hardcoded secrets and Git hygiene errors before each commit:

```bash
repopilot hook install
repopilot hook status
repopilot hook uninstall
```

- If `.git/hooks/pre-commit` already exists, RepoPilot preserves your existing commands and appends its own block between `# repopilot-start` and `# repopilot-end` markers.
- `repopilot hook uninstall` removes only RepoPilot's marker block and leaves any other hook commands intact.
- Hook mode (`repopilot check --hook`) prints only errors (with file, line, and fix instructions) and exits with code `1` to block the commit. To bypass the check once, run `git commit --no-verify`.

## Contributing

Each analyzer lives in `src/analyzers/` and works independently. To add a check, create a new analyzer that returns a list of issues and register it in `src/analyzers/index.js`.

## License

MIT
