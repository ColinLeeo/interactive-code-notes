import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
const out = "dist/interactive-code-notes";
fs.mkdirSync(out, { recursive: true });
const result = await build({
  entryPoints: ["src/main.ts"],
  outfile: out + "/main.js",
  bundle: true,
  metafile: true,
  platform: "browser",
  format: "cjs",
  external: ["obsidian"],
  target: "es2022",
  minify: true,
  legalComments: "inline",
});
fs.copyFileSync("manifest.json", out + "/manifest.json");
fs.writeFileSync(
  out + "/styles.css",
  fs
    .readFileSync("src/styles.css", "utf8")
    .replace(
      "FONT_WOFF2",
      fs
        .readFileSync(
          "node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2",
        )
        .toString("base64"),
    ),
);
const licences = new Map();
for (const file of [
  ...Object.keys(result.metafile.inputs),
  "node_modules/@fontsource/jetbrains-mono/LICENSE",
]) {
  if (!file.includes("node_modules/")) continue;
  let d = path.dirname(file);
  while (d !== path.dirname(d)) {
    const lic = [
      "LICENSE",
      "LICENSE.md",
      "LICENSE.txt",
      "LICENSE-MIT",
      "LICENSE-MIT.txt",
    ].find((n) => fs.existsSync(path.join(d, n)));
    if (lic) {
      const meta = JSON.parse(
        fs.readFileSync(path.join(d, "package.json"), "utf8"),
      );
      licences.set(meta.name, fs.readFileSync(path.join(d, lic), "utf8"));
      break;
    }
    d = path.dirname(d);
  }
}
fs.writeFileSync(
  out + "/THIRD-PARTY.txt",
  [...licences].map(([n, t]) => n + "\n" + t).join("\n\n"),
);

// The community installer fetches only main.js, manifest.json and styles.css.
const notices = fs.readFileSync(out + "/THIRD-PARTY.txt", "utf8");
fs.appendFileSync(
  out + "/main.js",
  "\n/*! Third-party notices\n" + notices.replaceAll("*/", "* /") + "\n*/\n",
);
fs.copyFileSync("LICENSE", out + "/LICENSE");
