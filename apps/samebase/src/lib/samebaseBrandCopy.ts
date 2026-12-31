const socialCardTaglineLines = ["Tools for shipping fast,", "in your own accounts"] as const;
const tagline = `${socialCardTaglineLines[0]} ${socialCardTaglineLines[1]}`;

export const SAMEBASE_BRAND_COPY = {
  productName: "Samebase",
  siteName: "samebase.com",
  tagline,
  homepage: {
    title: "Samebase | Tools for shipping fast, in your own accounts",
    description:
      "A collection of tools for deploying projects with Alchemy and GitHub Actions, seeing which commit is live and adding sign-in to your sites.",
  },
  socialCard: {
    title: "samebase.com social card",
    accessibleDescription: `Samebase logo and the text ${tagline}.`,
    text: tagline,
    textLines: socialCardTaglineLines,
  },
} as const;
