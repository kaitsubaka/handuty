// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onPublish, onSubscribe } from '../infra/inbox-handlers.js';
import { realtimeTemplate } from '../infra/realtime-stack.mjs';
import { Unauthorized } from './stubs/appsync-utils.js';

vi.mock('../src/lib/backend', () => ({
  backend: () => ({
    auth: { getSession: async () => ({ data: { session: { access_token: 'jwt-1' } } }) },
  }),
}));

const ISSUER = 'https://branch-1--handuty.backend.amplify.app';
const ctx = (sub, path, events = []) => ({
  identity: sub ? { sub } : null,
  info: { channel: { path } },
  events,
});

describe('inbox handlers (AppSync)', () => {
  it('lets a user listen only to their own inbox', () => {
    expect(() => onSubscribe(ctx('u1', '/inbox/u1'))).not.toThrow();
    expect(() => onSubscribe(ctx('u1', '/inbox/u2'))).toThrow(Unauthorized);
    expect(() => onSubscribe(ctx('u1', '/inbox/u1/more'))).toThrow(Unauthorized);
    expect(() => onSubscribe(ctx(null, '/inbox/u1'))).toThrow(Unauthorized);
  });

  it('reads the user id from the claims when sub is not on the identity', () => {
    const context = {
      identity: { claims: { sub: 'u1' } },
      info: { channel: { path: '/inbox/u1' } },
    };
    expect(() => onSubscribe(context)).not.toThrow();
  });

  it('forwards only a chat id, with the sender stamped from the token', () => {
    const events = [
      { id: 'a', payload: { chatId: 'c1_w1', from: 'forged', content: 'secret' } },
      { id: 'b', payload: { nope: 1 } },
      { id: 'c', payload: { chatId: 'x'.repeat(81) } },
      { id: 'd', payload: null },
    ];
    expect(onPublish(ctx('c1', '/inbox/w1', events))).toEqual([
      { id: 'a', payload: { type: 'message', chatId: 'c1_w1', from: 'c1' } },
    ]);
  });

  it('refuses a publish without a user', () => {
    expect(() => onPublish(ctx(null, '/inbox/w1', []))).toThrow(Unauthorized);
  });
});

describe('realtime stack template', () => {
  const template = realtimeTemplate({ app: 'handuty', env: 'preview', issuer: ISSUER });
  const oidc = template.Resources.Api.Properties.EventConfig.AuthProviders[0].OpenIDConnectConfig;

  it('trusts exactly the environment backend as the OpenID Connect issuer', () => {
    expect(oidc.Issuer).toBe(ISSUER);
    const audience = new RegExp(oidc.ClientId);
    expect(audience.test(ISSUER)).toBe(true);
    expect(audience.test(`${ISSUER}.evil.example`)).toBe(false);
    expect(audience.test('https://branch-1--handutyxbackend.amplify.app')).toBe(false);
  });

  it('allows OpenID Connect only, for connecting, publishing and subscribing', () => {
    const config = template.Resources.Api.Properties.EventConfig;
    for (const modes of [
      config.ConnectionAuthModes,
      config.DefaultPublishAuthModes,
      config.DefaultSubscribeAuthModes,
    ]) {
      expect(modes).toEqual([{ AuthType: 'OPENID_CONNECT' }]);
    }
    expect(config.AuthProviders).toHaveLength(1);
  });

  it('ships the inbox handlers and exposes both hosts', () => {
    expect(template.Resources.Inbox.Properties.Name).toBe('inbox');
    expect(template.Resources.Inbox.Properties.CodeHandlers).toContain(
      'export function onSubscribe',
    );
    expect(Object.keys(template.Outputs)).toEqual(['HttpHost', 'RealtimeHost']);
  });

  it('refuses an issuer that is not an https origin', () => {
    expect(() => realtimeTemplate({ app: 'a', env: 'b', issuer: 'http://x' })).toThrow();
    expect(() => realtimeTemplate({ app: 'a', env: 'b', issuer: `${ISSUER}/` })).toThrow();
  });
});

class FakeSocket {
  static all = [];
  constructor(url, protocols) {
    this.url = url;
    this.protocols = protocols;
    this.sent = [];
    FakeSocket.all.push(this);
  }
  send(text) {
    this.sent.push(JSON.parse(text));
  }
  close() {
    this.closed = true;
    this.onclose?.();
  }
  receive(message) {
    this.onmessage({ data: JSON.stringify(message) });
  }
}

describe('realtime client', () => {
  let realtime;

  beforeEach(async () => {
    vi.useFakeTimers();
    FakeSocket.all = [];
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.stubEnv('HANDUTY_REALTIME_HTTP_HOST', 'api.example.com');
    vi.stubEnv('HANDUTY_REALTIME_HOST', 'rt.example.com');
    vi.resetModules();
    realtime = await import('../src/lib/realtime.js');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('reads events sent as one JSON string or as an array', () => {
    expect(realtime.eventsOf({ event: '{"chatId":"a"}' })).toEqual([{ chatId: 'a' }]);
    expect(realtime.eventsOf({ event: ['{"chatId":"a"}', '{"chatId":"b"}'] })).toEqual([
      { chatId: 'a' },
      { chatId: 'b' },
    ]);
  });

  it('subscribes to the user inbox with the session JWT and reports events', async () => {
    const onEvent = vi.fn();
    const onStatus = vi.fn();
    const stop = realtime.listenToInbox('u1', { onEvent, onStatus });
    await vi.waitFor(() => expect(FakeSocket.all).toHaveLength(1));
    const socket = FakeSocket.all[0];

    expect(socket.url).toBe('wss://rt.example.com/event/realtime');
    const header = JSON.parse(
      atob(socket.protocols[1].slice('header-'.length).replace(/-/g, '+').replace(/_/g, '/')),
    );
    expect(header).toEqual({ host: 'api.example.com', Authorization: 'jwt-1' });

    socket.onopen();
    socket.receive({ type: 'connection_ack', connectionTimeoutMs: 300000 });
    expect(socket.sent.at(-1)).toEqual({
      type: 'subscribe',
      id: 'inbox',
      channel: '/inbox/u1',
      authorization: { host: 'api.example.com', Authorization: 'jwt-1' },
    });
    socket.receive({ type: 'subscribe_success', id: 'inbox' });
    expect(onStatus).toHaveBeenLastCalledWith('live');

    socket.receive({
      type: 'data',
      id: 'inbox',
      event: '{"type":"message","chatId":"c1_u1","from":"c1"}',
    });
    expect(onEvent).toHaveBeenCalledWith({ type: 'message', chatId: 'c1_u1', from: 'c1' });

    stop();
    expect(socket.closed).toBe(true);
  });

  it('reconnects after the connection drops, and closes when AppSync goes silent', async () => {
    const onStatus = vi.fn();
    const stop = realtime.listenToInbox('u1', { onEvent: vi.fn(), onStatus });
    await vi.waitFor(() => expect(FakeSocket.all).toHaveLength(1));
    const first = FakeSocket.all[0];
    first.onopen();
    first.receive({ type: 'connection_ack', connectionTimeoutMs: 1000 });

    await vi.advanceTimersByTimeAsync(1001);
    expect(first.closed).toBe(true);
    expect(onStatus).toHaveBeenLastCalledWith('off');

    await vi.advanceTimersByTimeAsync(1000);
    expect(FakeSocket.all).toHaveLength(2);
    stop();
  });

  it('notifies the other participant with only the chat id', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    await realtime.notifyInbox('w1', 'c1_w1');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.example.com/event');
    expect(init.headers.Authorization).toBe('jwt-1');
    expect(JSON.parse(init.body)).toEqual({ channel: '/inbox/w1', events: ['{"chatId":"c1_w1"}'] });
  });
});
