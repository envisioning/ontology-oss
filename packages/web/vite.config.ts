import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import autoprefixer from "autoprefixer";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import tailwindcss from "tailwindcss";
import { type Plugin, createServer, defineConfig } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const base = process.env.VITE_BASE_PATH || "/";

/** A static build with ONTOLOGY_DATA_FILE carries that org's data in the page. */
const dataFile = process.env.VITE_STATIC_MODE === "1" ? process.env.ONTOLOGY_DATA_FILE : undefined;

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Renders the app with the data of the build, or without any, so the first paint is the real layout and cannot drift from it. */
async function renderShell(): Promise<{ shell: string; lang: string; other?: string }> {
  const server = await createServer({
    configFile: false,
    root: path.join(here, "src/client"),
    base,
    mode: "production",
    appType: "custom",
    logLevel: "error",
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    esbuild: { jsx: "automatic" },
    css: { postcss: {} },
  });
  try {
    const { App } = await server.ssrLoadModule("/App.tsx");
    const shell = renderToStaticMarkup(createElement(App));
    // The same module the app just drew with
    const { langsOf, uiLang } = await server.ssrLoadModule("/i18n.ts");
    const boot = (globalThis as { __ONTOLOGY_BOOT__?: unknown }).__ONTOLOGY_BOOT__;
    return { shell, lang: uiLang(), other: langsOf(boot)[1] };
  } finally {
    await server.close();
  }
}

/** One request to first paint: shell and styles are in the HTML, and the data loads next to the script. */
function firstPaint(): Plugin {
  return {
    name: "first-paint",
    apply: "build",
    enforce: "post",
    async generateBundle(_options, bundle) {
      const html = bundle["index.html"];
      if (html?.type !== "asset") throw new Error("first-paint: index.html is not in the bundle");
      let out = String(html.source);
      let styles = "";
      for (const [name, file] of Object.entries(bundle)) {
        if (file.type !== "asset" || !name.endsWith(".css")) continue;
        styles += String(file.source);
        delete bundle[name];
      }
      if (!styles) throw new Error("first-paint: no stylesheet in the bundle");
      out = out.replace(/\s*<link rel="stylesheet"[^>]*>/g, "");
      const data = dataFile ? JSON.parse(fs.readFileSync(dataFile, "utf8")) : null;
      (globalThis as { __ONTOLOGY_BOOT__?: unknown }).__ONTOLOGY_BOOT__ = data ?? undefined;
      const preload =
        process.env.VITE_STATIC_MODE === "1" && !data
          ? `<link rel="preload" as="fetch" crossorigin href="${base}data.json">\n`
          : "";
      const { shell, lang, other } = await renderShell();
      // Function replacements: the text may hold `$` patterns.
      out = out.replace("</head>", () => `${preload}<style>${styles}</style>\n</head>`);
      out = out.replace(
        '<div id="root"></div>',
        () => `<div id="root"><div class="shell">${shell}</div></div>${
          data
            ? `\n<script type="application/json" id="ontology-data">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`
            : ""
        }`,
      );
      if (data) {
        const welcome = shell.match(/ data-welcome="[^"]+"/)?.[0] ?? "";
        out = out.replace('lang="en" class="dark"', () => `lang="${lang}" class="dark booted" data-map="${escapeHtml(data.slug)}"${other ? ` data-other="${other}"` : ""}${welcome}`);
        if (!out.includes("data-map=")) throw new Error("first-paint: <html> not found");
        const mark = (data.symbol?.includes('data-forma="1"') ? data.symbol.replace(/<style>.*?<\/style>/gs, "") : data.symbol) ?? '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="7" fill="#d6f249"/></svg>';
        // On its own dark tile, so it shows on a light tab bar too.
        const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect x="2" y="2" width="28" height="28" rx="6" fill="#16171d"/>${mark.replace("<svg", '<svg x="7" y="7" width="18" height="18"')}</svg>`;
        out = out.replace("</title>", () => `</title>\n    <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,${encodeURIComponent(icon)}" />`);
        if (data.org?.name) {
          out = out.replace(/<title>.*<\/title>/, () => `<title>${escapeHtml(data.translations?.[lang]?.[data.org.name] ?? data.org.name)} · Ontology</title>`);
        }
      }
      if (!out.includes('class="shell"')) throw new Error("first-paint: #root not found");
      html.source = out;
    },
  };
}

export default defineConfig({
  base,
  plugins: [react(), firstPaint()],
  root: "src/client",
  css: {
    postcss: {
      plugins: [tailwindcss({ config: path.join(here, "tailwind.config.js") }), autoprefixer()],
    },
  },
  build: {
    outDir: process.env.VITE_OUT_DIR || "../../public",
    emptyOutDir: true,
  },
});
