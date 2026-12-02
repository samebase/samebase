// Node and Bun give a module its directory, which src/cloudflare.ts reads at deploy. workerd gives
// none, and @cloudflare/workers-types declares neither it nor the module's URL, which
// src/worker.ts gives Alchemy as the Worker's `main`.
interface ImportMeta {
  readonly dirname?: string;
  readonly url: string;
}
