import { defineConfig } from "vite";
import { createReadStream, existsSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const playgroundDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(playgroundDir, "..");
const localesDir = path.join(repoRoot, "locales");
const rendererRoot = path.resolve(repoRoot, "../renderer");
const rendererBuild = path.join(rendererRoot, "build");
const localRendererEntry = path.join(rendererBuild, "index.js");
const useLocalRenderer = existsSync(localRendererEntry);

const resolveAlias = useLocalRenderer
    ? [
          { find: "@abstractplay/gameslib", replacement: path.resolve(repoRoot, "src/index-browser.ts") },
          { find: "@abstractplay/renderer", replacement: localRendererEntry },
          // Subpath imports (e.g. build/schemas/schema) must not resolve to stale node_modules.
          { find: /^@abstractplay\/renderer\/(.+)$/, replacement: `${rendererBuild}/$1` },
      ]
    : [{ find: "@abstractplay/gameslib", replacement: path.resolve(repoRoot, "src/index-browser.ts") }];

function serveLocalesMiddleware() {
    return (req, res, next) => {
        const url = req.url?.split("?")[0] ?? "";
        if (!url.startsWith("/locales/")) {
            next();
            return;
        }
        const rel = url.slice("/locales/".length);
        const filePath = path.resolve(localesDir, rel);
        if (!filePath.startsWith(localesDir + path.sep) && filePath !== localesDir) {
            res.statusCode = 403;
            res.end();
            return;
        }
        if (!existsSync(filePath)) {
            res.statusCode = 404;
            res.end();
            return;
        }
        res.setHeader("Content-Type", "application/json");
        createReadStream(filePath).pipe(res);
    };
}

/** Vite playground — dev server and production build to dist/ for S3 deploy. */
export default defineConfig(({ mode }) => ({
    root: playgroundDir,
    resolve: {
        alias: resolveAlias,
        dedupe: useLocalRenderer ? ["@abstractplay/renderer"] : [],
    },
    optimizeDeps: {
        exclude: useLocalRenderer ? ["@abstractplay/renderer"] : [],
    },
    define: {
        global: "globalThis",
    },
    server: {
        port: 3000,
        strictPort: true,
        open: false,
        fs: {
            allow: useLocalRenderer ? [repoRoot, rendererRoot] : [repoRoot],
        },
    },
    plugins: [
        ...(useLocalRenderer
            ? [{
                name: "gameslib-local-renderer",
                enforce: "pre" as const,
                resolveId(source: string) {
                    if (source === "@abstractplay/renderer") {
                        return localRendererEntry;
                    }
                    const sub = /^@abstractplay\/renderer\/(.+)$/.exec(source);
                    if (sub) {
                        return path.join(rendererBuild, sub[1]!);
                    }
                    return undefined;
                },
            }]
            : []),
        {
            name: "gameslib-locales",
            configureServer(server) {
                server.middlewares.use(serveLocalesMiddleware());
            },
            configurePreviewServer(server) {
                server.middlewares.use(serveLocalesMiddleware());
            },
        },
    ],
    build: {
        outDir: path.resolve(repoRoot, "dist"),
        emptyOutDir: true,
        sourcemap: mode !== "production",
        commonjsOptions: {
            transformMixedEsModules: true,
        },
        rollupOptions: {
            input: {
                playground: path.join(playgroundDir, "playground.html"),
                index: path.join(playgroundDir, "index.html"),
            },
        },
    },
}));
