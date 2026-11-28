const socialCardTaglineLines = ["Tools for shipping fast,", "in your own accounts"] as const;
const tagline = `${socialCardTaglineLines[0]} ${socialCardTaglineLines[1]}`;

export const SAMEBASE_BRAND_COPY = {
  productName: "Samebase",
  siteName: "samebase.com",
  tagline,
  homepage: {
    title: "Samebase | Tools for shipping fast, in your own accounts",
    description:
      "An Alchemy dashboard for your deployments, a zero-API-key sign-in service at login.samebase.com, and the open-source packages behind them.",
  },
  socialCard: {
    title: "samebase.com social card",
    accessibleDescription: `Samebase logo and the text ${tagline}.`,
    text: tagline,
    textLines: socialCardTaglineLines,
  },
} as const;
