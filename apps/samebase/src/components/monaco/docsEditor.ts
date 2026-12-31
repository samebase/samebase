import { editor, languages, Range } from "monaco-editor/editor";
import "monaco-editor/features/clipboard/register";
import "monaco-editor/features/hover/register";
import "monaco-editor/features/tokenization/register";
import "monaco-editor/languages/definitions/typescript/register";
import "monaco-editor/languages/definitions/yaml/register";
import "monaco-editor/languages/definitions/shell/register";
import hovers from "virtual:docs-type-hovers";
import {
  CODE_SURFACE_FONT_FAMILY,
  CODE_SURFACE_FONT_SIZE_PX,
  CODE_SURFACE_LINE_HEIGHT_PX,
} from "@/lib/codeSurfaceTypography";

languages.registerHoverProvider("typescript", {
  provideHover(model, position) {
    const offset = model.getOffsetAt(position);
    const hint = hovers[model.getValue()]?.find(
      ({ start, end }) => start <= offset && offset < end,
    );
    if (!hint) return null;
    return {
      range: Range.fromPositions(model.getPositionAt(hint.start), model.getPositionAt(hint.end)),
      contents: [
        { value: `\`\`\`typescript\n${hint.signature}\n\`\`\`` },
        { value: hint.documentation },
      ],
    };
  },
});

export function mountDocsEditor(
  container: HTMLElement,
  value: string,
  language: string,
  theme: string,
  touch: boolean,
) {
  // Monaco captures swipes in a full editor. Leave scrolling and selection to the browser on touch screens.
  if (touch) {
    const pre = document.createElement("pre");
    pre.className = "h-full overflow-x-auto text-sm leading-[22px]";
    pre.textContent = value;
    container.append(pre);
    void editor.colorizeElement(pre, { mimeType: language, theme, tabSize: 2 }).then(() => {
      // A pre preserves ordinary spaces. Monaco's nonbreaking spaces would break pasted YAML.
      const text = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT);
      while (text.nextNode()) {
        const node = text.currentNode;
        node.textContent = node.textContent?.replaceAll("\u00a0", " ") ?? "";
      }
    });
    return () => pre.remove();
  }

  const view = editor.create(container, {
    theme,
    value,
    language,
    ariaLabel: `${language} example`,
    readOnly: true,
    domReadOnly: true,
    automaticLayout: true,
    scrollBeyondLastLine: false,
    scrollbar: { alwaysConsumeMouseWheel: false, vertical: "hidden", horizontalScrollbarSize: 10 },
    minimap: { enabled: false },
    overviewRulerLanes: 0,
    overviewRulerBorder: false,
    lineNumbers: "off",
    lineDecorationsWidth: 0,
    folding: false,
    renderLineHighlight: "none",
    fontFamily: CODE_SURFACE_FONT_FAMILY,
    fontSize: CODE_SURFACE_FONT_SIZE_PX,
    lineHeight: CODE_SURFACE_LINE_HEIGHT_PX,
    tabSize: 2,
    fixedOverflowWidgets: true,
  });
  return () => view.dispose();
}
