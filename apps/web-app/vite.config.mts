/// <reference types="vitest" />

import { readFileSync } from 'fs';
import { resolve } from 'path';

import analog from '@analogjs/platform';
import angular from '@analogjs/vite-plugin-angular';
import nitro from '@analogjs/vite-plugin-nitro';
import { federation } from '@module-federation/vite';
import { nxReadySignal } from '@nx/vite/plugins/nx-ready-signal.plugin';
import type { MarkedExtension } from 'marked';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// Recipe `Related` links are bare <name>.md (correct when browsing on GitHub);
// rewrite them to the app's /recipes/<name> routes when rendering in-app.
// Only bare kebab-case filenames match — paths like docs/README.md fall
// through to the default markdown link handling.
const recipeLinksExtension = {
  name: 'recipe-links',
  level: 'inline',
  // The built-in link tokenizer matches first; rewrite the href after
  // tokenization instead. Only bare kebab-case filenames match — paths like
  // docs/README.md stay untouched.
  walkTokens(token: { type: string; href?: string }) {
    if (token.type === 'link' && /^[a-z0-9-]+\.md$/.test(token.href ?? '')) {
      token.href = `/recipes/${token.href!.slice(0, -3)}`;
    }
  },
} as unknown as MarkedExtension;

// Shared-singleton version pins — must satisfy the installed versions or the
// federation runtime warns and may load duplicate module copies. Derive from
// the workspace's installed versions so the pins can never go stale after a
// dependency bump (a stale ~pin logs prod warnings for every material module).
const rootPkg = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../..', 'package.json'), 'utf8'),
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

const mfeSharedDeps = {
  // Angular core
  '@angular/common': { singleton: true, requiredVersion: angVer },
  '@angular/common/http': { singleton: true, requiredVersion: angVer },
  // '@angular/compiler' intentionally NOT shared — the JIT compiler is
  // never needed at runtime in AOT production builds. Sharing it would
  // load ~216 KB (80 % unused) on every page view.
  '@angular/core': { singleton: true, requiredVersion: angVer },
  '@angular/forms': { singleton: true, requiredVersion: angVer },
  '@angular/platform-browser': { singleton: true, requiredVersion: angVer },
  '@angular/platform-browser/animations': {
    singleton: true,
    requiredVersion: angVer,
  },
  '@angular/router': { singleton: true, requiredVersion: angVer },
  // Angular CDK sub-paths (all declaration-bearing sub-paths used by CDK/Material)
  '@angular/cdk/a11y': { singleton: true, requiredVersion: cdkMatVer },
  '@angular/cdk/bidi': { singleton: true, requiredVersion: cdkMatVer },
  '@angular/cdk/layout': { singleton: true, requiredVersion: cdkMatVer },
  '@angular/cdk/observers': { singleton: true, requiredVersion: cdkMatVer },
  '@angular/cdk/overlay': { singleton: true, requiredVersion: cdkMatVer },
  '@angular/cdk/portal': { singleton: true, requiredVersion: cdkMatVer },
  '@angular/cdk/scrolling': { singleton: true, requiredVersion: cdkMatVer },
  '@angular/cdk/text-field': { singleton: true, requiredVersion: cdkMatVer },
  // Angular Material sub-paths
  '@angular/material/badge': { singleton: true, requiredVersion: cdkMatVer },
  '@angular/material/bottom-sheet': {
    singleton: true,
    requiredVersion: cdkMatVer,
  },
  '@angular/material/button': { singleton: true, requiredVersion: cdkMatVer },
  '@angular/material/checkbox': { singleton: true, requiredVersion: cdkMatVer },
  '@angular/material/core': { singleton: true, requiredVersion: cdkMatVer },
  '@angular/material/form-field': {
    singleton: true,
    requiredVersion: cdkMatVer,
  },
  '@angular/material/divider': { singleton: true, requiredVersion: cdkMatVer },
  '@angular/material/icon': { singleton: true, requiredVersion: cdkMatVer },
  '@angular/material/input': { singleton: true, requiredVersion: cdkMatVer },
  '@angular/material/list': { singleton: true, requiredVersion: cdkMatVer },
  '@angular/material/paginator': {
    singleton: true,
    requiredVersion: cdkMatVer,
  },
  '@angular/material/progress-spinner': {
    singleton: true,
    requiredVersion: cdkMatVer,
  },
  '@angular/material/sidenav': { singleton: true, requiredVersion: cdkMatVer },
  '@angular/material/snack-bar': {
    singleton: true,
    requiredVersion: cdkMatVer,
  },
  '@angular/material/table': { singleton: true, requiredVersion: cdkMatVer },
  '@angular/material/toolbar': { singleton: true, requiredVersion: cdkMatVer },
  '@angular/material/tooltip': { singleton: true, requiredVersion: cdkMatVer },
  // NgRx - base signals shared (host provides, remote uses import:false).
  // @ngrx/signals/events is NOT shared - the federation plugin generates
  // buggy loadShare imports for sub-path modules. It's bundled directly.
  '@ngrx/signals': { singleton: true, requiredVersion: ngrxSignalsVer },
  // Utilities
  rxjs: { singleton: true, requiredVersion: rxjsVer },
  tslib: { singleton: true, requiredVersion: tslibVer },
};

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  return {
    root: import.meta.dirname,
    cacheDir: '../../node_modules/.vite',
    build: {
      outDir: '../../dist/apps/web-app/client',
      reportCompressedSize: true,
      target: ['chrome89'],
    },
    optimizeDeps: {
      include: ['front-matter'],
      // Workspace libs are source, not deps — exclude them from the dependency
      // scan so the esbuild scanner doesn't fail to resolve their @myorg/* paths
      // (vite's native tsconfigPaths resolution covers build/dev transforms, not
      // the optimizer scan).
      exclude: [
        '@myorg/auth',
        '@myorg/counter',
        '@myorg/home',
        '@myorg/login',
        '@myorg/shared',
        '@myorg/todo',
        '@myorg/weather-forecast',
      ],
    },
    plugins: [
      // @module-federation/vite crashes when server.watch is boolean false (Vite 8 + Nx default).
      // This pre-enforce plugin ensures server.watch is an object before federation's config hook.
      {
        name: 'normalize-server-watch',
        enforce: 'pre' as const,
        config: () => ({ server: { watch: {} } }),
      },
      mode !== 'test' &&
        federation({
          name: 'host',
          filename: 'remoteEntry.js',
          dts: false,
          remotes: {
            'counter-remote': {
              type: 'module',
              name: 'counter-remote',
              entry:
                process.env['COUNTER_REMOTE_ENTRY'] ??
                'http://localhost:4201/remoteEntry.js',
              entryGlobalName: 'counter-remote',
              shareScope: 'default',
            },
          },
          exposes: {},
          shared: mfeSharedDeps,
        }),

      analog({
        workspaceRoot,
        ssr: false,
        static: true,
        apiPrefix: '_analog',
        prerender: {
          routes: [],
        },
        content: {
          highlighter: 'shiki',
          markedOptions: {
            extensions: [recipeLinksExtension],
          },
          shikiOptions: {
            highlighter: {
              // cs/sql cover the recipe catalog's C#/SQL code blocks
              additionalLangs: [
                'bash',
                'shell',
                'yaml',
                'cs',
                'sql',
                'mermaid',
              ],
              skipLangs: ['mermaid'],
            },
          },
        },
        fileReplacements:
          process.env['NX_TASK_TARGET_CONFIGURATION'] === 'preview'
            ? [
                {
                  replace: 'apps/web-app/src/environments/environment.ts',
                  with: 'apps/web-app/src/environments/environment.preview.ts',
                },
              ]
            : [],
      }),
      // In test mode, use the fast-compile path so Angular components loaded
      // via MFE aliases (not in tsconfig.spec.json) are compiled with the
      // local single-pass AOT compiler, and non-Angular TS files are stripped
      // with OXC lang:'ts' — avoiding the NG0912/OXC JS-mode parse failures.
      angular({ fastCompile: mode === 'test' }),
      nitro(),

      VitePWA({
        registerType: 'prompt',
        injectRegister: null,
        devOptions: { enabled: false },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        },
        manifest: {
          name: 'Angular Cli Netcore NgRx Starter',
          short_name: 'Demo App',
          theme_color: '#fafafa',
          background_color: '#fafafa',
          display: 'standalone',
          scope: '/',
          start_url: '/',
          lang: 'en-US',
          orientation: 'portrait-primary',
          icons: [
            {
              src: 'assets/icons/icon-72x72.png',
              sizes: '72x72',
              type: 'image/png',
            },
            {
              src: 'assets/icons/icon-96x96.png',
              sizes: '96x96',
              type: 'image/png',
            },
            {
              src: 'assets/icons/icon-128x128.png',
              sizes: '128x128',
              type: 'image/png',
            },
            {
              src: 'assets/icons/icon-144x144.png',
              sizes: '144x144',
              type: 'image/png',
            },
            {
              src: 'assets/icons/icon-152x152.png',
              sizes: '152x152',
              type: 'image/png',
            },
            {
              src: 'assets/icons/icon-192x192.png',
              sizes: '192x192',
              type: 'image/png',
            },
            {
              src: 'assets/icons/icon-384x384.png',
              sizes: '384x384',
              type: 'image/png',
            },
            {
              src: 'assets/icons/icon-512x512.png',
              sizes: '512x512',
              type: 'image/png',
            },
          ],
        },
      }),
      nxReadySignal(),
    ],
    server: {
      proxy: {
        '/api': {
          target: 'http://localhost:60253',
          secure: false,
        },
      },
      fs: {
        allow: ['../../'],
      },
    },
    resolve: {
      tsconfigPaths: true,
      alias:
        mode === 'test'
          ? {
              // In tests, stub the MFE remote with the real counter routes from the workspace lib.
              'counter-remote/Routes': resolve(
                import.meta.dirname,
                'src/test-stubs/counter-remote-routes.ts',
              ),
            }
          : {},
    },
    test: {
      globals: true,
      environment: 'jsdom',
      setupFiles: ['src/test-setup.ts'],
      include: ['**/*.spec.ts'],
      reporters: ['default'],
    },
    define: {
      'import.meta.vitest': mode !== 'production',
    },
  };
});
