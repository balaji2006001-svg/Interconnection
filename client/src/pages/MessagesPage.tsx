import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  MessageCircle,
  Search,
  Send,
  Trash2,
} from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { Avatar } from '../components/Avatar';
import { EmptyState } from '../components/EmptyState';
import { ListSkeleton } from '../components/LoadingSpinner';
import { useAuth } from '../contexts/AuthContext';
import { useSocket } from '../contexts/SocketContext';
import { useToast } from '../contexts/ToastContext';
import { api } from '../services/api';
import { ConversationSummary, DirectMessage } from '../types';
import { formatRelativeTime } from '../utils/format';

export function MessagesPage() {
  const { userId } = useParams();
  const activePeerId = userId ? Number(userId) : null;
  const navigate = useNavigate();
  const { user: currentUser } = useAuth();
  const { socket, onlineUserIds, setUnreadMessages, refreshCounts } = useSocket();
  const { showToast } = useToast();

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [loadingList, setLoadingList] = useState(true);

  const [activePeer, setActivePeer] = useState<{
    id: number;
    full_name: string;
    username: string;
    profile_image: string | null;
    is_online: boolean;
    last_active_at: string | null;
  } | null>(null);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingThread, setLoadingThread] = useState(false);
  const [threadError, setThreadError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  const loadConversations = useCallback(async (silent = false) => {
    if (!silent) setLoadingList(true);
    try {
      const res = await api.getConversations();
      setConversations(res.conversations);
      setUnreadMessages(res.unreadCount);
    } catch {
      if (!silent) showToast('Could not load conversations.', 'error');
    } finally {
      if (!silent) setLoadingList(false);
    }
  }, [setUnreadMessages, showToast]);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    if (!activePeerId || !Number.isInteger(activePeerId)) {
      setActivePeer(null);
      setMessages([]);
      setThreadError(null);
      return;
    }

    setLoadingThread(true);
    setThreadError(null);
    api
      .getConversationThread(activePeerId, { limit: 40 })
      .then((res) => {
        setActivePeer(res.peer);
        setMessages(res.messages);
        setHasMore(res.hasMore);
        setUnreadMessages(res.unreadCount);
        setConversations((prev) =>
          prev.map((c) => (c.peer.id === activePeerId ? { ...c, unread_count: 0 } : c))
        );
        window.setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'auto' }), 40);
      })
      .catch((err) => {
        setThreadError(
          err instanceof Error ? err.message : 'Unable to open this conversation.'
        );
      })
      .finally(() => setLoadingThread(false));
  }, [activePeerId, setUnreadMessages]);

  useEffect(() => {
    if (!socket || !currentUser) return;

    const onDmNew = (payload: { message?: DirectMessage }) => {
      const msg = payload?.message;
      if (!msg) return;

      const peerId = msg.sender_id === currentUser.id ? msg.recipient_id : msg.sender_id;

      if (activePeerId && peerId === activePeerId) {
        setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
        window.setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 30);
        if (msg.sender_id === activePeerId) {
          socket.emit('dm_seen', { peerId: activePeerId });
          void refreshCounts();
        }
      }

      void loadConversations(true);
    };

    const onDmSeen = (payload: { peerId: number; messageIds: number[]; readAt: string }) => {
      if (activePeerId && payload.peerId === activePeerId) {
        const idSet = new Set(payload.messageIds);
        setMessages((prev) =>
          prev.map((m) => (idSet.has(m.id) ? { ...m, read_at: payload.readAt } : m))
        );
      }
    };

    const onDmDeleted = (payload: { messageId: number }) => {
      setMessages((prev) => prev.filter((m) => m.id !== payload.messageId));
      void loadConversations(true);
    };

    socket.on('dm_new', onDmNew);
    socket.on('dm_seen', onDmSeen);
    socket.on('dm_deleted', onDmDeleted);

    return () => {
      socket.off('dm_new', onDmNew);
      socket.off('dm_seen', onDmSeen);
      socket.off('dm_deleted', onDmDeleted);
    };
  }, [socket, currentUser, activePeerId, loadConversations, refreshCounts]);

  const handleLoadOlder = async () => {
    if (!activePeerId || messages.length === 0) return;
    try {
      const res = await api.getConversationThread(activePeerId, {
        beforeId: messages[0].id,
        limit: 40,
      });
      setMessages((prev) => [...res.messages, ...prev]);
      setHasMore(res.hasMore);
    } catch {
      showToast('Failed to load older messages.', 'error');
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!activePeerId || !draft.trim() || sending) return;

    const text = draft.trim();
    if (text.length > 2000) {
      showToast('Message cannot exceed 2000 characters.', 'error');
      return;
    }

    setSending(true);
    try {
      const res = await api.sendDirectMessage(activePeerId, text);
      setDraft('');
      setMessages((prev) =>
        prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
      );
      window.setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 30);
      void loadConversations(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to send message.', 'error');
    } finally {
      setSending(false);
    }
  };

  const handleDeleteMessage = async (msgId: number) => {
    try {
      await api.deleteDirectMessage(msgId);
      setMessages((prev) => prev.filter((m) => m.id !== msgId));
      void loadConversations(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete message.', 'error');
    }
  };

  const peerIsOnline = activePeer
    ? activePeer.is_online || onlineUserIds.has(activePeer.id)
    : false;

  return (
    <AppLayout>
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-3xl shadow-sm overflow-hidden grid md:grid-cols-12 min-h-[72vh]">
        {/* Conversation List */}
        <section
          className={`md:col-span-5 border-r border-slate-200/80 dark:border-slate-800 flex flex-col ${
            activePeerId ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <h1 className="text-base font-bold">Messages</h1>
            <Link
              to="/search"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-[#1F7A7A] dark:text-teal-300 hover:bg-[#1F7A7A]/10"
            >
              <Search className="w-3.5 h-3.5" />
              Find people
            </Link>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {loadingList ? (
              <div className="p-2">
                <ListSkeleton rows={4} />
              </div>
            ) : conversations.length === 0 ? (
              <div className="p-6 text-center">
                <EmptyState
                  title="No messages yet"
                  description="Open any connection's profile and tap Message to start a private chat."
                />
              </div>
            ) : (
              conversations.map((conv) => {
                const isActive = activePeerId === conv.peer.id;
                const convOnline = conv.peer.is_online || onlineUserIds.has(conv.peer.id);
                return (
                  <button
                    key={conv.peer.id}
                    type="button"
                    onClick={() => navigate(`/messages/${conv.peer.id}`)}
                    className={`w-full text-left p-3 rounded-2xl flex items-center gap-3 transition-colors min-h-[60px] ${
                      isActive
                        ? 'bg-[#1F7A7A]/10 border border-[#1F7A7A]/25'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <Avatar
                      name={conv.peer.full_name}
                      src={conv.peer.profile_image}
                      size="md"
                      isOnline={convOnline ? true : undefined}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold truncate">{conv.peer.full_name}</p>
                        <span className="text-[11px] text-slate-400 shrink-0">
                          {formatRelativeTime(conv.last_message.created_at)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {conv.last_message.sender_id === currentUser?.id ? 'You: ' : ''}
                          {conv.last_message.content}
                        </p>
                        {conv.unread_count > 0 && (
                          <span className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-[#1F7A7A] text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                            {conv.unread_count}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Active Chat Thread */}
        <section
          className={`md:col-span-7 flex flex-col h-[74vh] md:h-[76vh] ${
            activePeerId ? 'flex' : 'hidden md:flex'
          }`}
        >
          {!activePeerId ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-slate-400 space-y-2">
              <MessageCircle className="w-10 h-10 text-[#1F7A7A]/60" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                Your direct messages
              </p>
              <p className="text-xs max-w-xs">
                Select a conversation or message an accepted connection from their profile.
              </p>
            </div>
          ) : loadingThread ? (
            <div className="p-4 flex-1">
              <ListSkeleton rows={4} />
            </div>
          ) : threadError ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-3">
              <p className="text-sm font-medium text-rose-600 dark:text-rose-400">{threadError}</p>
              <button
                type="button"
                onClick={() => navigate('/messages')}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800"
              >
                Back to Messages
              </button>
            </div>
          ) : (
            <>
              {/* Thread Header */}
              <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => navigate('/messages')}
                  className="md:hidden min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-label="Back to conversations"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                {activePeer && (
                  <Link to={`/users/${activePeer.id}`} className="flex items-center gap-3 min-w-0 flex-1">
                    <Avatar
                      name={activePeer.full_name}
                      src={activePeer.profile_image}
                      size="sm"
                      isOnline={peerIsOnline ? true : undefined}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">{activePeer.full_name}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {peerIsOnline
                          ? 'Online'
                          : activePeer.last_active_at
                            ? `Active ${formatRelativeTime(activePeer.last_active_at)}`
                            : `@${activePeer.username}`}
                      </p>
                    </div>
                  </Link>
                )}
              </div>

              {/* Messages Feed */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/50 dark:bg-slate-950/40">
                {hasMore && (
                  <button
                    type="button"
                    onClick={handleLoadOlder}
                    className="w-full py-1.5 text-xs font-semibold text-[#1F7A7A] dark:text-teal-300 hover:underline"
                  >
                    Load older messages
                  </button>
                )}

                {messages.length === 0 ? (
                  <p className="text-center text-xs text-slate-400 py-10">
                    Say hi to start the conversation.
                  </p>
                ) : (
                  messages.map((msg) => {
                    const isMine = msg.sender_id === currentUser?.id;
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`group max-w-[82%] rounded-2xl px-3.5 py-2 text-sm leading-relaxed break-words whitespace-pre-wrap relative ${
                            isMine
                              ? 'bg-[#1F7A7A] text-white rounded-br-sm'
                              : 'bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-bl-sm'
                          }`}
                        >
                          {msg.content}
                          {isMine && (
                            <button
                              type="button"
                              onClick={() => handleDeleteMessage(msg.id)}
                              className="opacity-0 group-hover:opacity-100 focus:opacity-100 ml-2 inline-flex align-middle text-white/75 hover:text-white transition-opacity"
                              aria-label="Delete message"
                              title="Delete message"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        <div className="flex items-center gap-1 mt-1 px-1 text-[10px] text-slate-400">
                          <span>{formatRelativeTime(msg.created_at)}</span>
                          {isMine &&
                            (msg.read_at ? (
                              <CheckCheck className="w-3.5 h-3.5 text-[#1F7A7A] dark:text-teal-400" />
                            ) : (
                              <Check className="w-3 h-3" />
                            ))}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={bottomRef} />
              </div>

              {/* Message Composer */}
              <form
                onSubmit={handleSend}
                className="p-3 pb-safe border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-2"
              >
                <input
                  type="text"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSend();
                    }
                  }}
                  maxLength={2000}
                  placeholder="Message..."
                  className="flex-1 min-h-[44px] rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F7A7A]"
                />
                <button
                  type="submit"
                  disabled={!draft.trim() || sending}
                  className="min-w-[44px] min-h-[44px] rounded-2xl bg-[#1F7A7A] hover:bg-[#196565] text-white flex items-center justify-center disabled:opacity-50 active:scale-95 transition-all"
                  aria-label="Send message"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </>
          )}
        </section>
      </div>
    </AppLayout>
  );
}
