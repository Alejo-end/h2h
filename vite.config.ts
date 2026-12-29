import { defineConfig, type Plugin } from "vite";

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

// BASE is the path the site is served from: "/" locally, "/h2h/" on GitHub Pages (set by
// tools/deploy.sh).
export default defineConfig({
  base: process.env.BASE ?? "/",
  plugins: [preloadFont()],
  // three.js is a chunk of its own, loaded after the page (src/h2h-device.ts)
  build: { target: "es2022", assetsInlineLimit: 0, chunkSizeWarningLimit: 700 },
});
