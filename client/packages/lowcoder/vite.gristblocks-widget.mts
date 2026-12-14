import { defineConfig } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";
import svgrPlugin from "vite-plugin-svgr";
import { globalDepPlugin } from "./src/dev-utils/globalDepPlguin";
import { resolve } from "node:path";

/**
 * Configuration Vite du WIDGET GristBlocks — la page statique déployée.
 *
 * ## Pourquoi une configuration séparée
 *
 * Le widget n'a ni les mêmes entrées ni les mêmes garanties que le Studio :
 * aucun proxy `/api`, variables réseau neutralisées, et **une seule** entrée.
 * Séparer les configurations rend impossible d'embarquer par accident le
 * Studio (donc l'éditeur) dans la page servie aux lecteurs.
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
      svgrOptions: { exportType: "named", namedExport: "ReactComponent" },
    }),
    globalDepPlugin(),
  ],

  base: "./",

  build: {
    outDir: "dist-gristblocks-widget",
    emptyOutDir: true,
    rollupOptions: {
      input: resolve(__dirname, "gristblocks-widget.html"),
    },
  },

  server: {
    host: "127.0.0.1",
    port: 8311,
    strictPort: true,
  },
});
