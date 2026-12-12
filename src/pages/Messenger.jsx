import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FormattedMessage, useIntl } from 'react-intl';
import AppLayout from '../components/AppLayout';
import ChatMessage from '../components/ChatMessage';
import Conversation from '../components/Conversation';
import EmptyState from '../components/EmptyState';
import Loading from '../components/Loading';
import MessageModal from '../components/MessageModal';
import { ROLES } from '../constants/roles';
import { useSession } from '../context/Session';
import { errorMessageId } from '../lib/api';
import { messagesOf, myChats, sendMessage } from '../lib/data';
import { listenToInbox, notifyInbox, realtimeAvailable } from '../lib/realtime';
import './Messenger.css';

const MAX_LENGTH = 1000;
// Polling is the fallback when realtime is not configured or its connection is down.
const MESSAGES_POLL_MS = 4000;
const CHATS_POLL_MS = 15_000;
// A message's `sent_at` is when its transaction started, so one can commit after a newer one was
// already read: every re-read reaches this far back and duplicates are dropped by id.
const OVERLAP_MS = 30_000;

const bySentAt = (a, b) => a.sentAt.localeCompare(b.sentAt) || a.id.localeCompare(b.id);

function appendUnique(messages, message) {
  return messages.some((item) => item.id === message.id)
    ? messages
    : [...messages, message].sort(bySentAt);
}

function since(sentAt) {
  return sentAt ? new Date(Date.parse(sentAt) - OVERLAP_MS).toISOString() : undefined;
}

function withMessage(thread, message) {
  return thread.chatId === message.chatId
    ? { ...thread, messages: appendUnique(thread.messages, message) }
    : thread;
}

function withActivity(chats, chatId, message) {
  const updated = chats.map((chat) =>
    chat.id === chatId
      ? { ...chat, lastMessage: message.content, lastMessageAt: message.sentAt }
      : chat,
  );
  return updated.sort((a, b) => (b.lastMessageAt ?? '').localeCompare(a.lastMessageAt ?? ''));
}

export default function Messenger() {
  const intl = useIntl();
  const session = useSession();
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('chat');
  const [chats, setChats] = useState(null);
  const [thread, setThread] = useState({ chatId: null, messages: [] });
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [errorId, setErrorId] = useState(null);
  const [live, setLive] = useState(false);
  const reloadThread = useRef(null);
  const bottom = useRef(null);
  const selected = chats?.find((chat) => chat.id === selectedId) ?? null;
  const openChatId = selected?.id;
  const messages = thread.chatId === openChatId ? thread.messages : [];

  useEffect(() => {
    myChats(session)
      .then(setChats)
      .catch((error) => {
        console.error('[messages] could not load chats', error);
        setChats([]);
        setErrorId('serverProblem');
      });
  }, [session]);

  function refreshChats() {
    return myChats(session)
      .then(setChats)
      .catch((error) => console.warn('[messages] could not refresh chats', error));
  }

  useEffect(() => {
    if (!openChatId) {
      return undefined;
    }
    let active = true;
    let last = null;

    function receive(received) {
      if (!active || received.length === 0) {
        return;
      }
      const newest = received.reduce((a, b) => (bySentAt(a, b) >= 0 ? a : b));
      last = !last || newest.sentAt > last ? newest.sentAt : last;
      setThread((current) => {
        const base = current.chatId === openChatId ? current : { chatId: openChatId, messages: [] };
        return received.reduce(withMessage, base);
      });
      setChats((current) => withActivity(current, openChatId, newest));
    }

    async function fetchNew() {
      if (document.visibilityState === 'hidden') {
        return;
      }
      try {
        receive(await messagesOf(openChatId, since(last)));
      } catch (error) {
        console.warn('[messages] could not fetch new messages', error);
      }
    }

    reloadThread.current = { chatId: openChatId, fetchNew };
    fetchNew();
    const timer = live ? null : setInterval(fetchNew, MESSAGES_POLL_MS);
    document.addEventListener('visibilitychange', fetchNew);
    return () => {
      active = false;
      reloadThread.current = null;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', fetchNew);
    };
  }, [openChatId, live]);

  useEffect(() => {
    if (live) {
      return undefined;
    }
    const timer = setInterval(() => {
      if (document.visibilityState !== 'hidden') {
        refreshChats();
      }
    }, CHATS_POLL_MS);
    return () => clearInterval(timer);
    // refreshChats only reads `session`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, live]);

  useEffect(() => {
    if (!realtimeAvailable) {
      return undefined;
    }
    return listenToInbox(session.userId, {
      onStatus: (status) => {
        setLive(status === 'live');
        if (status === 'live') {
          refreshChats();
        }
      },
      onEvent: (event) => {
        refreshChats();
        if (event.chatId === reloadThread.current?.chatId) {
          reloadThread.current.fetchNew();
        }
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.userId]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: 'smooth' });
  }, [thread]);

  async function handleSend(event) {
    event.preventDefault();
    const content = draft.trim();
    if (!content || !selected) {
      return;
    }
    setSending(true);
    try {
      const message = await sendMessage(selected.id, content);
      setThread((current) => withMessage(current, message));
      setChats((current) => withActivity(current, selected.id, message));
      setDraft('');
      notifyInbox(
        selected.clientId === session.userId ? selected.workerId : selected.clientId,
        selected.id,
      );
    } catch (error) {
      setErrorId(errorMessageId(error));
    } finally {
      setSending(false);
    }
  }

  if (chats === null) {
    return (
      <AppLayout>
        <div className="messenger">
          <Loading />
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="messenger">
        {chats.length === 0 ? (
          <EmptyState
            messageId={session.profile.role === ROLES.CLIENT ? 'NoChatsClient' : 'NoChatsWorker'}
          />
        ) : (
          <div className="chatPrincipal">
            <div className="chatMenu">
              <div className="chatMenuWrapper">
                {chats.map((chat) => (
                  <Conversation
                    key={chat.id}
                    chat={chat}
                    viewerRole={session.profile.role}
                    selected={chat.id === selectedId}
                    onSelect={() => setParams({ chat: chat.id })}
                  />
                ))}
              </div>
            </div>
            <div className="chatBox">
              <div className="chatBoxWrapper">
                {selected ? (
                  <>
                    <div className="chatBoxTop" aria-live="polite">
                      {messages.map((message) => (
                        <ChatMessage
                          key={message.id}
                          message={message}
                          own={message.senderId === session.userId}
                          senderIsWorker={message.senderId === selected.workerId}
                        />
                      ))}
                      <div ref={bottom} />
                    </div>
                    <form className="chatBoxBottom" onSubmit={handleSend}>
                      <textarea
                        className="chatMessageInput"
                        aria-label={intl.formatMessage({ id: 'WriteMessage' })}
                        placeholder={intl.formatMessage({ id: 'WriteMessage' })}
                        maxLength={MAX_LENGTH}
                        value={draft}
                        onChange={(event) => setDraft(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' && !event.shiftKey) {
                            handleSend(event);
                          }
                        }}
                      />
                      <button
                        type="submit"
                        className="chatSubmitButton"
                        disabled={sending || !draft.trim()}
                      >
                        <FormattedMessage id="Send" />
                      </button>
                    </form>
                  </>
                ) : (
                  <EmptyState messageId="SelectChat" />
                )}
              </div>
            </div>
          </div>
        )}
      </div>
      <MessageModal messageId={errorId} onClose={() => setErrorId(null)} />
    </AppLayout>
  );
}
