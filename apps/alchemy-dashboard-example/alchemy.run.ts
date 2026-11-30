// A stack with one Worker: the dashboard of @samebase/alchemy-dashboard for the account's Alchemy
// state store, which also holds this stack's state. A run needs a Cloudflare login (`alchemy
// login`) or CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID, and DASHBOARD_ACCESS_EMAIL:
//
// - DASHBOARD_ACCESS_EMAIL: emails, separated by commas, that Cloudflare Access lets in.
// - DASHBOARD_ALLOW_PUBLIC: `true` deploys without Cloudflare Access, when no email is set.
// - DASHBOARD_NAME: the Worker's script name, `alchemy-dashboard` by default.
// - DASHBOARD_DOMAIN: a custom domain in a zone of the account, else the workers.dev URL.
// - ALCHEMY_STATE_STORE_WORKER: the state store's Worker name, `alchemy-state-store` by default.
// - ALCHEMY_SECRETS_STORE_NAME or ALCHEMY_SECRETS_STORE_ID: the Secrets Store of the store's token,
//   `default_secrets_store` by default.
import * as Cloudflare from "@alchemy.run/cloudflare";
import { allowEmails, dashboardWorker, type DashboardAccess } from "@samebase/alchemy-dashboard";
import * as Alchemy from "alchemy";
import * as Effect from "effect/Effect";

const variable = (name: string) => process.env[name]?.trim() || undefined;

const stateStoreWorker = variable("ALCHEMY_STATE_STORE_WORKER");
const secretsStoreName = variable("ALCHEMY_SECRETS_STORE_NAME");
const secretsStoreId = variable("ALCHEMY_SECRETS_STORE_ID");
const emails = (variable("DASHBOARD_ACCESS_EMAIL") ?? "")
  .split(",")
  .map((email) => email.trim())
  .filter((email) => email !== "");

const access = (): DashboardAccess => {
  if (emails.length > 0) {
    return { access: allowEmails(emails) };
  }
  if (variable("DASHBOARD_ALLOW_PUBLIC") === "true") {
    return { public: true };
  }
  throw new Error(
    "Set DASHBOARD_ACCESS_EMAIL=you@example.com, so that Cloudflare Access lets in only you. Set DASHBOARD_ALLOW_PUBLIC=true only for a dashboard that anyone with its URL can open.",
  );
};

export default Alchemy.Stack(
  "alchemy-dashboard",
  {
    providers: Cloudflare.providers(),
    state: Cloudflare.state(stateStoreWorker === undefined ? {} : { workerName: stateStoreWorker }),
  },
  Effect.gen(function* () {
    const dashboard = yield* dashboardWorker({
      ...access(),
      name: variable("DASHBOARD_NAME"),
      domain: variable("DASHBOARD_DOMAIN"),
      stateStoreWorker,
      secretsStore:
        secretsStoreId === undefined
          ? secretsStoreName === undefined
            ? undefined
            : { name: secretsStoreName }
          : { storeId: secretsStoreId },
    });
    return { url: dashboard.url };
  }),
);
