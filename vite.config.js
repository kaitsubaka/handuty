import { existsSync, readFileSync } from 'node:fs';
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
 * Gen 3 cannot send custom response headers for a static site, so the security policy that
 * customHttp.yml used to send goes into a meta tag (frame-ancestors and HSTS cannot).
 */
function contentSecurityPolicy(backendUrl) {
  const backend = backendUrl ? new URL(backendUrl).origin : '';
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    `connect-src 'self' ${backend}`.trim(),
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; ');
}

export default defineConfig(() => {
  const backend = backendConfig();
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
              content: contentSecurityPolicy(backend.url),
            },
            injectTo: 'head-prepend',
          },
        ],
      },
    ],
    define: {
      'import.meta.env.AMPLIFY_BACKEND_URL': JSON.stringify(backend.url),
      'import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY': JSON.stringify(backend.key),
    },
    server: { port: 3000 },
    test: {
      include: ['tests/**/*.test.{ts,js,jsx}'],
      env: { VITE_SIGN_UP_OPEN: 'true' },
    },
  };
});
