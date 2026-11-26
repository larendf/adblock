// Config for Mozilla's web-ext tool (npx web-ext run / lint / build).
// Keeps dev-only files out of the Firefox package.
export default {
  ignoreFiles: [
    "_metadata",
    "lists",
    "scripts",
    "cosmetic/selectors.txt",
    "README.md",
    "web-ext-config.mjs",
    "web-ext-artifacts",
  ],
};
