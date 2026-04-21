import { defineConfig } from 'tsup';

/**
 * Bundle config for @tolegoai/sdk.
 *
 * Produces both ESM (.js) and CJS (.cjs) so the package works for
 * every Node consumer (modern ESM projects + older require() callers)
 * and modern bundlers (Vite, Webpack, Rollup, Parcel, esbuild).
 *
 * `dts: true` emits a single bundled .d.ts; `splitting: false` keeps
 * everything in one file so consumers only load the code they used
 * via tree-shaking on `sideEffects: false` (declared in package.json).
 */
export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  splitting: false,
  sourcemap: true,
  clean: true,
  treeshake: true,
  minify: false,
  target: 'node18',
  outDir: 'dist',
});
