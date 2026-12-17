import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import manifest from "../package.json" with { type: "json" };

// Render can invoke the build directly on a fresh checkout. TypeScript,
// Vite and the React types are required even for a production build.
const packages = Object.keys({
  ...manifest.dependencies,
  ...manifest.devDependencies,
});
if (packages.some((name) => !existsSync(`node_modules/${name}/package.json`))) {
  execFileSync(
    process.execPath,
    [process.env.npm_execpath, "ci", "--include=dev"],
    {
      stdio: "inherit",
    },
  );
}
