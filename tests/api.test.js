import { describe, expect, it } from 'vitest';
import { ApiError, camelize, errorMessageId, unwrap } from '../src/lib/api';
import es from '../src/locales/es.json';
import en from '../src/locales/en.json';

describe('errorMessageId', () => {
  it('maps a business rule error to its message', () => {
    const error = new ApiError([{ message: 'HANDUTY:SLOT_TAKEN' }]);
    expect(errorMessageId(error)).toBe('error.SLOT_TAKEN');
  });

  it('maps auth error codes', () => {
    expect(errorMessageId({ code: 'invalid_credentials' })).toBe('error.WRONG_CREDENTIALS');
    expect(errorMessageId({ code: 'user_already_exists' })).toBe('error.EMAIL_TAKEN');
  });

  it('falls back to a generic message', () => {
    expect(errorMessageId(new Error('boom'))).toBe('error.INTERNAL');
  });
});

describe('unwrap', () => {
  it('returns camelCase data or throws the error', () => {
    expect(unwrap({ data: { id: 1, worker_id: 'w' } })).toEqual({ id: 1, workerId: 'w' });
    expect(() => unwrap({ data: null, error: { message: 'HANDUTY:FORBIDDEN' } })).toThrow(ApiError);
  });
});

describe('camelize', () => {
  it('converts snake_case keys of nested objects and arrays', () => {
    expect(camelize([{ start_at: 'a', inner: { last_message_at: null } }, 5, null])).toEqual([
      { startAt: 'a', inner: { lastMessageAt: null } },
      5,
      null,
    ]);
  });

  it('keeps values untouched', () => {
    expect(camelize({ content: 'a_b' })).toEqual({ content: 'a_b' });
  });
});

describe('locales', () => {
  it('have the same keys in Spanish and English', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(es).sort());
  });

  it('translate every rule code the backend can send', async () => {
    const { readdir, readFile } = await import('node:fs/promises');
    const files = (await readdir('migrations')).filter((file) => file.endsWith('.sql'));
    const sources = await Promise.all(files.map((file) => readFile(`migrations/${file}`, 'utf8')));
    const codes = new Set(
      sources.flatMap((source) =>
        [...source.matchAll(/private\.fail\('([A-Z][A-Z_]+)'\)/g)].map((match) => match[1]),
      ),
    );
    expect(codes.size).toBeGreaterThan(0);
    for (const code of codes) {
      expect(es, code).toHaveProperty([`error.${code}`]);
    }
  });
});
