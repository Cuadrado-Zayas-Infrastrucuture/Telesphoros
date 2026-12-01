import { defineConfig } from 'tsup';

// Dual build: ESM for Vite (frontend), CJS for NestJS (backend), plus type declarations for both.
export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  // Help's articles and engine are a source-only package (its main is TypeScript), so they are compiled into this build: the backend loads the
  // help lane from dist and never needs packages/help-content at run time (spec 053 slice C3a). It is a devDependency for the same reason.
  noExternal: ['@telesphoros/help-content'],
  dts: {
    // The help lane's exported types name Help's article and answer types; inline them, so the declarations need no source-only package.
    resolve: ['@telesphoros/help-content'],
    // tsup's declaration bundler injects `baseUrl`, which TypeScript 6 deprecates. Scoped to the
    // declaration build only; remove once tsup stops injecting it.
    compilerOptions: { ignoreDeprecations: '6.0' },
  },
  clean: true,
  sourcemap: true,
});
