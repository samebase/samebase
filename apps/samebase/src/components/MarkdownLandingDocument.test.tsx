// @vitest-environment jsdom

import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { useLocation } from "@tanstack/react-router";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { MarkdownLandingDocument } from "@/components/MarkdownLandingDocument";
import { isMarkdownVideoUrl } from "@/lib/landingMarkdownMedia";
import { TestRouterProvider } from "@/test/TestRouterProvider";

const { act } = React;
describe("MarkdownLandingDocument", () => {
  let rootElement: HTMLDivElement | null = null;
  let root: Root | null = null;

  afterEach(() => {
    if (root !== null) {
      const mountedRoot = root;
      act(() => {
        mountedRoot.unmount();
      });
      root = null;
    }

    rootElement?.remove();
    rootElement = null;
  });

  function renderMarkdown(markdown: string, options?: { strict?: boolean }) {
    rootElement = document.createElement("div");
    document.body.append(rootElement);
    root = createRoot(rootElement);
    const documentElement = <MarkdownLandingDocument markdown={markdown} />;

    act(() => {
      root?.render(
        options?.strict ? <React.StrictMode>{documentElement}</React.StrictMode> : documentElement,
      );
    });

    return rootElement;
  }

  function LocationProbe() {
    const location = useLocation();

    return (
      <output data-testid="router-location">
        {location.pathname}
        {location.searchStr}
      </output>
    );
  }

  async function renderRouterMarkdown(markdown: string) {
    rootElement = document.createElement("div");
    document.body.append(rootElement);
    root = createRoot(rootElement);

    await act(async () => {
      root?.render(
        <TestRouterProvider initialEntries={["/"]}>
          <MarkdownLandingDocument markdown={markdown} />
          <LocationProbe />
        </TestRouterProvider>,
      );
    });

    return rootElement;
  }

  it("keeps fenced code readable before Monaco loads", () => {
    const source = "const html = '<p>Hello</p>';\n  console.log(html);";
    const element = renderMarkdown(["```ts", source, "```", "", "See `html`."].join("\n"));
    expect(element.querySelector("pre code")?.textContent).toBe(source);
    expect(element.querySelector("p code")?.textContent).toBe("html");
  });

  it("renders gif markdown as an image", () => {
    const element = renderMarkdown("![Looping demo](/demo.gif)");

    const image = element.querySelector("img");
    expect(image?.getAttribute("src")).toBe("/demo.gif");
    expect(image?.getAttribute("alt")).toBe("Looping demo");
  });

  it("keeps authored image dimensions for README logos", () => {
    const element = renderMarkdown(
      '<img src="/landing-preview/logos/github.svg" alt="GitHub" height="32">',
    );

    const image = element.querySelector("img");
    expect(image?.getAttribute("height")).toBe("32");
    expect(image?.style.height).toBe("32px");
    expect(image?.style.width).toBe("auto");
  });

  it("renders video image markdown as a playable video", () => {
    const element = renderMarkdown("![Demo video](/demo.mp4)");

    const video = element.querySelector("video");
    expect(video?.controls).toBe(true);
    expect(video?.playsInline).toBe(true);
    expect(video?.getAttribute("preload")).toBe("metadata");
    expect(video?.getAttribute("src")).toBe("/demo.mp4");
  });

  it("keeps sanitized raw video tags for README-compatible embeds", () => {
    const element = renderMarkdown(
      '<video controls src="https://example.com/demo.webm" onclick="alert(1)"></video>',
    );

    const video = element.querySelector("video");
    expect(video?.getAttribute("src")).toBe("https://example.com/demo.webm");
    expect(video?.getAttribute("onclick")).toBeNull();
  });

  it("renders README disclosure blocks with local videos", () => {
    const element = renderMarkdown(`
<details onclick="alert(1)">
<summary>Step 1 video</summary>

<video controls preload="metadata" src="/landing-preview/step-1.mp4"></video>

</details>
`);

    const details = element.querySelector("details");
    const summary = element.querySelector("summary");
    const video = element.querySelector("video");

    expect(details).not.toBeNull();
    expect(details?.getAttribute("onclick")).toBeNull();
    expect(summary?.textContent).toBe("Step 1 video");
    expect(video?.getAttribute("src")).toBe("/landing-preview/step-1.mp4");
    expect(video?.getAttribute("preload")).toBe("metadata");
  });

  it("renders README task checkboxes as local interactive controls", () => {
    const element = renderMarkdown("- [ ] Create account");

    const checkbox = element.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(checkbox?.hasAttribute("disabled")).toBe(false);
    expect(checkbox?.checked).toBe(false);

    act(() => {
      checkbox?.click();
    });

    expect(checkbox?.checked).toBe(true);
  });

  it("adds generated hash anchors to headings", () => {
    const element = renderMarkdown("## Create accounts");

    const heading = element.querySelector("h2");
    expect(heading?.id).toBe("create-accounts");
    expect(heading?.textContent).toBe("Create accounts");
  });

  it("keeps duplicate generated heading anchors unique", () => {
    const element = renderMarkdown("## Repeat\n\n## Repeat");

    const headings = element.querySelectorAll("h2");
    expect(headings[0]?.id).toBe("repeat");
    expect(headings[1]?.id).toBe("repeat-2");
  });

  it("keeps generated heading anchors stable under StrictMode", () => {
    const element = renderMarkdown("## Repeat\n\n## Repeat", {
      strict: true,
    });

    const headings = element.querySelectorAll("h2");
    expect(headings[0]?.id).toBe("repeat");
    expect(headings[1]?.id).toBe("repeat-2");
  });

  it("routes local markdown links through TanStack Router", async () => {
    const element = await renderRouterMarkdown(`[Open manual](/docs/do-it-yourself)`);

    const link = element.querySelector<HTMLAnchorElement>("a");
    expect(link?.getAttribute("href")).toBe("/docs/do-it-yourself");

    await act(async () => {
      link?.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          button: 0,
          cancelable: true,
        }),
      );
    });

    expect(element.querySelector('[data-testid="router-location"]')?.textContent).toBe(
      "/docs/do-it-yourself",
    );
  });

  it("renders one hash marker for local Markdown links", async () => {
    const element = await renderRouterMarkdown(
      `[Open the first step](/docs/do-it-yourself#1-copy-the-starter)`,
    );

    expect(element.querySelector("a")?.getAttribute("href")).toBe(
      "/docs/do-it-yourself#1-copy-the-starter",
    );
  });

  it("detects common video file URLs", () => {
    expect(isMarkdownVideoUrl("https://example.com/demo.MP4?download=1")).toBe(true);
    expect(isMarkdownVideoUrl("/assets/demo.gif")).toBe(false);
  });
});
