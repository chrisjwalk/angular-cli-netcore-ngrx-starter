import { readFileSync } from 'fs';
import { resolve } from 'path';

import analog from '@analogjs/platform';
import angular from '@analogjs/vite-plugin-angular';
import nitro from '@analogjs/vite-plugin-nitro';
import { federation } from '@module-federation/vite';
import { nxReadySignal } from '@nx/vite/plugins/nx-ready-signal.plugin';
import { defineConfig } from 'vite';

// Shared-singleton version pins — must satisfy the installed versions or the
// federation runtime warns and may load duplicate module copies. Derive from
// the workspace's installed versions so the pins can never go stale after a
// dependency bump (a stale ~pin logs prod warnings for every material module).
const rootPkg = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../../package.json'), 'utf8'),
) as { dependencies: Record<string, string> };
const angVer = `~${rootPkg.dependencies['@angular/core']}`;
const cdkMatVer = `~${rootPkg.dependencies['@angular/cdk']}`;
const ngrxSignalsVer = `~${rootPkg.dependencies['@ngrx/signals']}`;
const rxjsVer = `~${rootPkg.dependencies['rxjs']}`;
const tslibVer = `~${rootPkg.dependencies['tslib']}`;

// The command-style vite targets run from the workspace root and pass this
// file via --config. The analog plugins default their workspaceRoot to
// process.cwd(), so pin it explicitly — fileReplacements (preview builds),
// content discovery, and tsconfig resolution all resolve against it.
const workspaceRoot = resolve(import.meta.dirname, '../..');

const sharedDeps = {
  // Angular core
  // import:false — prevents a loadShare that bundles @angular/core internals
  // (assertInInjectionContext with its own _injectImplementation), causing NG0203
  '@angular/common': { singleton: true, requiredVersion: angVer },
  // import:false — prevents a loadShare that bundles @angular/core internals
  // (assertInInjectionContext), causing NG0203
  '@angular/common/http': { singleton: true, requiredVersion: angVer },
  // '@angular/compiler' intentionally NOT shared — the JIT compiler is
  // never needed at runtime in AOT production builds.
  '@angular/core': { singleton: true, requiredVersion: angVer, import: false },
  '@angular/forms': { singleton: true, requiredVersion: angVer },
  '@angular/platform-browser': { singleton: true, requiredVersion: angVer },
  '@angular/platform-browser/animations': {
    singleton: true,
    requiredVersion: angVer,
  },
  '@angular/router': { singleton: true, requiredVersion: angVer },
  // Angular CDK/Material sub-paths — import:false so the remote uses the host's
  // already-evaluated module instance rather than loading a second copy from its
  // own dev server. A top-level `import * as __mfLocalShare` in the generated
  // loadShare virtual module would otherwise cause Angular to register the same
  // component class twice, triggering NG0912 collisions at runtime.
  '@angular/cdk/a11y': {
    singleton: true,
    requiredVersion: cdkMatVer,
    import: false,
  },
  '@angular/cdk/bidi': {
    singleton: true,
    requiredVersion: cdkMatVer,
    import: false,
  },
  '@angular/cdk/layout': {
    singleton: true,
    requiredVersion: cdkMatVer,
    import: false,
  },
  '@angular/cdk/observers': {
    singleton: true,
    requiredVersion: cdkMatVer,
    import: false,
  },
  '@angular/cdk/overlay': {
    singleton: true,
    requiredVersion: cdkMatVer,
    import: false,
  },
  '@angular/cdk/portal': {
    singleton: true,
    requiredVersion: cdkMatVer,
    import: false,
  },
  '@angular/cdk/scrolling': {
    singleton: true,
    requiredVersion: cdkMatVer,
    import: false,
  },
  '@angular/cdk/text-field': {
    singleton: true,
    requiredVersion: cdkMatVer,
    import: false,
  },
  // Angular Material sub-paths — same import:false reason as CDK above
  '@angular/material/badge': {
    singleton: true,
    requiredVersion: cdkMatVer,
    import: false,
  },
  '@angular/material/bottom-sheet': {
    singleton: true,
    requiredVersion: cdkMatVer,
    import: false,
  },
  '@angular/material/button': {
    singleton: true,
    requiredVersion: cdkMatVer,
    import: false,
  },
  '@angular/material/checkbox': {
    singleton: true,
    requiredVersion: cdkMatVer,
    import: false,
  },
  '@angular/material/core': {
    singleton: true,
    requiredVersion: cdkMatVer,
    import: false,
  },
  '@angular/material/form-field': {
    singleton: true,
    requiredVersion: cdkMatVer,
    import: false,
  },
  '@angular/material/divider': {
    singleton: true,
    requiredVersion: cdkMatVer,
    import: false,
  },
  '@angular/material/icon': {
    singleton: true,
    requiredVersion: cdkMatVer,
    import: false,
  },
  '@angular/material/input': {
    singleton: true,
    requiredVersion: cdkMatVer,
    import: false,
  },
  '@angular/material/list': {
    singleton: true,
    requiredVersion: cdkMatVer,
    import: false,
  },
  '@angular/material/paginator': {
    singleton: true,
    requiredVersion: cdkMatVer,
    import: false,
  },
  '@angular/material/progress-spinner': {
    singleton: true,
    requiredVersion: cdkMatVer,
    import: false,
  },
  '@angular/material/sidenav': {
    singleton: true,
    requiredVersion: cdkMatVer,
    import: false,
  },
  '@angular/material/snack-bar': {
    singleton: true,
    requiredVersion: cdkMatVer,
    import: false,
  },
  '@angular/material/table': {
    singleton: true,
    requiredVersion: cdkMatVer,
    import: false,
  },
  '@angular/material/toolbar': {
    singleton: true,
    requiredVersion: cdkMatVer,
    import: false,
  },
  '@angular/material/tooltip': {
    singleton: true,
    requiredVersion: cdkMatVer,
    import: false,
  },
  // NgRx - base signals shared (host provides, remote uses import:false).
  // @ngrx/signals/events is NOT shared - the federation plugin generates
  // buggy loadShare imports for sub-path modules. It's bundled directly.
  '@ngrx/signals': {
    singleton: true,
    requiredVersion: ngrxSignalsVer,
    import: false,
  },
  // Utilities
  rxjs: { singleton: true, requiredVersion: rxjsVer },
  tslib: { singleton: true, requiredVersion: tslibVer },
};

export default defineConfig(({ mode }) => ({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/counter-remote',
  build: {
    target: ['chrome89'],
    outDir: '../../dist/apps/counter-remote',
    reportCompressedSize: true,
    rolldownOptions: {
      external: ['virtual:pwa-register'],
    },
  },
  plugins: [
    // @module-federation/vite crashes when server.watch is boolean false (Vite 8 + Nx default).
    {
      name: 'normalize-server-watch',
      enforce: 'pre' as const,
      config: () => ({ server: { watch: {} } }),
    },
    // virtual:pwa-register is provided by vite-plugin-pwa in the host.
    // Stub it out in the remote so shared libs resolve cleanly during dev-server pre-transform.
    {
      name: 'virtual-pwa-register-stub',
      resolveId: (id: string) =>
        id === 'virtual:pwa-register' ? '\0virtual:pwa-register' : undefined,
      load: (id: string) =>
        id === '\0virtual:pwa-register'
          ? 'export const registerSW = () => () => {};'
          : undefined,
    },
    mode !== 'test' &&
      federation({
        name: 'counter-remote',
        filename: 'remoteEntry.js',
        dts: false,
        exposes: {
          './Routes': './src/remote-routes.ts',
        },
        shared: sharedDeps,
      }),
    // prerender.routes: [] — with the Vite environments API (used by the `vite
    // build` command target), nitro otherwise defaults to prerendering '/',
    // which forces an SSR environment build against a main.server.ts this
    // remote doesn't have.
    analog({
      workspaceRoot,
      ssr: false,
      prerender: { routes: [] },
    }),
    angular(),
    nitro(),
    nxReadySignal(),
  ].filter(Boolean),
  resolve: {
    tsconfigPaths: true,
  },
  // Workspace libs are source, not deps — exclude them from the dependency
  // scan so the esbuild scanner doesn't fail to resolve their @myorg/* paths
  // (vite's native tsconfigPaths resolution covers build/dev transforms, not
  // the optimizer scan).
  optimizeDeps: {
    exclude: ['@myorg/counter'],
  },
  server: {
    port: 4201,
    origin: 'http://localhost:4201',
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['src/test-setup.ts'],
    include: ['**/*.spec.ts'],
    reporters: ['default'],
    passWithNoTests: true,
  },
}));
