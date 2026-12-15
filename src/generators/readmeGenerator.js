import { access, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Builds project-type-specific installation and usage sections.
 * @param {object} scanResult
 * @param {object} projectInfo
 * @returns {{ installation: string, usage: string }}
 */
function buildTypeSections(scanResult, projectInfo) {
  const pkg = scanResult.packageJson;

  if (projectInfo.type === "Node.js") {
    const scripts = pkg?.scripts && typeof pkg.scripts === "object" ? pkg.scripts : {};
    const scriptLines = Object.entries(scripts).map(
      ([name, cmd]) => `- \`npm run ${name}\` — \`${cmd}\``
    );

    const installation = [
      "```bash",
      "npm install",
      "```"
    ].join("\n");

    const usageParts = [];
    if (scripts.start) {
      usageParts.push("```bash", "npm start", "```");
    } else {
      usageParts.push("```bash", "node index.js", "```");
    }
    if (scriptLines.length > 0) {
      usageParts.push("", "### Available Scripts", "", ...scriptLines);
    }

    return { installation, usage: usageParts.join("\n") };
  }

  if (projectInfo.type === "Python") {
    const installation = [
      "```bash",
      "python -m venv venv",
      "source venv/bin/activate  # On Windows: venv\\Scripts\\activate",
      scanResult.keyFiles.requirementsTxt ? "pip install -r requirements.txt" : "# Install dependencies",
      "```"
    ].join("\n");

    const usage = [
      "```bash",
      "python main.py",
      "```"
    ].join("\n");

    return { installation, usage };
  }

  if (projectInfo.type === "Java") {
    return {
      installation: "```bash\nmvn clean install\n```",
      usage: "```bash\nmvn spring-boot:run\n```"
    };
  }

  if (projectInfo.type === "Go") {
    return {
      installation: "```bash\ngo mod download\n```",
      usage: "```bash\ngo run .\n```"
    };
  }

  if (projectInfo.type === "Static Website") {
    return {
      installation: "No build step required. Clone or download the repository.",
      usage: "Open `index.html` in your web browser or serve the folder with a local HTTP server."
    };
  }

  return {
    installation: "Document how to install dependencies and set up the project here.",
    usage: "Document how to run and use the project here."
  };
}

/**
 * Generates a README.md string from scanned repository metadata.
 * @param {{ scanResult: object, projectInfo: object }} context
 * @returns {string}
 */
export function generateReadmeContent({ scanResult, projectInfo }) {
  const pkg = scanResult.packageJson;
  const projectName =
    (typeof pkg?.name === "string" && pkg.name.trim()) || path.basename(scanResult.rootPath);
  const description =
    (typeof pkg?.description === "string" && pkg.description.trim()) ||
    `A ${projectInfo.type} project${
      projectInfo.frameworks.length > 0 ? ` built with ${projectInfo.frameworks.join(", ")}` : ""
    }.`;

  const { installation, usage } = buildTypeSections(scanResult, projectInfo);
  const license =
    (typeof pkg?.license === "string" && pkg.license.trim()) ||
    (scanResult.keyFiles.license ? "See the [LICENSE](LICENSE) file for details." : "MIT");

  return [
    `# ${projectName}`,
    "",
    "## Description",
    "",
    description,
    "",
    "## Installation",
    "",
    installation,
    "",
    "## Usage",
    "",
    usage,
    "",
    "## License",
    "",
    license,
    ""
  ].join("\n");
}

/**
 * Plans creating a README.md file and checks whether one already exists.
 * @param {string} rootPath
 * @param {{ scanResult: object, projectInfo: object }} context
 * @returns {Promise<{ exists: boolean, targetPath: string, content: string }>}
 */
export async function planReadmeCreate(rootPath, context) {
  const targetPath = path.join(rootPath, "README.md");
  const content = generateReadmeContent(context);

  let exists = false;
  try {
    await access(targetPath);
    exists = true;
  } catch {
    exists = false;
  }

  return { exists, targetPath, content };
}

/**
 * Writes the README.md content to disk.
 * @param {string} targetPath
 * @param {string} content
 */
export async function writeReadme(targetPath, content) {
  await writeFile(targetPath, content, "utf8");
}
