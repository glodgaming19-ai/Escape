import parser from "@typescript-eslint/parser";
export default [
  {
    files: [
      "app/**/*.{ts,tsx}",
      "rental/**/*.{ts,tsx}",
      "lib/{admin,db,local-data}.ts",
      "components/arena-audio.tsx",
    ],
    languageOptions: { parser, parserOptions: { ecmaFeatures: { jsx: true } } },
    rules: {
      "no-duplicate-case": "error",
      "no-fallthrough": "error",
      "no-cond-assign": "error",
      "no-dupe-keys": "error",
      "no-eval": "error",
      "no-implied-eval": "error",
      "no-constant-binary-expression": "error",
      "no-unreachable": "error",
      "no-unsafe-finally": "error",
      "no-self-assign": "error",
      "no-throw-literal": "error",
    },
  },
];
