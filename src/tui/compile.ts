// Compiles our TSX when it is loaded. Bun's own JSX step does not fit SolidJS.
//
// Import this before anything that imports SolidJS, and load that with `import()`.
// This is our own and not the preload of @opentui/solid, because of one setting. Babel reads a
// `.browserslistrc` from the current folder unless it is told not to, and such a file can name a
// package of that folder, which then runs. The current folder may be an untrusted project.
import { plugin } from "bun";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { transformAsync } from "@babel/core";
// @ts-expect-error: no types.
import typescript from "@babel/preset-typescript";
// @ts-expect-error: no types.
import solid from "babel-preset-solid";
import { ROOT } from "../paths";

const literal = (path: string) => path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

plugin({
  name: "orthrus-tsx",
  setup(build) {
    // Our own files only.
    build.onLoad({ filter: new RegExp(`^${literal(join(ROOT, "src", "tui"))}.*\\.tsx$`) }, async ({ path }) => {
      const result = await transformAsync(await readFile(path, "utf8"), {
        filename: path,
        cwd: ROOT,
        root: ROOT,
        // No setting comes from a file, above all not from the current folder.
        configFile: false,
        babelrc: false,
        browserslistConfigFile: false,
        presets: [[solid, { moduleName: "@opentui/solid", generate: "universal" }], [typescript]],
      });
      return { contents: result!.code!, loader: "js" };
    });
    // SolidJS gives Bun its server build, which does not update the screen.
    build.onLoad({ filter: /[/\\]node_modules[/\\]solid-js[/\\]dist[/\\]server\.js$/ }, async ({ path }) => ({
      contents: await readFile(path.replace(/server\.js$/, "solid.js"), "utf8"),
      loader: "js",
    }));
  },
});
