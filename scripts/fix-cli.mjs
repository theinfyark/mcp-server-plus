#!/usr/bin/env node
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cliPath = path.join(root, "dist", "cli.js");
let code = readFileSync(cliPath, "utf8");
if (!code.startsWith("#!/usr/bin/env node")) {
  code = `#!/usr/bin/env node\n${code}`;
  writeFileSync(cliPath, code);
}
chmodSync(cliPath, 0o755);
