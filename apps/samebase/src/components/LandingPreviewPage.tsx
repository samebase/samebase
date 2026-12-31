import { DocsSidebar } from "@/components/DocsSidebar";
import { MarkdownLandingDocument } from "@/components/MarkdownLandingDocument";
import { LandingHeroMenger } from "@/components/logo/LandingHeroMenger";
import { PublicLandingLogo } from "@/components/logo/PublicLandingLogo";
import { LANDING_INLINE_80_PERCENT_MARK_SVG_URL } from "@/components/compactIdentitySvgAsset";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { LANDING_CLOSING_BAND_VIEW_STATE_KEY } from "@/lib/rotatedLogoViewState";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  DOCS_DO_IT_YOURSELF_ROUTE,
  DOCS_THE_STACK_ROUTE,
  LANDING_PREVIEW_ARTICLE_TEST_ID,
  LANDING_PREVIEW_TEST_ID,
} from "@/routeSearch/landingPreview";
import { type LogoRouteSearch } from "@/routeSearch/logo";
import docsDoItYourselfMarkdown from "@/content/docs-do-it-yourself.md?raw";
import docsChangelogMarkdown from "@/content/docs-changelog.md?raw";
import docsTheBigMigrationMarkdown from "@/content/docs-the-big-migration.md?raw";
import docsTheStackMarkdown from "@/content/docs-the-stack.md?raw";
import { RepositoryOverviewExample } from "@/repository/dashboard/RepositoryOverviewExample";
import { MENGER_SPONGE_VOXEL_STATE } from "@samebase/logo-model/voxel";
import { Link } from "@tanstack/react-router";
import { Star } from "lucide-react";
import { type ReactNode } from "react";

type LandingPreviewDocumentKey =
  | "overview"
  | "doItYourself"
  | "theBigMigration"
  | "theStack"
  | "changelog";

const LANDING_CLOSING_LOGO_ROUTE_SEARCH = {
  "auto-rotate": true,
  "auto-shuffle": true,
  depth: 2,
  shuffleMoves: 1,
  vox: MENGER_SPONGE_VOXEL_STATE,
} as const satisfies LogoRouteSearch;

const LANDING_STARTER_URL = "https://github.com/samebase/base";
const LANDING_LOGIN_URL = "https://login.samebase.com";
const LANDING_ALCHEMY_KIT_URL =
  "https://github.com/samebase/samebase/tree/main/packages/alchemy-kit";

const LANDING_PARTS = [
  {
    name: "alchemy-deploy.yml",
    meta: "Reusable GitHub Actions workflow",
    description: "Deploy production, preview pull requests and remove previews when they close.",
    href: "https://github.com/samebase/samebase/blob/main/.github/workflows/alchemy-deploy.yml",
  },
  {
    name: "@samebase/alchemy-kit",
    meta: "npm · Apache-2.0",
    description:
      "Preview diagrams on pull requests, run records for the dashboard and encrypted state on a GitHub branch.",
    href: LANDING_ALCHEMY_KIT_URL,
  },
  {
    name: "samebase/base",
    meta: "Template · MIT",
    description:
      "The starter: a Convex app deployed by Alchemy, with Google sign-in and PR previews.",
    href: LANDING_STARTER_URL,
  },
  {
    name: "@samebase/alchemy-convex",
    meta: "npm · Apache-2.0",
    description: "Convex resources for Alchemy, and an Alchemy state store in your Convex team.",
    href: "https://github.com/samebase/samebase/tree/main/packages/alchemy-convex",
  },
  {
    name: "@samebase/identity-broker",
    meta: "npm · Apache-2.0",
    description:
      "An OpenID Connect provider for Convex or Cloudflare Workers, with OAuth Client ID Metadata Documents.",
    href: "https://github.com/samebase/samebase/tree/main/packages/identity-broker",
  },
  {
    name: "samebase/public-identity-broker",
    meta: "Service · MIT",
    description:
      "The public Samebase Login service at login.samebase.com: add sign-in to any site without API keys.",
    href: "https://github.com/samebase/public-identity-broker",
  },
  {
    name: "@samebase/convex-hosting",
    meta: "Convex component · Apache-2.0",
    description: "Serves static files and TanStack Start SSR from your Convex deployment.",
    href: "https://github.com/samebase/convex-hosting",
  },
  {
    name: "@samebase/sidebars",
    meta: "npm · MIT",
    description:
      "The unstyled React sidebar layout of samebase.com: resizable panes and mobile scroll snapping.",
    href: "https://github.com/samebase/samebase/tree/main/packages/sidebars",
  },
  {
    name: "samebase/plugin",
    meta: "Agent plugin · Apache-2.0",
    description: "List, create, and connect apps from Codex, ChatGPT, or Claude Code.",
    href: "https://github.com/samebase/plugin",
  },
] as const;

const LANDING_FAQS = [
  {
    answer:
      "Only for the dashboard. You can use the workflow, the starter and Samebase Login without a Samebase account.",
    question: "Do I need an account?",
  },
  {
    answer: (
      <>
        Stacks with a run record that names the repo. The starter adds it. For your own stack, wrap
        the state layer in <LandingCode>withRunRecord</LandingCode> from{" "}
        <LandingExternalLink href={`${LANDING_ALCHEMY_KIT_URL}#run-record`}>
          @samebase/alchemy-kit
        </LandingExternalLink>
        . In the Convex store, the stack must also be named <LandingCode>owner/name</LandingCode>.
      </>
    ),
    question: "Which stacks does the dashboard show?",
  },
  {
    answer:
      "Yes: up to 12 repos on a personal account, and 6 repos with 2 members per GitHub org. GitHub, Convex, and Cloudflare bill you directly.",
    question: "Is it free?",
  },
  {
    answer: (
      <>
        The packages and templates are (Apache-2.0 or MIT). The dashboard is source-available under
        the <LandingExternalLink href="https://fsl.software">FSL</LandingExternalLink>, and each
        version becomes Apache-2.0 two years after its release.
      </>
    ),
    question: "Is it open source?",
  },
  {
    answer: (
      <>
        Yes. Keep your HTML and serve it as a static asset. The{" "}
        <LandingInlineLink to={DOCS_THE_STACK_ROUTE}>deployment workflow</LandingInlineLink> works
        without a frontend framework or a database.
      </>
    ),
    question: "Can I deploy a single HTML page?",
  },
] as const;

const LANDING_PARAGRAPH_CLASS_NAME = "max-w-[58ch] text-base leading-relaxed text-primary";
/** The actions are links: `no-underline` overrides the base underline of every link. */
const LANDING_ACTION_CLASS_NAME = "h-auto px-6 py-2.5 no-underline";

/** External links open in a new tab; internal navigation stays on Link. */
function LandingExternalLink({ children, href }: { children: ReactNode; href: string }) {
  return (
    <a
      className="underline decoration-current underline-offset-4 hover:text-foreground"
      href={href}
      rel="noreferrer"
      target="_blank"
    >
      {children}
    </a>
  );
}

function LandingInlineLink({ children, to }: { children: ReactNode; to: string }) {
  return (
    <Link
      className="text-primary underline decoration-current underline-offset-4 hover:text-foreground"
      to={to}
    >
      {children}
    </Link>
  );
}

/** The inline code style of the docs pages (`MarkdownLandingDocument`). */
function LandingCode({ children }: { children: ReactNode }) {
  return (
    <code className="border bg-accent px-1 py-0.5 font-mono text-[0.8125rem] leading-5 text-accent-foreground">
      {children}
    </code>
  );
}

function LandingActions() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Link className={cn(buttonVariants(), LANDING_ACTION_CLASS_NAME)} to={DOCS_THE_STACK_ROUTE}>
        Deploy an existing app
      </Link>
      <a
        className={cn(buttonVariants({ variant: "outline" }), LANDING_ACTION_CLASS_NAME)}
        href={LANDING_STARTER_URL}
        rel="noreferrer"
        target="_blank"
      >
        Start a new app
      </a>
    </div>
  );
}

/** Every section below the hero uses the same spacing rhythm. */
function LandingSection({ ariaLabel, children }: { ariaLabel?: string; children: ReactNode }) {
  return (
    <section aria-label={ariaLabel} className="mt-10 pt-8 @3xl:mt-16 @3xl:pt-12">
      {children}
    </section>
  );
}

function LandingSectionIntro({ heading }: { heading: ReactNode }) {
  return (
    <h2 className="max-w-[26ch] text-[clamp(24px,3cqw,32px)] font-semibold leading-[1.25] tracking-[-0.02em]">
      {heading}
    </h2>
  );
}

function LandingHalf({ children, heading }: { children: ReactNode; heading: string }) {
  return (
    <div>
      <h2 className="max-w-[30ch] text-[21px] font-semibold leading-[1.3] tracking-[-0.015em] @3xl:text-[23px]">
        {heading}
      </h2>
      <div className="mt-3 space-y-3">{children}</div>
    </div>
  );
}

function LandingProviderMark({ kind, label }: { kind: "github" | "google"; label: string }) {
  return (
    <span className="inline-flex items-baseline whitespace-nowrap font-medium text-foreground">
      {kind === "google" ? (
        <svg
          aria-hidden="true"
          className="mr-1 inline-block size-[0.9em] translate-y-[0.12em]"
          viewBox="0 0 48 48"
        >
          <path
            d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
            fill="#EA4335"
          />
          <path
            d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
            fill="#4285F4"
          />
          <path
            d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
            fill="#FBBC05"
          />
          <path
            d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
            fill="#34A853"
          />
        </svg>
      ) : (
        <svg
          aria-hidden="true"
          className="mr-1 inline-block size-[0.9em] translate-y-[0.12em]"
          viewBox="0 0 16 16"
        >
          <path
            d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z"
            fill="currentColor"
          />
        </svg>
      )}
      {label}
    </span>
  );
}

/** The two live services hosted under samebase.com: the Alchemy dashboard and Samebase Login. */
function LandingServices() {
  return (
    <ul aria-label="Services" className="mt-10 grid gap-4 @3xl:mt-6 @3xl:grid-cols-2">
      <li>
        <a
          className="flex h-full flex-col border border-border p-5 no-underline hover:bg-muted"
          href="#dashboard-example"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <p className="text-base font-semibold tracking-[-0.015em]">Alchemy Dashboard</p>
            <p className="font-mono text-xs text-muted-foreground">samebase.com</p>
          </div>
          <p className="mt-2.5 flex-1 text-[15px] leading-relaxed text-primary">
            See which commit is live and open a pull request preview. The dashboard reads the run
            records that Alchemy Kit saves in your Alchemy state.
          </p>
          <p className="mt-4 text-sm font-semibold text-foreground">See how it looks &darr;</p>
        </a>
      </li>
      <li>
        <a
          className="flex h-full flex-col border border-border p-5 no-underline hover:bg-muted"
          href={LANDING_LOGIN_URL}
          rel="noreferrer"
          target="_blank"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <p className="text-base font-semibold tracking-[-0.015em]">Samebase Login</p>
            <p className="font-mono text-xs text-muted-foreground">login.samebase.com</p>
          </div>
          <p className="mt-2.5 flex-1 text-[15px] leading-relaxed text-primary">
            Let people sign in with <LandingProviderMark kind="google" label="Google" /> or{" "}
            <LandingProviderMark kind="github" label="GitHub" /> without registering a new OAuth app
            for each project.
          </p>
          <p className="mt-4 text-sm font-semibold text-foreground">
            Open login.samebase.com &rarr;
          </p>
        </a>
      </li>
    </ul>
  );
}

/**
The dashboard's own repository page with example data. A visitor can open its pull requests, checks,
and menus. `RepositoryOverviewExample` turns off what the example cannot do.
*/
function LandingDashboardExample() {
  return (
    <figure
      aria-label="The Samebase repository page of acme/pantry: the production stack at pantry.acme.dev with its Convex deployment, two Cloudflare Workers, two R2 buckets and a D1 database, the deployed commit with passing checks, and three open pull requests with their preview stages."
      className="mt-10 @3xl:mt-12"
      id="dashboard-example"
    >
      <figcaption className="mb-1 text-lg font-semibold">This is how it looks.</figcaption>
      <div className="border-x border-t border-border">
        <RepositoryOverviewExample />
        {/* The bottom edge comes after the example in the HTML. On a slow network the browser
        paints the example while it arrives, and a bottom border of the box would move down with
        it. */}
        <div aria-hidden="true" className="border-b border-border" />
      </div>
    </figure>
  );
}

function LandingPreviewOverview() {
  return (
    <article
      className="min-h-full shrink-0 bg-background pb-48 text-foreground"
      data-testid={LANDING_PREVIEW_ARTICLE_TEST_ID}
    >
      <div className="mx-auto w-full max-w-[1200px] px-6 pt-10 @2xl:px-10 @3xl:pt-0">
        <section>
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 @3xl:pt-4">
            <p className="flex items-center gap-1.5">
              <img
                alt=""
                className="h-9 w-9 dark:invert"
                height="36"
                src={LANDING_INLINE_80_PERCENT_MARK_SVG_URL}
                width="36"
              />
              <span className="text-2xl font-semibold tracking-[-0.01em]">Samebase</span>
            </p>
            <a
              className="flex items-center gap-1.5 text-sm font-medium text-primary hover:text-foreground"
              href="https://github.com/samebase/samebase"
              rel="noreferrer"
              target="_blank"
            >
              <Star aria-hidden className="size-4 fill-amber-400 text-amber-400" />
              Star on GitHub
            </a>
          </div>
          <div className="@3xl:grid @3xl:grid-cols-2 @3xl:gap-4">
            <div className="pb-4">
              <h1 className="mt-10 max-w-[20ch] text-[clamp(34px,4.6cqw,56px)] font-bold leading-[1.06] tracking-[-0.035em]">
                Tools for shipping fast, in your own accounts.
              </h1>
              <p className="mt-7 max-w-[46ch] text-lg leading-relaxed text-primary">
                I build a lot of small projects. I got tired of setting up deployments from scratch
                and losing track of what was running where. Samebase is the collection of tools I
                use to solve that.
              </p>
              <div className="mt-8">
                <LandingActions />
              </div>
            </div>
            <LandingHeroMenger placement="preview" />
          </div>
          <LandingServices />
          <LandingDashboardExample />
        </section>

        <LandingSection ariaLabel="Why I build it">
          <LandingSectionIntro heading="Why I build it" />
          <div className="mt-6 space-y-4">
            <p className={LANDING_PARAGRAPH_CLASS_NAME}>
              I'm Nicu. Sometimes all I want to put online is a single HTML page. I still want a URL
              I can share and a preview when I open a pull request.
            </p>
            <p className={LANDING_PARAGRAPH_CLASS_NAME}>
              I use <LandingExternalLink href="https://alchemy.run">Alchemy</LandingExternalLink> to
              deploy the page. The same{" "}
              <LandingInlineLink to={DOCS_THE_STACK_ROUTE}>
                GitHub Actions workflow
              </LandingInlineLink>{" "}
              calls Alchemy for my bigger apps too.
            </p>
            <p className={LANDING_PARAGRAPH_CLASS_NAME}>
              I also use{" "}
              <LandingExternalLink href={LANDING_ALCHEMY_KIT_URL}>Alchemy Kit</LandingExternalLink>{" "}
              on every project so I can look up the deployed commit in the dashboard. If you only
              want to deploy with Alchemy, you can{" "}
              <LandingInlineLink to={DOCS_THE_STACK_ROUTE}>skip Kit</LandingInlineLink>.
            </p>
            <p className={LANDING_PARAGRAPH_CLASS_NAME}>Samebase and Alchemy 2 are both in beta.</p>
          </div>
        </LandingSection>

        <LandingSection ariaLabel="What it does">
          <div className="grid gap-x-14 gap-y-10 @3xl:grid-cols-2">
            <LandingHalf heading="Deploy an existing app">
              <p className={LANDING_PARAGRAPH_CLASS_NAME}>
                Describe your infrastructure in <LandingCode>alchemy.run.ts</LandingCode> and call
                the{" "}
                <LandingInlineLink to={DOCS_THE_STACK_ROUTE}>reusable workflow</LandingInlineLink>{" "}
                from your repository. Keep your build command, frontend and backend.
              </p>
              <p className={LANDING_PARAGRAPH_CLASS_NAME}>
                A push to your default branch deploys production. Pull requests from your repo get
                previews that disappear when you close them.
              </p>
            </LandingHalf>
            <LandingHalf heading="Start a new app">
              <p className={LANDING_PARAGRAPH_CLASS_NAME}>
                <LandingExternalLink href={LANDING_STARTER_URL}>samebase/base</LandingExternalLink>{" "}
                uses the same workflow. The starter includes React, Convex hosting and data, and
                Google sign-in.
              </p>
              <p className={LANDING_PARAGRAPH_CLASS_NAME}>
                Choose New App in the dashboard to create the repository, or follow{" "}
                <LandingInlineLink to={DOCS_DO_IT_YOURSELF_ROUTE}>Do it yourself</LandingInlineLink>{" "}
                to set it up without a Samebase account.
              </p>
            </LandingHalf>
          </div>
        </LandingSection>

        <LandingSection ariaLabel="The parts">
          <LandingSectionIntro heading="The parts" />
          <ul className="mt-8 grid gap-4 @3xl:grid-cols-2">
            {LANDING_PARTS.map((part) => (
              <li key={part.name}>
                <a
                  className="block h-full border border-border p-5 no-underline hover:bg-muted"
                  href={part.href}
                  rel="noreferrer"
                  target="_blank"
                >
                  <p className="font-mono text-[15px] font-semibold">{part.name}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{part.meta}</p>
                  <p className="mt-3 text-[15px] leading-relaxed text-primary">
                    {part.description}
                  </p>
                </a>
              </li>
            ))}
          </ul>
        </LandingSection>

        <LandingSection ariaLabel="Frequently asked questions">
          <LandingSectionIntro heading="FAQ" />
          <Accordion keepMounted className="mt-8 max-w-[960px]">
            {LANDING_FAQS.map((faq) => (
              <AccordionItem
                className="border-t border-border not-last:border-b-0"
                key={faq.question}
                value={faq.question}
              >
                <AccordionTrigger className="gap-6 rounded-none py-5 text-lg font-semibold leading-snug tracking-[-0.01em] hover:no-underline @3xl:py-6 [&_[data-slot=accordion-trigger-icon]]:mt-1 [&_[data-slot=accordion-trigger-icon]]:text-foreground">
                  <span className="max-w-[44ch]">{faq.question}</span>
                </AccordionTrigger>
                <AccordionContent className="max-w-[56ch] pb-6 pr-10 text-[15px] leading-relaxed text-primary @3xl:pb-7">
                  <p>{faq.answer}</p>
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </LandingSection>

        <LandingSection>
          <div className="@4xl:grid @4xl:grid-cols-[minmax(0,1fr)_420px] @4xl:items-center @4xl:gap-x-14">
            <LandingActions />
            <div className="mt-12 @4xl:mt-0">
              <PublicLandingLogo
                routeSearch={LANDING_CLOSING_LOGO_ROUTE_SEARCH}
                routeSearchSource="static"
                stage="wide"
                viewStateKey={LANDING_CLOSING_BAND_VIEW_STATE_KEY}
              />
            </div>
          </div>
        </LandingSection>
      </div>
    </article>
  );
}

/**
 * MarkdownLandingDocument merges this className after its own defaults, which include py-10 and
 * @3xl:py-14. The base pb wins over py-10's bottom padding, but @3xl:py-14 sorts after every base
 * utility, so the @3xl pb duplicate is required to keep the scroll-end space that lets the last
 * heading anchor align to the top of the scrollport. The svh value itself stays viewport-based.
 */
const DOCS_DOCUMENT_CLASS_NAME =
  "min-h-full shrink-0 pb-[calc(100svh-4rem)] @3xl:pb-[calc(100svh-4rem)]";

function DocsTheBigMigrationDocument() {
  return (
    <MarkdownLandingDocument
      className={DOCS_DOCUMENT_CLASS_NAME}
      dataTestId={LANDING_PREVIEW_ARTICLE_TEST_ID}
      markdown={docsTheBigMigrationMarkdown}
    />
  );
}

function DocsTheStackDocument() {
  return (
    <MarkdownLandingDocument
      className={DOCS_DOCUMENT_CLASS_NAME}
      dataTestId={LANDING_PREVIEW_ARTICLE_TEST_ID}
      markdown={docsTheStackMarkdown}
    />
  );
}

function DocsDoItYourselfDocument() {
  return (
    <MarkdownLandingDocument
      className={DOCS_DOCUMENT_CLASS_NAME}
      dataTestId={LANDING_PREVIEW_ARTICLE_TEST_ID}
      markdown={docsDoItYourselfMarkdown}
    />
  );
}

function DocsChangelogDocument() {
  return (
    <MarkdownLandingDocument
      className={DOCS_DOCUMENT_CLASS_NAME}
      dataTestId={LANDING_PREVIEW_ARTICLE_TEST_ID}
      markdown={docsChangelogMarkdown}
    />
  );
}

function LandingPreviewDocument({ documentKey }: { documentKey: LandingPreviewDocumentKey }) {
  if (documentKey === "overview") {
    return <LandingPreviewOverview />;
  }

  if (documentKey === "theBigMigration") {
    return <DocsTheBigMigrationDocument />;
  }

  if (documentKey === "theStack") {
    return <DocsTheStackDocument />;
  }

  if (documentKey === "changelog") {
    return <DocsChangelogDocument />;
  }

  return <DocsDoItYourselfDocument />;
}

/** The docs list of these pages is their route's static left pane (`DOCS_ROUTE_CHROME`). */
function LandingPreviewChromePage({ documentKey }: { documentKey: LandingPreviewDocumentKey }) {
  return (
    <div data-testid={LANDING_PREVIEW_TEST_ID} className="flex min-h-0 flex-1 flex-col">
      <LandingPreviewDocument documentKey={documentKey} />
    </div>
  );
}

export function LandingPage() {
  return <LandingPreviewChromePage documentKey="overview" />;
}

export function DocsIndexPage() {
  return (
    <div className="mx-auto min-h-full w-full max-w-[1100px]">
      <DocsSidebar />
    </div>
  );
}

export function DocsDoItYourselfPage() {
  return <LandingPreviewChromePage documentKey="doItYourself" />;
}

export function DocsTheBigMigrationPage() {
  return <LandingPreviewChromePage documentKey="theBigMigration" />;
}

export function DocsTheStackPage() {
  return <LandingPreviewChromePage documentKey="theStack" />;
}

export function DocsChangelogPage() {
  return <LandingPreviewChromePage documentKey="changelog" />;
}
