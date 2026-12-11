import root from "../../eslint.config.mjs";

export default [
  ...root,
  {
    ignores: ["libexec/**", "vendor/**"],
  },
  {
    // Node globals (Buffer, URL, NodeJS, setTimeout) are checked by tsc; typescript-eslint
    // advises turning no-undef off for TypeScript.
    files: ["**/*.ts"],
    rules: { "no-undef": "off" },
  },
];
