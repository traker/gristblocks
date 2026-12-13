/**
 * Tests de `grist-bridge` — aucune référence à Lowcoder.
 *
 * ⚠️ Si un test d'ici a besoin d'un import `comps/` ou `lowcoder-core`, c'est le
 * signe qu'un module a été mal classé : ce paquet ne connaît que Grist, Node et
 * `lodash`.
 */
module.exports = {
  /*
    ⚠️ `jsdom`, et non `node` : ce pont tourne dans le navigateur du lecteur d'un
    document Grist (il parle à `window.grist`, au DOM, aux événements). Tester
    hors de cet environnement ne prouverait pas grand-chose — quatre suites ont
    d'ailleurs échoué sur `window is not defined` au premier essai.
  */
  testEnvironment: "jsdom",
  roots: ["<rootDir>/src"],
  testMatch: ["**/*.test.ts"],
  transform: {
    "^.+\\.(js|jsx|ts|tsx)$": "babel-jest",
  },
  transformIgnorePatterns: ["/node_modules/"],
  resetMocks: true,
};
