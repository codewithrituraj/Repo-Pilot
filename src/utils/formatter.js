import { createInterface } from "node:readline/promises";
import chalk from "chalk";

/**
 * Prints a bordered preview of file content before writing.
 * @param {string} title
 * @param {string} content
 */
export function printFilePreview(title, content) {
  console.log("");
  console.log(chalk.bold.cyan(`Preview: ${title}`));
  console.log(chalk.gray("─".repeat(48)));
  console.log(content.trimEnd());
  console.log(chalk.gray("─".repeat(48)));
}

/**
 * Prompts the user for y/N confirmation in an interactive terminal.
 * Returns true if --yes is passed, or false in non-interactive terminals
 * when --yes is not provided.
 * @param {string} question
 * @param {{ yes?: boolean }} [options]
 * @returns {Promise<boolean>}
 */
export async function confirmAction(question, { yes = false } = {}) {
  if (yes) {
    return true;
  }

  if (!process.stdin.isTTY) {
    console.log(chalk.yellow("Non-interactive terminal detected. Pass --yes to confirm or --dry-run to preview."));
    return false;
  }

  const rl = createInterface({
    input: process.stdin,
    output: process.stdout
  });

  try {
    const answer = await rl.question(`${question} (y/N): `);
    return answer.trim().toLowerCase() === "y" || answer.trim().toLowerCase() === "yes";
  } finally {
    rl.close();
  }
}

/**
 * Prompts the user for a text value in an interactive terminal, returning
 * defaultValue if empty or in non-interactive mode.
 * @param {string} question
 * @param {string} [defaultValue=""]
 * @returns {Promise<string>}
 */
export async function askTextInput(question, defaultValue = "") {
  if (!process.stdin.isTTY) {
    return defaultValue;
  }

  const rl = createInterface({
    input: process.stdin,
    output: process.stdout
  });

  try {
    const suffix = defaultValue ? ` (${defaultValue})` : "";
    const answer = await rl.question(`${question}${suffix}: `);
    return answer.trim() || defaultValue;
  } finally {
    rl.close();
  }
}
