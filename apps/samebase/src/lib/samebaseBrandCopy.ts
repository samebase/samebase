const socialCardTaglineLines = ["Tools for shipping fast,", "in your own accounts"] as const;
const tagline = `${socialCardTaglineLines[0]} ${socialCardTaglineLines[1]}`;

export const SAMEBASE_BRAND_COPY = {
  productName: "Samebase",
  siteName: "samebase.com",
  tagline,
  homepage: {
    title: "Samebase | Tools for shipping fast, in your own accounts",
    description:
      "Deploy an existing app with Alchemy and a reusable GitHub Actions workflow, or start a new app with React and Convex. Track deployments in your own accounts.",
  },
  socialCard: {
    title: "samebase.com social card",
    accessibleDescription: `Samebase logo and the text ${tagline}.`,
    text: tagline,
    textLines: socialCardTaglineLines,
  },
} as const;
