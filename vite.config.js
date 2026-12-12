import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const LOCAL_PUBLISHABLE_KEY = 'hpk_v1.local';

/**
 * Backend URL and publishable key. A Gen 3 deployment sets both variables while the app builds;
 * `aws amplifygen3 local run` writes the local endpoint to amplify.local.json.
 */
function backendConfig() {
  if (process.env.AMPLIFY_BACKEND_URL) {
    return {
      url: process.env.AMPLIFY_BACKEND_URL,
      key: process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? '',
    };
  }
  if (existsSync('amplify.local.json')) {
    const local = JSON.parse(readFileSync('amplify.local.json', 'utf8'));
    return { url: local.local?.endpoint ?? '', key: LOCAL_PUBLISHABLE_KEY };
  }
  return { url: '', key: '' };
}

/**
 * AppSync Events hosts of the realtime chat (SPECS D2), stored as build variables of each
 * Amplify environment by scripts/deploy-realtime.mjs. Unset, the chat polls.
 */
function realtimeConfig() {
  const host = (name) => (/^[a-z0-9.-]+$/.test(process.env[name] ?? '') ? process.env[name] : '');
  return {
    httpHost: host('HANDUTY_REALTIME_HTTP_HOST'),
    realtimeHost: host('HANDUTY_REALTIME_HOST'),
  };
}

/**
 * Gen 3 cannot send custom response headers for a static site, so the security policy that
 * customHttp.yml used to send goes into a meta tag (frame-ancestors and HSTS cannot).
 */
function contentSecurityPolicy(backendUrl, realtime) {
  const backend = backendUrl ? new URL(backendUrl).origin : '';
  const events = realtime.httpHost
    ? `https://${realtime.httpHost} wss://${realtime.realtimeHost}`
    : '';
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    `connect-src 'self' ${backend} ${events}`.trim(),
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; ');
}

export default defineConfig(({ mode }) => {
  const backend = backendConfig();
  const realtime = realtimeConfig();
  return {
    plugins: [
      react(),
      {
        name: 'handuty-csp',
        apply: 'build',
        transformIndexHtml: () => [
          {
            tag: 'meta',
            attrs: {
              'http-equiv': 'Content-Security-Policy',
              content: contentSecurityPolicy(backend.url, realtime),
            },
            injectTo: 'head-prepend',
          },
        ],
      },
    ],
    define: {
      'import.meta.env.AMPLIFY_BACKEND_URL': JSON.stringify(backend.url),
      'import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY': JSON.stringify(backend.key),
      // Left to import.meta.env under vitest, so tests can set them with vi.stubEnv.
      ...(mode === 'test'
        ? {}
        : {
            'import.meta.env.HANDUTY_REALTIME_HTTP_HOST': JSON.stringify(realtime.httpHost),
            'import.meta.env.HANDUTY_REALTIME_HOST': JSON.stringify(realtime.realtimeHost),
          }),
    },
    server: { port: 3000 },
    test: {
      include: ['tests/**/*.test.{ts,js,jsx}'],
      alias: {
        '@aws-appsync/utils': fileURLToPath(
          new URL('./tests/stubs/appsync-utils.js', import.meta.url),
        ),
      },
      env: { VITE_SIGN_UP_OPEN: 'true' },
    },
  };
});
