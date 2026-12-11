import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: [".next/**", "coverage/**", "playwright-report/**", "test-results/**"] },
  ...tseslint.configs.recommended,
);
