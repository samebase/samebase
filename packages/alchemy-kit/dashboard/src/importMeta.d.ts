// @cloudflare/workers-types declares neither. Every runtime gives a module its URL, which
// src/worker.ts reads at deploy. Node and Bun give a module its directory, which src/cloudflare.ts
// reads at deploy. workerd gives no directory.
interface ImportMeta {
  readonly url: string;
  readonly dirname?: string;
}
