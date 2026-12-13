import { defineConfig } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";
import svgrPlugin from "vite-plugin-svgr";
import { globalDepPlugin } from "./src/dev-utils/globalDepPlguin";
import { resolve } from "node:path";

/**
 * Configuration Vite du Studio GristBlocks (P5.2.3).
 *
 * Page autonome, sans serveur Lowcoder : aucun proxy `/api` n'est déclaré.
 * Les variables d'environnement sont neutralisées (pas d'URL de backend, pas de
 * collaboration hocuspocus) afin de garantir qu'aucun appel sortant n'est possible.
 */
export default defineConfig({
  root: ".",

  define: {
    REACT_APP_LANGUAGES: JSON.stringify("en"),
    REACT_APP_API_SERVICE_URL: JSON.stringify(""),
    REACT_APP_HOCUSPOCUS_URL: JSON.stringify(""),
    REACT_APP_HOCUSPOCUS_SECRET: JSON.stringify(""),
  },

  plugins: [
    tsconfigPaths({
      projects: [
        "./tsconfig.json",
        "../lowcoder-design/tsconfig.json",
        "../lowcoder-core/tsconfig.json",
      ],
    }),

    svgrPlugin({
      include: "**/*.svg",
      svgrOptions: {
        exportType: "named",
        namedExport: "ReactComponent",
      },
    }),

    globalDepPlugin(),
  ],

  base: "./",

  build: {
    outDir: "dist-gristblocks-studio",
    emptyOutDir: true,
    rollupOptions: {
      input: resolve(__dirname, "gristblocks-studio.html"),
    },
  },

  server: {
    host: "127.0.0.1",
    port: 8310,
    strictPort: true,
    open: "/gristblocks-studio.html",
  },
});
