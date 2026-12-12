import { backend } from './backend';

/**
 * Chat notifications through AppSync Events (SPECS D2). Each user listens on
 * `/inbox/<user id>`; a sender posts `{ chatId }` to the other participant's inbox after the
 * message is saved, and the receiver reads the messages from the database. AppSync trusts the
 * Gen 3 backend's JWT (OpenID Connect), so there is no second sign-in.
 *
 * Without the two hosts (local backend, tests) `realtimeAvailable` is false and the chat polls.
 */
const HTTP_HOST = import.meta.env.HANDUTY_REALTIME_HTTP_HOST;
const REALTIME_HOST = import.meta.env.HANDUTY_REALTIME_HOST;
const PROTOCOL = 'aws-appsync-event-ws';
const DEFAULT_TIMEOUT_MS = 300_000;
const MAX_RETRY_MS = 30_000;

export const realtimeAvailable = Boolean(HTTP_HOST && REALTIME_HOST);

const inbox = (userId) => `/inbox/${userId}`;

async function accessToken() {
  const { data } = await backend().auth.getSession();
  const token = data?.session?.access_token;
  if (!token) {
    throw new Error('[realtime] no signed-in session');
  }
  return token;
}

function authorization(token) {
  return { host: HTTP_HOST, Authorization: token };
}

function base64url(text) {
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** A `data` message's events: AppSync sends one JSON string, or an array of them. */
export function eventsOf(message) {
  const raw = Array.isArray(message.event) ? message.event : [message.event];
  return raw.map((event) => (typeof event === 'string' ? JSON.parse(event) : event));
}

/**
 * Listens on the signed-in user's inbox until `stop()` is called. `onStatus('live')` fires on
 * every (re)subscription, when the caller should re-read what it may have missed;
 * `onStatus('off')` when the connection drops (it reconnects with backoff).
 */
export function listenToInbox(userId, { onEvent, onStatus }) {
  let socket = null;
  let stopped = false;
  let retries = 0;
  let retryTimer = null;
  let silenceTimer = null;

  function watchSilence(ms) {
    clearTimeout(silenceTimer);
    silenceTimer = setTimeout(() => socket?.close(), ms);
  }

  function scheduleReconnect() {
    if (stopped || retryTimer) {
      return;
    }
    const delay = Math.min(MAX_RETRY_MS, 1000 * 2 ** retries);
    retries += 1;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      connect();
    }, delay);
  }

  async function connect() {
    if (stopped || socket) {
      return;
    }
    let token;
    try {
      token = await accessToken();
    } catch (error) {
      console.warn('[realtime] could not read the session', error);
      scheduleReconnect();
      return;
    }
    if (stopped) {
      return;
    }
    const header = `header-${base64url(JSON.stringify(authorization(token)))}`;
    const ws = new WebSocket(`wss://${REALTIME_HOST}/event/realtime`, [PROTOCOL, header]);
    socket = ws;
    let timeoutMs = DEFAULT_TIMEOUT_MS;

    ws.onopen = () => ws.send(JSON.stringify({ type: 'connection_init' }));
    ws.onmessage = (frame) => {
      const message = JSON.parse(frame.data);
      switch (message.type) {
        case 'connection_ack':
          timeoutMs = message.connectionTimeoutMs ?? DEFAULT_TIMEOUT_MS;
          watchSilence(timeoutMs);
          ws.send(
            JSON.stringify({
              type: 'subscribe',
              id: 'inbox',
              channel: inbox(userId),
              authorization: authorization(token),
            }),
          );
          break;
        case 'ka':
          watchSilence(timeoutMs);
          break;
        case 'subscribe_success':
          retries = 0;
          onStatus('live');
          break;
        case 'data':
          for (const event of eventsOf(message)) {
            onEvent(event);
          }
          break;
        case 'subscribe_error':
        case 'connection_error':
        case 'error':
          console.warn('[realtime] refused', message);
          ws.close();
          break;
        default:
          break;
      }
    };
    ws.onclose = () => {
      clearTimeout(silenceTimer);
      if (socket === ws) {
        socket = null;
      }
      if (!stopped) {
        onStatus('off');
        scheduleReconnect();
      }
    };
  }

  function wake() {
    if (document.visibilityState === 'visible' && !socket) {
      clearTimeout(retryTimer);
      retryTimer = null;
      connect();
    }
  }

  document.addEventListener('visibilitychange', wake);
  window.addEventListener('online', wake);
  connect();

  return function stop() {
    stopped = true;
    clearTimeout(retryTimer);
    clearTimeout(silenceTimer);
    document.removeEventListener('visibilitychange', wake);
    window.removeEventListener('online', wake);
    socket?.close();
    socket = null;
  };
}

/**
 * Tells `userId` that chat `chatId` changed. Best effort: if it fails, the receiver still sees
 * the message on its next re-read (reconnect, tab shown, or opening the chat).
 */
export async function notifyInbox(userId, chatId) {
  if (!realtimeAvailable) {
    return;
  }
  try {
    const response = await fetch(`https://${HTTP_HOST}/event`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', Authorization: await accessToken() },
      body: JSON.stringify({ channel: inbox(userId), events: [JSON.stringify({ chatId })] }),
    });
    if (!response.ok) {
      console.warn('[realtime] notification refused', response.status);
    }
  } catch (error) {
    console.warn('[realtime] could not notify', error);
  }
}
