// Node and Bun give a module its directory, which src/cloudflare.ts reads at deploy. workerd gives
// none, and @cloudflare/workers-types does not declare it.
interface ImportMeta {
  readonly dirname?: string;
}
