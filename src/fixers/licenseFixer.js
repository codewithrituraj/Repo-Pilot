import { access, writeFile } from "node:fs/promises";
import path from "node:path";

export const FIX_ID = "license";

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
 * Generates an MIT LICENSE string for the given author.
 * @param {string} author
 * @returns {string}
 */
export function buildMitLicense(author = "Project Contributors") {
  const year = new Date().getFullYear();
  const cleanAuthor = author && author.trim() ? author.trim() : "Project Contributors";

  return `MIT License

Copyright (c) ${year} ${cleanAuthor}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;
}

/**
 * Plans creating a missing MIT LICENSE file. Never overwrites an existing LICENSE.
 * @param {object} context
 * @param {object} context.scanResult
 * @param {string} [context.author]
 * @returns {Promise<object | null>}
 */
export async function planLicenseFix({ scanResult, author }) {
  if (scanResult.keyFiles.license) {
    return null;
  }

  const targetPath = path.join(scanResult.rootPath, "LICENSE");
  if (await fileExists(targetPath)) {
    return null;
  }

  const resolvedAuthor =
    author ||
    (typeof scanResult.packageJson?.author === "string" && scanResult.packageJson.author.trim()) ||
    "Project Contributors";
  const content = buildMitLicense(resolvedAuthor);

  return {
    fixId: FIX_ID,
    action: "Create LICENSE (MIT)",
    description: `Create MIT LICENSE for "${resolvedAuthor}"`,
    targetPath,
    previewTitle: "LICENSE (new file)",
    preview: content,
    async apply() {
      if (await fileExists(targetPath)) {
        throw new Error(`LICENSE already exists at ${targetPath}`);
      }
      await writeFile(targetPath, content, "utf8");
    }
  };
}
