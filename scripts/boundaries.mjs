import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import ts from "typescript";

// Each layer can also import its own files, shared errors and Zod.
// The Worker assembles the application and can import any layer.
const adapterDependencies = [
  "bibliography",
  "operations/library.ts",
  "response.ts",
];
const allowed = {
  bibliography: [],
  operations: ["bibliography"],
  fixtures: ["operations", "bibliography"],
  mcp: ["operations", "bibliography", "@modelcontextprotocol/server"],
  zotero: adapterDependencies,
  metadata: [...adapterDependencies, "fast-xml-parser"],
};

for (const [layer, dependencies] of Object.entries(allowed)) {
  const root = join("src", layer);
  const imports = [layer, "errors.ts", "zod", ...dependencies];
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
        !imports.some((dep) => target === dep || target.startsWith(dep + "/"))
      )
        throw Error(path + " cannot import " + fileName);
    }
  }
}
