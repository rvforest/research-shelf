import { readFileSync, readdirSync } from "node:fs";
import { join, dirname, relative, sep } from "node:path";
import ts from "typescript";

const allowed = {
  zotero: [
    "zotero",
    "bibliography",
    "operations/library.ts",
    "errors.ts",
    "response.ts",
  ],
  metadata: [
    "metadata",
    "bibliography",
    "operations/library.ts",
    "errors.ts",
    "response.ts",
    "fast-xml-parser",
  ],
  bibliography: ["bibliography", "errors.ts"],
  operations: ["operations", "bibliography", "errors.ts"],
  fixtures: ["operations", "bibliography", "fixtures", "errors.ts"],
  mcp: ["operations", "bibliography", "mcp", "errors.ts"],
};
for (const [layer, dependencies] of Object.entries(allowed)) {
  const root = join("src", layer);
  for (const file of readdirSync(root, { recursive: true })) {
    if (!file.endsWith(".ts")) continue;
    const path = join(root, file);
    const source = readFileSync(path, "utf8");
    for (const { fileName } of ts.preProcessFile(source).importedFiles) {
      const target = fileName.startsWith(".")
        ? relative("src", join(dirname(path), fileName))
            .split(sep)
            .join("/")
        : fileName;
      if (
        !dependencies.some(
          (dep) => target === dep || target.startsWith(dep + "/"),
        ) &&
        target !== "zod" &&
        !(layer === "mcp" && target === "@modelcontextprotocol/server")
      )
        throw Error(path + " cannot import " + fileName);
    }
    if (["operations", "fixtures", "bibliography", "mcp"].includes(layer)) {
      const check = (node) => {
        if (
          ts.isIdentifier(node) &&
          [
            "fetch",
            "Response",
            "Request",
            "Headers",
            "URLSearchParams",
          ].includes(node.text)
        )
          throw Error(path + " uses HTTP identifier " + node.text);
        ts.forEachChild(node, check);
      };
      check(ts.createSourceFile(path, source, ts.ScriptTarget.Latest));
    }
  }
}
