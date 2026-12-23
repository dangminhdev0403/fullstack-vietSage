import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "src/features/local-biometric/utils/jsqr.js",
  ]),
  {
    rules: {
      // This repository contains intentionally staged handlers and contract
      // imports that are wired by feature flags/routes in later slices. Keep
      // type, syntax, and runtime lint checks active without making those
      // staged bindings block the production build.
      "@typescript-eslint/no-unused-vars": "off",
      // TanStack Table exposes imperative APIs that React Compiler intentionally
      // skips memoizing; this diagnostic is not actionable for these components.
      "react-hooks/incompatible-library": "off",
    },
  },
]);

export default eslintConfig;
