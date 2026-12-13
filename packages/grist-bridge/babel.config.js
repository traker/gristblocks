/**
 * Transformation des tests : TypeScript sans vérification de types (c'est le
 * rôle de `tsc --noEmit`, séparé et plus lent).
 *
 * ⚠️ Mêmes presets que le dépôt Lowcoder d'origine, pour que le code extrait se
 * comporte à l'identique — y compris les modules ES et le JSX (inutilisé ici).
 */
module.exports = {
  presets: [
    ["babel-preset-react-app", { runtime: "automatic" }],
    ["babel-preset-vite", { env: true, glob: false }],
  ],
};
