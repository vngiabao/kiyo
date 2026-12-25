import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import brandAssets from "./src/brand-assets.json" with { type: "json" };
import { compactAudioCatalog } from "./scripts/compact-audio-catalog.ts";
import { compactCourseData, courseDataPages } from "./scripts/compact-course-data.ts";
import { readFileSync } from "node:fs";
// This is build metadata. Importing the changing catalog makes Vite restart
// its server after audio generation; runtime imports still receive normal HMR.
const audioAssets = JSON.parse(
  readFileSync(new URL("./src/audio-assets.json", import.meta.url), "utf8"),
) as Record<string, Record<string, string>>;
const coursePages = courseDataPages(JSON.parse(readFileSync(new URL("./src/generated/packs.json", import.meta.url), "utf8")));
// An explicit offline download must fit the installed catalog, including future levels.
const audioCacheCapacity = Math.max(
  6000,
  new Set(Object.values(audioAssets).flatMap((voices) => Object.values(voices)))
    .size,
);
export default defineConfig({
  plugins: [
    react(),
    {
      name: "compact-sayo-catalog",
      enforce: "pre",
      apply: "build",
      resolveId(source, importer) {
        if (source.endsWith("audio-assets.json") && importer?.replace(/\\/g, "/").includes("/src/"))
          return "\0kiyo-audio-catalog";
      },
      load(id) {
        if (id === "\0kiyo-audio-catalog") return compactAudioCatalog(audioAssets);
      },
    },
    {
      name: "compact-course-data",
      enforce: "pre",
      apply: "build",
      resolveId(source, importer) {
        if (/^\0kiyo-course-page:\d+$/.test(source)) return source;
        if (source.endsWith("generated/packs.json") && importer?.replace(/\\/g, "/").includes("/src/"))
          return "\0kiyo-course-data";
      },
      load(id) {
        if (id === "\0kiyo-course-data") {
          const imports = coursePages.map((_, i) => `import page${i} from ${JSON.stringify(`\0kiyo-course-page:${i}`)};`).join("\n");
          return `${imports}\nexport default [${coursePages.map((_,i) => `...page${i}`).join(",")}];`;
        }
        const match = id.match(/^\0kiyo-course-page:(\d+)$/);
        if (match && coursePages[Number(match[1])]) return compactCourseData(coursePages[Number(match[1])]);
      },
    },
    VitePWA({
      registerType: "prompt",
      includeAssets: [brandAssets.icon32.src.slice(1), "favicon.ico", "icon.svg"],
      manifest: {
        name: "Kiyo 清 · Mandarin, crystal clear",
        short_name: "Kiyo",
        description: "Listen. Understand. Join the conversation.",
        theme_color: "#101b2b",
        background_color: "#101b2b",
        display: "standalone",
        icons: [
          {
            src: brandAssets.icon192.src,
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: brandAssets.icon512.src,
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
        ],
      },
      workbox: {
        // Activate the cache update even for older installs without an update UI.
        // UpdateNotice leaves the running React session intact until Refresh.
        skipWaiting: true,
        clientsClaim: true,
        // Access must finish its server-side callback before the offline shell
        // handles app navigation; otherwise an expired login cannot recover.
        navigateFallbackDenylist: [/^\/cdn-cgi\//, /^\/api\//],
        globPatterns: ["**/*.{js,css,html,svg,woff2,mp3,json,png,webp,jpg}"],
        // Sayo's daily note: push and notification-click handlers (public/push-sw.js).
        importScripts: ["push-sw.js"],
        // CJK fonts ship as ~100 unicode-range slices per weight; cache the
        // slices a learner actually uses instead of precaching all of them.
        // Full-size mascot PNGs are only for the gallery download; the app uses WebP.
        // Sayo's clips are cached the first time each one plays (and all at once from
        // Settings → "Save audio for offline"), so the install stays small as the course grows.
        globIgnores: [
          "**/noto-serif-sc-*.woff2",
          "**/mascot/quiet/*.png",
          "audio/**",
          "audio-reactions/**",
          "audio-v2/**",
          // The dictionary (~17 MB in 256 shards) loads per lookup; see src/dictionary.ts.
          "dict/**",
        ],
        runtimeCaching: [
          {
            urlPattern: /\/dict\/[^/]+\.json$/,
            handler: "StaleWhileRevalidate",
            options: {
              cacheName: "kiyo-dict",
              expiration: { maxEntries: 300 },
              cacheableResponse: { statuses: [200] },
              plugins: [
                {
                  // Never store an HTML fallback page as a dictionary shard.
                  cacheWillUpdate: async ({ response }) =>
                    response.status === 200 &&
                    /json/i.test(response.headers.get("content-type") ?? "")
                      ? response
                      : null,
                },
              ],
            },
          },
          {
            urlPattern: /\/audio-v2\/.+\.(mp3|wav)$/,
            handler: "CacheFirst",
            options: {
              cacheName: "sayo-audio",
              // Clip files are content-hashed, so a cached clip never goes stale.
              expiration: { maxEntries: audioCacheCapacity },
              cacheableResponse: { statuses: [200] },
              rangeRequests: true,
              plugins: [
                {
                  // <audio> asks for byte ranges; fetch the whole clip so it can be cached,
                  // then later ranges are served from the cached copy.
                  requestWillFetch: async ({ request }) =>
                    new Request(request.url, { credentials: "same-origin" }),
                  cacheWillUpdate: async ({ response }) =>
                    response.status === 200 &&
                    /^audio\//i.test(response.headers.get("content-type") ?? "")
                      ? response
                      : null,
                },
              ],
            },
          },
          {
            urlPattern: /noto-serif-sc-.*\.woff2$/,
            handler: "CacheFirst",
            options: {
              cacheName: "cjk-fonts",
              expiration: { maxEntries: 400 },
            },
          },
        ],
        maximumFileSizeToCacheInBytes: 4000000,
      },
    }),
  ],
  server: {
    port: 5173,
    // Local speech runtimes contain thousands of files unrelated to the app.
    watch: {
      ignored: [
        "**/.voice-design-env/**",
        "**/.tts-env/**",
        "**/.audio-env/**",
        "**/.models/**",
        "**/.tts/**",
        "**/.cache/**",
        "**/.dict-cache/**",
        "**/output/**",
        "**/.deploy-dist/**",
        "**/public/audio-v2/**",
      ],
    },
  },
  build: {
    chunkSizeWarningLimit: 700,
    // Keep each data bundle below the existing offline precache file limit.
    // All are still cached; this separates data from frequently changing UI code.
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            ...coursePages.map((_, i) => ({ name: `course-page-${i + 1}`, test: new RegExp(`kiyo-course-page:${i}$`) })),
            { name: "course-data", test: /kiyo-course-data|generated[\\/]packs\.json$/ },
            { name: "audio-catalog", test: /kiyo-audio-catalog|src[\\/]audio-assets\.json$/ },
          ],
        },
      },
    },
  },
});
