// AppSync Events handlers (APPSYNC_JS runtime) for the `inbox` channel namespace.
//
// Each signed-in user listens on `/inbox/<their user id>`. An event is only a "something changed
// in chat X" signal: the receiver reads the messages from the database under its own row-level
// security, so nothing private goes through AppSync and a forged event can only cause a re-read.
import { util } from '@aws-appsync/utils';

const MAX_CHAT_ID = 80;

/** The caller's user id: the `sub` claim of the Gen 3 JWT. */
function callerId(ctx) {
  const identity = ctx.identity || {};
  return identity.sub || (identity.claims && identity.claims.sub) || null;
}

/** Only the owner of an inbox may listen to it. */
export function onSubscribe(ctx) {
  const caller = callerId(ctx);
  if (!caller || ctx.info.channel.path !== '/inbox/' + caller) {
    util.unauthorized();
  }
}

/**
 * Any signed-in user may notify another one. The payload is reduced to a chat id, and `from` is
 * stamped here from the token, so the receiver knows who sent it without trusting the sender.
 */
export function onPublish(ctx) {
  const caller = callerId(ctx);
  if (!caller) {
    util.unauthorized();
  }
  return ctx.events
    .filter(
      (event) =>
        event.payload &&
        typeof event.payload.chatId === 'string' &&
        event.payload.chatId.length > 0 &&
        event.payload.chatId.length <= MAX_CHAT_ID,
    )
    .map((event) => ({
      id: event.id,
      payload: { type: 'message', chatId: event.payload.chatId, from: caller },
    }));
}
