import { defineConfig, type Plugin } from "vite";
import { adlSvg } from "./src/adl-mark";

// The hero's words are the first thing on screen: fetch their font with the page, not after
// the stylesheet. Only the latin subset; the others load if a page needs their letters.
const preloadFont = (): Plugin => ({
  name: "preload-font",
  apply: "build",
  transformIndexHtml: {
    order: "post",
    handler(_html, ctx) {
      const font = Object.keys(ctx.bundle ?? {}).find((f) => /HankenGrotesk-Variable-latin-.*\.woff2$/.test(f));
      if (!font) return;
      return [{ tag: "link", attrs: { rel: "preload", href: `${process.env.BASE ?? "/"}${font}`, as: "font", type: "font/woff2", crossorigin: "" }, injectTo: "head" }];
    },
  },
});

// The monogram in the bar, drawn from the same points as the 3D one (src/adl-egg.ts)
const adlMark = (): Plugin => ({
  name: "adl-mark",
  transformIndexHtml: (html) => html.replace("<!--adl-mark-->", adlSvg("adl-svg", 24)),
});

// BASE is the path the site is served from: "/" locally, "/h2h/" on GitHub Pages (set by
// tools/deploy.sh).
export default defineConfig({
  base: process.env.BASE ?? "/",
  plugins: [adlMark(), preloadFont()],
  build: {
    target: "es2022",
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 700,
    // three.js and the light are a chunk of their own, loaded after the page (src/h2h-device.ts) and
    // shared with the 3D monogram (src/adl-egg.ts)
    rollupOptions: { output: { manualChunks: (id) => (/node_modules\/three\/build\/|RoomEnvironment\.js$|src\/studio\.ts$/.test(id) ? "three" : undefined) } },
  },
});
