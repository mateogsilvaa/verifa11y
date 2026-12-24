// Runs before `npm pack` / `npm publish` in each published package (cwd = the package).
// Copies the repository's LICENSE and NOTICE into the package, as Apache-2.0 requires for
// redistribution, and refuses to pack a package whose build is missing or older than its sources.
import { copyFileSync, existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const pkg = process.cwd();
const root = path.resolve(pkg, "../..");
for (const f of ["LICENSE", "NOTICE"]) copyFileSync(path.join(root, f), path.join(pkg, f));

const newest = (dir) =>
  readdirSync(dir, { withFileTypes: true }).reduce((t, e) => {
    const p = path.join(dir, e.name);
    return Math.max(t, e.isDirectory() ? newest(p) : statSync(p).mtimeMs);
  }, 0);
// Switching branches gives files a new date without changing them. `tsc -b` then has nothing to emit, and only
// dates its own record: that record is as good as a new dist/.
const record = path.join(pkg, "tsconfig.tsbuildinfo");
const built = Math.max(existsSync(path.join(pkg, "dist")) ? newest(path.join(pkg, "dist")) : NaN, existsSync(record) ? statSync(record).mtimeMs : 0);
if (!(newest(path.join(pkg, "src")) <= built)) {
  console.error(`${path.basename(pkg)}: dist/ is missing or older than src/. Run \`npm run build\` at the repository root first.`);
  process.exit(1);
}
