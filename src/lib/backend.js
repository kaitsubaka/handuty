import { createClient } from '@aws-amplifygen3/backend-client-js';

let client;

/**
 * The Gen 3 client: `auth` (Better Auth) and the PostgREST data API. Created on first use, so
 * modules that import it load without a backend URL (tests, a build without a backend).
 * The URL and key are inlined by vite.config.js.
 */
export function backend() {
  if (!client) {
    const url = import.meta.env.AMPLIFY_BACKEND_URL;
    if (!url) {
      throw new Error('[backend] AMPLIFY_BACKEND_URL was not set when the app was built');
    }
    client = createClient(url, import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY);
  }
  return client;
}
