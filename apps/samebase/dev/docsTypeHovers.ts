import { readFileSync } from "node:fs";
import path from "node:path";
import { fromMarkdown } from "mdast-util-from-markdown";
import ts from "typescript";
import { visit } from "unist-util-visit";
import type { Plugin } from "vite";

type Hover = { start: number; end: number; signature: string; documentation: string };

/** Read-only examples use the installed packages. Only their quick info goes to the browser. */
function typeHovers(root: string, documents: string[]) {
  const files = new Map<string, string>();
  for (const document of documents) {
    visit(fromMarkdown(readFileSync(document, "utf8")), "code", ({ lang, value }) => {
      if (lang === "ts" || lang === "tsx" || lang === "typescript") {
        const file = path.join(root, `example-${files.size}.${lang === "tsx" ? "tsx" : "ts"}`);
        // TypeScript requests snapshots with forward slashes even on Windows.
        files.set(file.replaceAll("\\", "/"), value);
      }
    });
  }

  const service = ts.createLanguageService({
    ...ts.sys,
    getCurrentDirectory: () => root,
    getDefaultLibFileName: ts.getDefaultLibFilePath,
    getCompilationSettings: () => ({
      strict: true,
      types: [],
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      moduleDetection: ts.ModuleDetectionKind.Force,
      jsx: ts.JsxEmit.ReactJSX,
    }),
    getScriptFileNames: () => Array.from(files.keys()),
    getScriptVersion: () => "0",
    getProjectVersion: () => "0",
    getScriptSnapshot(file) {
      const text = files.get(file) ?? ts.sys.readFile(file);
      return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
    },
    useCaseSensitiveFileNames: () => ts.sys.useCaseSensitiveFileNames,
  });

  try {
    const result: Record<string, Hover[]> = {};
    for (const [file, source] of files) {
      const tree = service.getProgram()?.getSourceFile(file);
      if (!tree) throw new Error(`Could not load ${file}`);
      const hovers: Hover[] = [];
      function collect(node: ts.Node) {
        if (ts.isIdentifier(node)) {
          const start = node.getStart(tree);
          const info = service.getQuickInfoAtPosition(file, start);
          if (info)
            hovers.push({
              start,
              end: node.end,
              signature: ts.displayPartsToString(info.displayParts),
              documentation: ts.displayPartsToString(info.documentation),
            });
        }
        ts.forEachChild(node, collect);
      }
      collect(tree);
      result[source] = hovers;
    }
    return result;
  } finally {
    service.dispose();
  }
}

export function docsTypeHovers(root: string, documents: string[]): Plugin {
  const id = "virtual:docs-type-hovers";
  return {
    name: "docs-type-hovers",
    resolveId(source) {
      return source === id ? "\0" + id : null;
    },
    load(source) {
      if (source !== "\0" + id) return null;
      for (const document of documents) this.addWatchFile(document);
      return `export default ${JSON.stringify(typeHovers(root, documents))}`;
    },
  };
}
