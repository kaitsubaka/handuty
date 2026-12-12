// Stand-in for the APPSYNC_JS runtime's `util`, so the inbox handlers run under vitest.
export class Unauthorized extends Error {}

export const util = {
  unauthorized() {
    throw new Unauthorized('Unauthorized');
  },
  error(message) {
    throw new Error(message);
  },
};
