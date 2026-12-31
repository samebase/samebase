import { useEffect, useRef, useState } from "react";
import { createClientOnlyFn } from "@tanstack/react-start";
import { useDocumentThemeMode } from "@/hooks/useDocumentThemeMode";
import { useTouchFirstCoarsePointer } from "@/hooks/pointerCapabilities";
import { CODE_SURFACE_LINE_HEIGHT_PX } from "@/lib/codeSurfaceTypography";

const loadDocsEditor = createClientOnlyFn(() => import("./monaco/docsEditor"));
type DocsEditor = Awaited<ReturnType<typeof loadDocsEditor>>;

export function DocsCodeBlock({ source, language }: { source: string; language: string }) {
  const container = useRef<HTMLDivElement>(null);
  const [monaco, setMonaco] = useState<DocsEditor>();
  const touch = useTouchFirstCoarsePointer();
  const resolvedTheme = useDocumentThemeMode();

  // Keep the prerendered code readable until Monaco loads near the viewport.
  useEffect(() => {
    const target = container.current;
    if (!target || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        void loadDocsEditor()
          .then(setMonaco)
          .catch((error: unknown) => console.error("Could not load the docs editor", error));
      },
      { rootMargin: "300px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const target = container.current;
    if (!target || !monaco) return;
    return monaco.mountDocsEditor(
      target,
      source,
      language,
      resolvedTheme === "dark" ? "vs-dark" : "vs",
      touch,
    );
  }, [language, monaco, resolvedTheme, source, touch]);

  return (
    <div className="min-w-0 border bg-white p-4 dark:bg-[#1e1e1e]">
      <div
        ref={container}
        style={{ height: source.split("\n").length * CODE_SURFACE_LINE_HEIGHT_PX + 10 }}
      >
        {!monaco && (
          <pre className="h-full overflow-auto text-sm leading-[22px]">
            <code>{source}</code>
          </pre>
        )}
      </div>
    </div>
  );
}
