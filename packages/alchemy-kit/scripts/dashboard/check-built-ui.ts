// After a build: the built code that names the dashboard's UI folder must find the built UI.
// dashboard/src/cloudflare.ts names it from the folder of its own module, and the bundler decides
// in which file of lib that module lands.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const lib = path.resolve(import.meta.dirname, "../../lib");
const RELATIVE = "/../../dist/dashboard-ui";

const files = readdirSync(lib, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".js"))
  .map((file) => path.join(lib, file))
  .filter((file) => readFileSync(file, "utf8").includes(RELATIVE));

if (files.length === 0) {
  throw new Error(`No file of lib names the dashboard's UI folder (${RELATIVE})`);
}
for (const file of files) {
  const page = path.join(path.dirname(file), RELATIVE, "index.html");
  if (!existsSync(page)) {
    throw new Error(`${path.relative(lib, file)} names the UI folder, but ${page} does not exist`);
  }
}
console.log(`The built dashboard finds its UI from ${files.length} file(s) of lib`);
