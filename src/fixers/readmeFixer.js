import { access, writeFile } from "node:fs/promises";
import path from "node:path";
import { generateReadmeContent } from "../generators/readmeGenerator.js";

export const FIX_ID = "readme";

/**
 * Checks whether a file already exists at targetPath.
 * @param {string} targetPath
 * @returns {Promise<boolean>}
 */
async function fileExists(targetPath) {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Plans creating a missing README.md using readmeGenerator. Never overwrites an existing README.
 * @param {object} context
 * @param {object} context.scanResult
 * @param {object} context.projectInfo
 * @returns {Promise<object | null>}
 */
export async function planReadmeFix({ scanResult, projectInfo }) {
  if (scanResult.keyFiles.readme) {
    return null;
  }

  const targetPath = path.join(scanResult.rootPath, "README.md");
  if (await fileExists(targetPath)) {
    return null;
  }

  const content = generateReadmeContent({ scanResult, projectInfo });

  return {
    fixId: FIX_ID,
    action: "Create README.md",
    description: "Generate README.md with project metadata and usage instructions",
    targetPath,
    previewTitle: "README.md (new file)",
    preview: content,
    async apply() {
      if (await fileExists(targetPath)) {
        throw new Error(`README.md already exists at ${targetPath}`);
      }
      await writeFile(targetPath, content, "utf8");
    }
  };
}
