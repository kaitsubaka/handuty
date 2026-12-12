const RULE_PREFIX = 'HANDUTY:';

/** Better Auth error codes (as the Gen 3 SDK reports them) → message ids in `src/locales`. */
const AUTH_ERRORS = {
  invalid_credentials: 'error.WRONG_CREDENTIALS',
  INVALID_EMAIL_OR_PASSWORD: 'error.WRONG_CREDENTIALS',
  user_not_found: 'error.WRONG_CREDENTIALS',
  user_already_exists: 'error.EMAIL_TAKEN',
  email_exists: 'error.EMAIL_TAKEN',
  weak_password: 'VerPass',
  over_request_rate_limit: 'error.TOO_MANY_ATTEMPTS',
  over_email_send_rate_limit: 'error.TOO_MANY_ATTEMPTS',
  THROTTLED: 'error.TOO_MANY_ATTEMPTS',
};

/** A failed data API call, or a failed auth call. `errors` keeps what the backend said. */
export class ApiError extends Error {
  constructor(errors) {
    super(errors.map((error) => error.message).join('; '));
    this.name = 'ApiError';
    this.errors = errors;
  }
}

function camelKey(key) {
  return key.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
}

/** Postgres rows use snake_case columns; the UI uses camelCase fields. */
export function camelize(value) {
  if (Array.isArray(value)) {
    return value.map(camelize);
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [camelKey(key), camelize(item)]),
    );
  }
  return value;
}

/** Data of a data API or auth result (`{ data, error }`), or throws an `ApiError`. */
export function unwrap({ data, error }) {
  if (error) {
    throw new ApiError([error]);
  }
  return camelize(data);
}

export async function run(request) {
  return unwrap(await request);
}

/** Message id (see `src/locales`) that explains `error` to the user. */
export function errorMessageId(error) {
  const details = error instanceof ApiError ? error.errors : [error];
  const rule = details.map((item) => item?.message).find((m) => m?.startsWith(RULE_PREFIX));
  if (rule) {
    return `error.${rule.slice(RULE_PREFIX.length)}`;
  }
  const known = details.map((item) => AUTH_ERRORS[item?.code]).find(Boolean);
  if (known) {
    return known;
  }
  return globalThis.navigator?.onLine === false ? 'serverProblem' : 'error.INTERNAL';
}
