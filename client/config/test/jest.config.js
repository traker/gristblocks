import path, { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { buildVars } from "../../scripts/buildVars.js";

export function currentDirName(importMetaUrl) {
  return dirname(fileURLToPath(importMetaUrl));
}

const globals = {};
buildVars.forEach(({ name, defaultValue }) => {
  globals[name] = process.env[name] || defaultValue;
});
const currentDir = currentDirName(import.meta.url);

/**
 * Mappings partagés par tous les paquets.
 *
 * ⚠️ `@gristblocks/grist-bridge` pointe sur la SOURCE du paquet (dépôt
 * `gristblocks`), pas sur un `dist/` : les tests exercent exactement le code
 * publié, sans étape de build intermédiaire.
 */
const moduleNameMapper = {
  // Anchored: an unanchored "react-markdown" also matches unrelated packages
  // such as "@assistant-ui/react-markdown" and swaps them for this mock.
  "^react-markdown$": path.resolve(currentDir, "./mocks/react-markdown.js"),
  "\\.md\\?url$": path.resolve(currentDir, "./mocks/markdown-url-module.js"),
  "^@lowcoder-ee(.*)$": path.resolve(
    currentDir, "../../packages/lowcoder/src/$1"
  ),
  "lowcoder-sdk": path.resolve(currentDir, "../../packages/lowcoder/src/index.sdk"),
  "^@gristblocks/grist-bridge$": path.resolve(
    currentDir,
    "../../packages/grist-bridge/src/index.ts"
  ),
  /*
    ⚠️ Accès au SOURCE du paquet, pour les tests qui inspectent le code (compter
    un appel, vérifier une absence). `require.resolve` rend un chemin stable,
    au lieu d'un `path.join(__dirname, …)` qui a cassé au déménagement.
  */
  "^@gristblocks/grist-bridge/src/(.*)$": path.resolve(
    currentDir,
    "../../packages/grist-bridge/src/$1"
  ),
};

export default {
  testEnvironment: "jsdom",
  globals,
  moduleNameMapper,
  modulePaths: [
    "<rootDir>/src",
    path.resolve(currentDir, "../../packages/lowcoder/src"),
    path.resolve(currentDir, "../../packages/lowcoder-comps/src"),
    path.resolve(currentDir, "../../packages/lowcoder-design/src"),
  ],
  setupFiles: [path.resolve(currentDir, "./jest.setup.js")],
  setupFilesAfterEnv: [path.resolve(currentDir, "./jest.setup-after-env.js"), 'jest-canvas-mock'],
  transform: {
    "^.+\\.(js|jsx|mjs|cjs|ts|tsx)$": path.resolve(currentDir, "./transform/babelTransform.js"),
    "^.+\\.css$": path.resolve(currentDir, "./transform/cssTransform.js"),
    "^(?!.*\\.(js|jsx|mjs|cjs|ts|tsx|css|json)$)": path.resolve(
      currentDir,
      "./transform/fileTransform.js"
    ),
  },
  transformIgnorePatterns: [],
  resetMocks: true,
};
