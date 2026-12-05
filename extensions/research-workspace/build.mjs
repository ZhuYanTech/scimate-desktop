import { createRequire } from "node:module";
import { copyFile, readFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
const here = dirname(fileURLToPath(import.meta.url));
const web = createRequire(
  new URL("../../source/packages/web/package.json", import.meta.url),
);
const server = createRequire(
  new URL("../../source/packages/server/package.json", import.meta.url),
);
const { build } = await import(web.resolve("vite"));
const { default: tailwind } = await import(web.resolve("@tailwindcss/vite"));
const { zipSync } = server("fflate");
const temp = await mkdtemp(join(tmpdir(), "scimate-app-build-"));
try {
  await build({
    configFile: false,
    root: here,
    publicDir: false,
    plugins: [tailwind()],
    resolve: {
      alias: {
        "react-dom": dirname(web.resolve("react-dom/package.json")),
        react: dirname(web.resolve("react/package.json")),
        "@prismshadow/penguin-ui": resolve(
          here,
          "../../source/packages/ui/src/index.ts",
        ),
        tailwindcss: dirname(web.resolve("tailwindcss/package.json")),
      },
    },
    esbuild: { jsx: "automatic" },
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    build: {
      outDir: temp,
      emptyOutDir: true,
      lib: {
        entry: join(here, "web/entry.tsx"),
        name: "ProjectApp",
        formats: ["iife"],
        fileName: () => "frontend.js",
        cssFileName: "frontend",
      },
      minify: "esbuild",
    },
  });
  const pkg = JSON.parse(await readFile(join(here, "package.json"), "utf8"));
  const files = {};
  for (const name of ["frontend.js", "frontend.css", "backend.js"])
    files[name] = await readFile(
      join(name === "backend.js" ? here : temp, name),
    );
  const integrity = Object.fromEntries(
    Object.entries(files).map(([name, bytes]) => [
      name,
      createHash("sha256").update(bytes).digest("hex"),
    ]),
  );
  files["package.json"] = Buffer.from(
    JSON.stringify({
      name: pkg.name,
      version: pkg.version,
      scimate: { ...pkg.scimate, integrity },
    }),
  );
  const output = resolve(
    process.argv[2] ?? join(here, "dist"),
    pkg.name + "-" + pkg.version + ".zip",
  );
  await mkdir(dirname(output), { recursive: true });
  const archive = zipSync(files, { mtime: new Date(2000, 0, 1) });
  await writeFile(output, archive);
  for (const asset of ["icon.png", "preview.png"]) {
    await copyFile(join(here, "market", asset), join(dirname(output), asset));
  }
  const catalog = {
    id: pkg.name,
    version: pkg.version,
    title: pkg.scimate.title,
    titleZh: pkg.scimate.titleZh,
    description: pkg.description,
    descriptionZh: pkg.descriptionZh,
    icon: "icon.png",
    preview: "preview.png",
    archive: basename(output),
    sha256: createHash("sha256").update(archive).digest("hex"),
  };
  await writeFile(join(dirname(output), "catalog.json"), JSON.stringify(catalog, null, 2) + "\n");
  console.log(output);
} finally {
  await rm(temp, { recursive: true, force: true });
}
