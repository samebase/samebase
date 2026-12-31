import { devices, expect, test, type Locator, type Page } from "@playwright/test";
import { VISUAL_FIXTURE_WORKSPACE_SIDEBAR_STATE } from "./visualFixtureTest";
import { seedLocalWorkspaceSidebarState } from "./workspaceSidebarState";
import {
  DOCS_DO_IT_YOURSELF_ROUTE,
  DOCS_INDEX_ROUTE,
  DOCS_CHANGELOG_ROUTE,
  DOCS_SIDEBAR_TEST_ID,
  DOCS_THE_BIG_MIGRATION_ROUTE,
  DOCS_THE_STACK_ROUTE,
  LANDING_PAGE_ROUTE,
  LANDING_PREVIEW_ARTICLE_TEST_ID,
} from "../src/routeSearch/landingPreview";

const { defaultBrowserType: _landingPreviewMobileBrowserType, ...landingPreviewMobileDevice } =
  devices["iPhone 13"];

test.setTimeout(120_000);

const expectedLandingPreviewSidebarFiles = [
  "Overview",
  "The big migration",
  "The stack",
  "Do it yourself",
  "Changelog",
  "Privacy",
  "Terms",
  "/x.com",
  "/YouTube",
] as const;

async function expectSidebarFiles(sidebar: Locator) {
  const sidebarLinks = sidebar.getByRole("link");
  await expect(sidebarLinks).toHaveCount(expectedLandingPreviewSidebarFiles.length);
  for (const fileLabel of expectedLandingPreviewSidebarFiles) {
    await expect(sidebar.getByText(fileLabel, { exact: true })).toBeVisible();
  }
  // Sidebar links retain unrelated query params such as ?dark, so hrefs match
  // the route with an optional search suffix.
  await expect(sidebar.getByRole("link", { name: "Overview" })).toHaveAttribute(
    "href",
    new RegExp(`^${LANDING_PAGE_ROUTE}(\\?|$)`),
  );
  await expect(sidebar.getByRole("link", { name: "The big migration" })).toHaveAttribute(
    "href",
    new RegExp(`^${DOCS_THE_BIG_MIGRATION_ROUTE}(\\?|$)`),
  );
  await expect(sidebar.getByRole("link", { name: "Do it yourself" })).toHaveAttribute(
    "href",
    new RegExp(`^${DOCS_DO_IT_YOURSELF_ROUTE}(\\?|$)`),
  );
  await expect(sidebar.getByRole("link", { name: "Changelog" })).toHaveAttribute(
    "href",
    new RegExp(`^${DOCS_CHANGELOG_ROUTE}(\\?|$)`),
  );
}

async function readMainPaneScrollTop(page: Page) {
  return page
    .locator('[data-scroll-restoration-id="workspace-layout-v2-main"]')
    .evaluate((element) => element.scrollTop);
}

function readLandingDoItYourselfLink(article: Locator) {
  return article.getByRole("link", { exact: true, name: "Do it yourself" });
}

/** A first visit starts with the docs sidebar closed; docs navigation tests open it. */
async function openDocsSidebar(page: Page) {
  await seedLocalWorkspaceSidebarState(page, {
    ...VISUAL_FIXTURE_WORKSPACE_SIDEBAR_STATE,
    leftDesktopOpen: true,
    rightDesktopOpen: true,
  });
}

test("landing overview keeps its wide desktop layout", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });

  await page.goto(LANDING_PAGE_ROUTE, {
    waitUntil: "networkidle",
  });

  await page.evaluate(async () => {
    await document.fonts.ready;
  });

  const article = page.getByTestId(LANDING_PREVIEW_ARTICLE_TEST_ID);
  const deployLink = article.getByRole("link", { name: "Deploy an existing app" }).first();
  await expect(deployLink).toBeInViewport();
  const starterLink = article.getByRole("link", { name: "Start a new app" }).first();
  await expect(starterLink).toBeInViewport();
  await expect(starterLink).toHaveAttribute("href", "https://github.com/samebase/base");

  // The interactive logo canvases render nondeterministically across GPUs.
  await expect(page).toHaveScreenshot("landing-preview-overview-desktop.png", {
    animations: "disabled",
    caret: "hide",
    mask: [
      page.getByTestId("landing-preview-hero-menger"),
      page.getByTestId("public-landing-logo-stage"),
    ],
    maskColor: "#f5f5f5",
    maxDiffPixelRatio: 0.02,
    scale: "css",
    timeout: 30_000,
  });
  await deployLink.click();
  await expect(page).toHaveURL(new RegExp(`${DOCS_THE_STACK_ROUTE}$`));
  await expect(article.getByRole("heading", { name: "Deploy an existing app" })).toBeInViewport();
});

test("landing preview FAQ answers the visitor questions", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(LANDING_PAGE_ROUTE, {
    waitUntil: "domcontentloaded",
  });
  await page.waitForLoadState("networkidle");
  await page.evaluate(async () => {
    await document.fonts.ready;
  });

  const faq = page
    .getByTestId(LANDING_PREVIEW_ARTICLE_TEST_ID)
    .getByRole("region", { name: "Frequently asked questions" });
  const firstQuestion = faq.getByRole("button", { name: "Do I need an account?" });
  const secondQuestion = faq.getByRole("button", {
    name: "Which stacks does the dashboard show?",
  });
  const firstAnswer = faq.getByText("Only for the dashboard.", {
    exact: false,
  });
  const secondAnswer = faq.getByText("Stacks with a run record that names the repo.", {
    exact: false,
  });

  await expect(firstQuestion).toHaveAttribute("aria-expanded", "false");
  await expect(firstAnswer).toBeHidden();
  await firstQuestion.click();
  await expect(firstQuestion).toHaveAttribute("aria-expanded", "true");
  await expect(firstAnswer).toBeVisible();
  await expect(faq).toHaveScreenshot("landing-preview-faq-desktop.png", {
    animations: "disabled",
    caret: "hide",
    maxDiffPixelRatio: 0.02,
    scale: "css",
    timeout: 30_000,
  });

  // Base UI 1.6 removed arrow-key focus movement between accordion triggers, following the APG
  // accordion pattern, so Tab moves to the next question.
  await firstQuestion.focus();
  await firstQuestion.press("Tab");
  await expect(secondQuestion).toBeFocused();
  await secondQuestion.press("Enter");
  await expect(secondQuestion).toHaveAttribute("aria-expanded", "true");
  await expect(secondAnswer).toBeVisible();
  await expect(firstQuestion).toHaveAttribute("aria-expanded", "false");
  await expect(firstAnswer).toBeHidden();
});

test("landing preview FAQ stays responsive while the closing logo is off screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(LANDING_PAGE_ROUTE, {
    waitUntil: "domcontentloaded",
  });

  const article = page.getByTestId(LANDING_PREVIEW_ARTICLE_TEST_ID);
  const faq = article.getByRole("region", { name: "Frequently asked questions" });
  // The FAQ ends at the bottom of the viewport, so the closing logo after it is below the fold.
  await faq.evaluate((element) => element.scrollIntoView({ block: "end" }));
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.waitForTimeout(1_500);

  await expect(article.getByTestId("public-landing-logo-stage")).not.toBeInViewport();

  const devtools = await page.context().newCDPSession(page);
  await devtools.send("Performance.enable");
  await devtools.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const readScriptDuration = async () => {
    const { metrics } = await devtools.send("Performance.getMetrics");
    const scriptDuration = metrics.find((metric) => metric.name === "ScriptDuration");
    if (!scriptDuration) {
      throw new Error("Chromium did not report ScriptDuration.");
    }
    return scriptDuration.value;
  };

  const scriptDurationBefore = await readScriptDuration();
  await faq.getByRole("button", { name: "Do I need an account?" }).click();
  await page.waitForTimeout(450);
  const scriptDurationAfter = await readScriptDuration();

  expect((scriptDurationAfter - scriptDurationBefore) * 1_000).toBeLessThan(150);
});

test("landing preview overview adapts to a narrow pane", async ({ page }) => {
  // A tablet-width viewport leaves the pane beside the right sidebar narrower
  // than the viewport md breakpoint. The overview must render its stacked
  // container layout instead of forcing the two-column hero grid.
  await page.setViewportSize({ width: 800, height: 900 });

  await page.goto(LANDING_PAGE_ROUTE, {
    waitUntil: "domcontentloaded",
  });
  await page.waitForLoadState("networkidle");

  await page.evaluate(async () => {
    await document.fonts.ready;
  });

  const article = page.getByTestId(LANDING_PREVIEW_ARTICLE_TEST_ID);
  const whatItDoes = article.getByRole("region", { name: "What it does" });
  await expect(whatItDoes).toBeVisible();
  await expect(page.getByTestId("landing-preview-hero-menger")).toBeHidden();
  await expect(page.getByTestId("logo-menger-hover-scene")).toHaveCount(0);

  await expect(page).toHaveScreenshot("landing-preview-overview-narrow-pane.png", {
    animations: "disabled",
    caret: "hide",
    mask: [page.getByTestId("public-landing-logo-stage")],
    maskColor: "#f5f5f5",
    maxDiffPixelRatio: 0.02,
    scale: "css",
  });
  await expect(whatItDoes).toHaveScreenshot("landing-preview-what-it-does-narrow-pane.png", {
    animations: "disabled",
    caret: "hide",
    maxDiffPixelRatio: 0.02,
    scale: "css",
    timeout: 30_000,
  });
});

test("landing document navigation resets pages, restores history, and aligns direct anchors", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  // This route-history test does not need the GPU scenes that have separate coverage.
  await page.addInitScript(() => {
    const originalGetContext = Object.getOwnPropertyDescriptor(
      HTMLCanvasElement.prototype,
      "getContext",
    )?.value;
    if (typeof originalGetContext !== "function") {
      return;
    }

    HTMLCanvasElement.prototype.getContext = function (contextId, ...args) {
      if (contextId === "webgl" || contextId === "webgl2" || contextId === "experimental-webgl") {
        return null;
      }
      return Reflect.apply(originalGetContext, this, [contextId, ...args]);
    };
  });
  await openDocsSidebar(page);
  await page.goto(LANDING_PAGE_ROUTE, {
    waitUntil: "domcontentloaded",
  });
  await page.waitForLoadState("networkidle");
  await page.evaluate(async () => {
    await document.fonts.ready;
  });

  const article = page.getByTestId(LANDING_PREVIEW_ARTICLE_TEST_ID);
  const doItYourselfLink = readLandingDoItYourselfLink(article);
  await doItYourselfLink.scrollIntoViewIfNeeded();
  await expect.poll(() => readMainPaneScrollTop(page)).toBeGreaterThan(0);
  const overviewScrollTop = await readMainPaneScrollTop(page);

  const docsSidebar = page.getByTestId(DOCS_SIDEBAR_TEST_ID);
  const stackLink = docsSidebar.getByRole("link", { exact: true, name: "The stack" });
  await docsSidebar.getByText("Docs", { exact: true }).click();
  await expect(stackLink).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`${LANDING_PAGE_ROUTE}$`));
  await doItYourselfLink.click();

  await expect(page).toHaveURL(new RegExp(`${DOCS_DO_IT_YOURSELF_ROUTE}$`));
  // Playwright clicks the center of the row, which is empty space.
  await docsSidebar.getByRole("button", { name: "Expand Docs" }).click();
  await expect(stackLink).toBeVisible();
  const currentDocsLink = page.getByTestId(DOCS_SIDEBAR_TEST_ID).locator('a[aria-current="page"]');
  await expect(currentDocsLink).toHaveText("Do it yourself");
  await expect(currentDocsLink.locator("span")).toHaveCSS("font-weight", "400");
  await expect(currentDocsLink.locator("span")).toHaveCSS("padding", "2px 6px");
  await expect.poll(() => readMainPaneScrollTop(page)).toBe(0);
  await expect(
    article.getByRole("heading", {
      name: "Do it yourself",
      exact: true,
    }),
  ).toBeInViewport();

  await article.locator('[id="after-that"]').scrollIntoViewIfNeeded();
  await expect.poll(() => readMainPaneScrollTop(page)).toBeGreaterThan(0);
  const doItYourselfScrollTop = await readMainPaneScrollTop(page);

  await page
    .getByTestId(DOCS_SIDEBAR_TEST_ID)
    .getByRole("link", { exact: true, name: "The stack" })
    .click();

  await expect(page).toHaveURL(new RegExp(`${DOCS_THE_STACK_ROUTE}$`));
  await expect(currentDocsLink).toHaveText("The stack");
  await expect.poll(() => readMainPaneScrollTop(page)).toBe(0);
  await expect(article.getByRole("heading", { exact: true, name: "The stack" })).toBeInViewport();

  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`${DOCS_DO_IT_YOURSELF_ROUTE}$`));
  await expect(currentDocsLink).toHaveText("Do it yourself");
  await expect.poll(() => readMainPaneScrollTop(page)).toBe(doItYourselfScrollTop);

  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`${LANDING_PAGE_ROUTE}$`));
  await expect.poll(() => readMainPaneScrollTop(page)).toBe(overviewScrollTop);

  await docsSidebar.getByRole("link", { exact: true, name: "Terms" }).click();
  await expect.poll(() => new URL(page.url()).pathname).toBe("/terms");
  await expect.poll(() => readMainPaneScrollTop(page)).toBe(0);
  await expect(
    page.getByRole("heading", { exact: true, name: "Terms of Service" }),
  ).toBeInViewport();

  await page.goBack();
  await expect.poll(() => new URL(page.url()).pathname).toBe(LANDING_PAGE_ROUTE);
  await expect.poll(() => readMainPaneScrollTop(page)).toBe(overviewScrollTop);

  await page.goto(`${DOCS_DO_IT_YOURSELF_ROUTE}#after-that`, {
    waitUntil: "domcontentloaded",
  });
  const finalHeading = article.locator('[id="after-that"]');
  await expect(currentDocsLink).toHaveText("Do it yourself");
  await expect(finalHeading).toBeInViewport();
  await expect
    .poll(() => finalHeading.evaluate((element) => element.getBoundingClientRect().top))
    .toBeLessThan(81);
});

test("the static site example shows the installed Alchemy worker type", async ({ page }) => {
  await page.goto(DOCS_THE_STACK_ROUTE, { waitUntil: "networkidle" });
  const article = page.getByTestId(LANDING_PREVIEW_ARTICLE_TEST_ID);
  await article
    .getByRole("heading", { name: "Example with a static site" })
    .evaluate((heading) => heading.scrollIntoView());
  const example = article.locator(".monaco-editor .view-lines").first();
  await example.getByText("Worker", { exact: true }).first().hover();
  await expect(page.locator(".monaco-hover").first()).toContainText("WorkerProps");
});

test.describe("mobile landing preview", () => {
  test.use(landingPreviewMobileDevice);

  test("the highlighted workflow keeps its indentation on touch screens", async ({ page }) => {
    await page.goto(DOCS_THE_STACK_ROUTE, { waitUntil: "networkidle" });
    const article = page.getByTestId(LANDING_PREVIEW_ARTICLE_TEST_ID);
    await article
      .getByRole("heading", { name: "Call the workflow" })
      .evaluate((heading) => heading.scrollIntoView());
    const workflow = article.locator("pre").filter({ hasText: "stack-comment" });
    await expect(workflow.locator("span").first()).toBeVisible();
    expect(await workflow.innerText()).toContain("    with:\n      stack-comment: false");
    expect(await workflow.evaluate((block) => block.scrollWidth > block.clientWidth)).toBe(true);
  });

  test("renders the mobile overview", async ({ page }) => {
    await page.setViewportSize({ height: 900, width: 390 });
    await page.goto(LANDING_PAGE_ROUTE, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForLoadState("networkidle");

    await page.evaluate(async () => {
      await document.fonts.ready;
    });

    const workspace = page.locator('[data-sidebar-layout-part="viewport"]');
    const article = page.getByTestId(LANDING_PREVIEW_ARTICLE_TEST_ID);
    await expect(workspace).toHaveAttribute("data-mobile-pane", "main");
    await expect(
      article.getByRole("link", { name: "Deploy an existing app" }).first(),
    ).toBeInViewport();
    await expect(article.getByRole("link", { name: "Start a new app" }).first()).toBeInViewport();
    await expect(page).toHaveScreenshot("landing-preview-hero-mobile.png", {
      animations: "disabled",
      caret: "hide",
      maxDiffPixelRatio: 0.02,
      scale: "css",
      timeout: 30_000,
    });
  });

  test("renders the FAQ for a mobile pane", async ({ page }) => {
    await page.setViewportSize({ height: 1200, width: 390 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(LANDING_PAGE_ROUTE, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForLoadState("networkidle");
    await page.evaluate(async () => {
      await document.fonts.ready;
    });

    const faq = page
      .getByTestId(LANDING_PREVIEW_ARTICLE_TEST_ID)
      .getByRole("region", { name: "Frequently asked questions" });
    const thirdQuestion = faq.getByRole("button", { name: "Is it free?" });
    await expect(thirdQuestion).toHaveAttribute("aria-expanded", "false");
    await thirdQuestion.click();
    await expect(thirdQuestion).toHaveAttribute("aria-expanded", "true");
    await expect(
      faq.getByText("up to 12 repos on a personal account", {
        exact: false,
      }),
    ).toBeVisible();
    const lastQuestion = faq.getByRole("button", {
      name: "Can I deploy a single HTML page?",
    });
    await lastQuestion.click();
    await expect(lastQuestion).toHaveAttribute("aria-expanded", "true");
    await expect(thirdQuestion).toHaveAttribute("aria-expanded", "false");
    await expect(faq.getByRole("link", { name: "deployment workflow" })).toBeVisible();
    await expect(faq).toHaveScreenshot("landing-preview-faq-mobile.png", {
      animations: "disabled",
      caret: "hide",
      maxDiffPixelRatio: 0.02,
      scale: "css",
      timeout: 30_000,
    });
  });

  test("opens linked documents at the top of the main pane", async ({ page }) => {
    await page.goto(LANDING_PAGE_ROUTE, {
      waitUntil: "domcontentloaded",
    });

    await expect(page.locator('[data-sidebar-layout-part="carousel"]')).toHaveAttribute(
      "data-viewport-measured",
      "",
    );

    const workspace = page.locator('[data-sidebar-layout-part="viewport"]');
    const article = page.getByTestId(LANDING_PREVIEW_ARTICLE_TEST_ID);
    const doItYourselfLink = readLandingDoItYourselfLink(article);
    await expect(doItYourselfLink).toBeVisible();
    const mainPaneScroller = page.locator(
      '[data-scroll-restoration-id="workspace-layout-v2-main"]',
    );
    await expect
      .poll(() =>
        mainPaneScroller.evaluate((element) => {
          element.scrollTop = element.scrollHeight;
          return element.scrollTop;
        }),
      )
      .toBeGreaterThan(0);

    await doItYourselfLink.click();

    await expect(page).toHaveURL(new RegExp(`${DOCS_DO_IT_YOURSELF_ROUTE}$`));
    await expect(workspace).toHaveAttribute("data-mobile-pane", "main");
    await expect.poll(() => readMainPaneScrollTop(page)).toBe(0);
    await expect(
      article.getByRole("heading", {
        name: "Do it yourself",
        exact: true,
      }),
    ).toBeInViewport();
  });
});

test("docs index renders the docs navigation in the main pane", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(DOCS_INDEX_ROUTE, {
    waitUntil: "networkidle",
  });

  const mainPane = page.locator('[data-sidebar-layout-part="carousel"]');
  const docsNavigation = mainPane.getByTestId(DOCS_SIDEBAR_TEST_ID);

  await expect(
    page.locator('[data-sidebar-layout-part="pane"][data-pane-side="left"]'),
  ).toHaveCount(0);
  await expect(docsNavigation).toBeVisible();
  await expect(docsNavigation.locator('a[aria-current="page"]')).toHaveCount(0);
  await expectSidebarFiles(docsNavigation);
  await expect(mainPane).toHaveScreenshot("docs-index-desktop.png", {
    animations: "disabled",
    caret: "hide",
    maxDiffPixelRatio: 0.02,
    scale: "css",
  });
});

test("landing do-it-yourself opens on the saved left pane", async ({ page }) => {
  await page.setViewportSize({ width: 744, height: 1200 });
  await seedLocalWorkspaceSidebarState(page, {
    ...VISUAL_FIXTURE_WORKSPACE_SIDEBAR_STATE,
    mobilePane: "left",
  });
  await page.goto(`${DOCS_DO_IT_YOURSELF_ROUTE}?dark`, {
    waitUntil: "domcontentloaded",
  });

  await page.evaluate(async () => {
    await document.fonts.ready;
  });

  const sidebar = page.getByTestId(DOCS_SIDEBAR_TEST_ID);
  await expect(sidebar).toBeVisible();
  await expect(sidebar.locator('a[aria-current="page"]')).toHaveText("Do it yourself");
  await expect(sidebar.locator('a[aria-current="page"] span')).toHaveCSS(
    "background-color",
    "rgb(255, 255, 255)",
  );
  await expectSidebarFiles(sidebar);
  // The pane is saved state, not a URL flag: the URL keeps its own params and gains none.
  await expect.poll(() => new URL(page.url()).search).toBe("?dark");
  await expect(page.locator("article .monaco-editor.vs-dark").first()).toBeVisible();
  await expect(page).toHaveScreenshot("landing-markdown-preview-mobile.png", {
    animations: "disabled",
    caret: "hide",
    maxDiffPixelRatio: 0.02,
    scale: "css",
  });

  // The route's query params must not hide the current page from its closed folder.
  await sidebar.getByText("Docs", { exact: true }).click();
  await expect(sidebar.getByRole("region", { name: "Docs, contains current page" })).toBeVisible();
});
