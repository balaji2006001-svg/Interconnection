import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  Copy,
  Globe,
  ImagePlus,
  KeyRound,
  Lock,
  LogOut,
  Send,
  Trash2,
  UserMinus,
  Users as UsersIcon,
  X,
} from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { Avatar } from '../components/Avatar';
import { EmptyState } from '../components/EmptyState';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { useAuth } from '../contexts/AuthContext';
import { useSocket } from '../contexts/SocketContext';
import { useToast } from '../contexts/ToastContext';
import { api } from '../services/api';
import { Channel, ChannelInvite, ChannelMember, ChannelMessage } from '../types';
import { copyToClipboard, formatRelativeTime } from '../utils/format';

const ALLOWED_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];

export function ChannelDetailPage() {
  const { id } = useParams();
  const channelId = Number(id);
  const navigate = useNavigate();
  const { user } = useAuth();
  const { socket, connected, onlineUserIds } = useSocket();
  const { showToast } = useToast();

  const [channel, setChannel] = useState<Channel | null>(null);
  const [members, setMembers] = useState<ChannelMember[]>([]);
  const [messages, setMessages] = useState<ChannelMessage[]>([]);
  const [invites, setInvites] = useState<ChannelInvite[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const [showMembersPanel, setShowMembersPanel] = useState(false);
  const [showInvitesPanel, setShowInvitesPanel] = useState(false);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  // Message composer
  const [text, setText] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const loadChannel = useCallback(
    async (silent = false) => {
      if (!channelId || !Number.isInteger(channelId)) {
        setNotFound(true);
        setLoading(false);
        return;
      }

      if (!silent) setLoading(true);
      try {
        const res = await api.getChannel(channelId);
        setChannel(res.channel);
        setMembers(res.members);
        setMessages((prev) =>
          prev.length === res.messages.length &&
          JSON.stringify(prev) === JSON.stringify(res.messages)
            ? prev
            : res.messages
        );
        setInvites(res.invites);
        setNotFound(false);
      } catch {
        setChannel(null);
        setNotFound(true);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [channelId]
  );

  useEffect(() => {
    loadChannel(false);
  }, [loadChannel]);

  // Socket room subscription + real-time listeners
  useEffect(() => {
    if (!socket || !channelId || notFound) return;

    socket.emit('join_channel', { channelId });

    const onMessage = (payload: { channelId: number; message: ChannelMessage }) => {
      if (payload.channelId !== channelId) return;
      setMessages((prev) => {
        if (prev.some((m) => m.id === payload.message.id)) return prev;
        return [...prev, payload.message];
      });
    };

    const onMessageDeleted = (payload: { channelId: number; messageId: number }) => {
      if (payload.channelId !== channelId) return;
      setMessages((prev) => prev.filter((m) => m.id !== payload.messageId));
    };

    const onMembersUpdated = (payload: { channelId: number; members: ChannelMember[] }) => {
      if (payload.channelId !== channelId) return;
      setMembers(payload.members);
      setChannel((prev) =>
        prev ? { ...prev, members_count: payload.members.length } : prev
      );
    };

    const onChannelUpdated = (payload: { channel: Channel }) => {
      if (payload.channel?.id === channelId) {
        setChannel(payload.channel);
      }
    };

    const onRemovedOrDeleted = (payload: { channelId: number }) => {
      if (payload.channelId === channelId) {
        showToast('You no longer have access to this channel.', 'info');
        navigate('/channels');
      }
    };

    const onReconnect = () => {
      socket.emit('join_channel', { channelId });
      loadChannel(true);
    };

    socket.on('connect', onReconnect);
    socket.on('channel_message', onMessage);
    socket.on('channel_message_deleted', onMessageDeleted);
    socket.on('channel_members_updated', onMembersUpdated);
    socket.on('channel_updated', onChannelUpdated);
    socket.on('channel_removed', onRemovedOrDeleted);
    socket.on('channel_deleted', onRemovedOrDeleted);

    return () => {
      socket.emit('leave_channel', { channelId });
      socket.off('connect', onReconnect);
      socket.off('channel_message', onMessage);
      socket.off('channel_message_deleted', onMessageDeleted);
      socket.off('channel_members_updated', onMembersUpdated);
      socket.off('channel_updated', onChannelUpdated);
      socket.off('channel_removed', onRemovedOrDeleted);
      socket.off('channel_deleted', onRemovedOrDeleted);
    };
  }, [socket, channelId, notFound, navigate, showToast, loadChannel]);

  // Silent background refresh
  useEffect(() => {
    if (!channelId || notFound) return;
    const silentSync = () => {
      if (document.visibilityState === 'visible') {
        loadChannel(true);
      }
    };
    const intervalId = window.setInterval(silentSync, 8000);
    window.addEventListener('focus', silentSync);
    document.addEventListener('visibilitychange', silentSync);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', silentSync);
      document.removeEventListener('visibilitychange', silentSync);
    };
  }, [channelId, notFound, loadChannel]);

  const enrichedMembers = members.map((m) => ({
    ...m,
    is_online: connected ? onlineUserIds.has(m.user_id) : m.is_online,
  }));
  const liveOnlineCount = enrichedMembers.filter((m) => m.is_online).length;

  const handleImagePick = (file: File | undefined) => {
    if (!file) return;
    if (!ALLOWED_TYPES.includes(file.type.toLowerCase())) {
      showToast('Only JPG, PNG, and WEBP images are supported.', 'error');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showToast('Image must be 5 MB or smaller.', 'error');
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setImageFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const clearImage = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setImageFile(null);
    setPreviewUrl(null);
    if (fileRef.current) fileRef.current.value = '';
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() && !imageFile) return;

    const formData = new FormData();
    formData.append('content', text.trim());
    if (imageFile) formData.append('image', imageFile);

    setSending(true);
    try {
      const res = await api.postChannelMessage(channelId, formData);
      setMessages((prev) => {
        if (prev.some((m) => m.id === res.message.id)) return prev;
        return [...prev, res.message];
      });
      setText('');
      clearImage();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to send message.', 'error');
    } finally {
      setSending(false);
    }
  };

  const handleDeleteMessage = async (messageId: number) => {
    try {
      await api.deleteChannelMessage(channelId, messageId);
      setMessages((prev) => prev.filter((m) => m.id !== messageId));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete message.', 'error');
    }
  };

  const handleJoinPublic = async () => {
    try {
      const res = await api.joinPublicChannel(channelId);
      setChannel(res.channel);
      setMembers(res.members);
      showToast(`Joined "${res.channel.name}"!`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not join channel.', 'error');
    }
  };

  const handleLeave = async () => {
    try {
      await api.leaveChannel(channelId);
      showToast('Left channel.', 'info');
      navigate('/channels');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not leave channel.', 'error');
    }
  };

  const handleRemoveMember = async (targetUserId: number, username: string) => {
    try {
      const res = await api.removeChannelMember(channelId, targetUserId);
      setMembers(res.members);
      setChannel((prev) =>
        prev ? { ...prev, members_count: res.members.length } : prev
      );
      showToast(`Removed @${username} from channel.`, 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not remove member.', 'error');
    }
  };

  const handleCreateInvite = async () => {
    try {
      const res = await api.createChannelInvite(channelId);
      setInvites((prev) => [res.invite, ...prev]);
      const url = `${window.location.origin}/channels/join/${res.invite.token}`;
      if (await copyToClipboard(url)) {
        setCopiedToken(res.invite.token);
        showToast('Invite link created and copied!', 'success');
        setTimeout(() => setCopiedToken(null), 2000);
      } else {
        showToast('Invite link created!', 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not create invite.', 'error');
    }
  };

  const handleRevokeInvite = async (inviteId: number) => {
    try {
      await api.revokeChannelInvite(channelId, inviteId);
      setInvites((prev) => prev.filter((inv) => inv.id !== inviteId));
      showToast('Invite revoked.', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not revoke invite.', 'error');
    }
  };

  const handleCopyInvite = async (token: string) => {
    const url = `${window.location.origin}/channels/join/${token}`;
    if (await copyToClipboard(url)) {
      setCopiedToken(token);
      showToast('Invite link copied!', 'success');
      setTimeout(() => setCopiedToken(null), 2000);
    }
  };

  const isOwner = channel?.my_role === 'owner';

  return (
    <AppLayout>
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => navigate('/channels')}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" />
          All Channels
        </button>

        {loading ? (
          <LoadingSpinner label="Loading channel..." />
        ) : notFound || !channel ? (
          <EmptyState
            title="Channel not found"
            description="This channel does not exist or is private and requires an invitation."
          />
        ) : (
          <>
            {/* Channel Header */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h1 className="text-xl font-bold tracking-tight">{channel.name}</h1>
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                        channel.visibility === 'private'
                          ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                          : 'bg-teal-50 dark:bg-teal-950/60 text-[#1F7A7A] dark:text-teal-300'
                      }`}
                    >
                      {channel.visibility === 'private' ? (
                        <>
                          <Lock className="w-3 h-3" /> Private
                        </>
                      ) : (
                        <>
                          <Globe className="w-3 h-3" /> Public
                        </>
                      )}
                    </span>
                  </div>
                  {channel.description && (
                    <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
                      {channel.description}
                    </p>
                  )}
                  <div className="flex items-center gap-4 mt-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>{enrichedMembers.length} members</span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                      {liveOnlineCount} online
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowMembersPanel((p) => !p)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
                  >
                    <UsersIcon className="w-3.5 h-3.5" />
                    Members ({enrichedMembers.length})
                  </button>

                  {isOwner && (
                    <button
                      type="button"
                      onClick={() => setShowInvitesPanel((p) => !p)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#1F7A7A] text-white hover:bg-[#196666]"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      Invites
                    </button>
                  )}

                  {!channel.is_member && channel.visibility === 'public' && (
                    <button
                      type="button"
                      onClick={handleJoinPublic}
                      className="px-4 py-1.5 rounded-xl text-xs font-semibold bg-[#1F7A7A] text-white hover:bg-[#196666]"
                    >
                      Join Channel
                    </button>
                  )}

                  {channel.is_member && !isOwner && (
                    <button
                      type="button"
                      onClick={handleLeave}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Leave
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Owner Invites Panel */}
            {isOwner && showInvitesPanel && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm space-y-3 animate-fade-slide-up">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-bold">Channel Invite Links</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Share an invite link to let someone join this channel
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCreateInvite}
                    className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#1F7A7A] text-white hover:bg-[#196666]"
                  >
                    + Create Invite Link
                  </button>
                </div>

                {invites.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No active invite links yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {invites.map((inv) => {
                      const inviteUrl = `${window.location.origin}/channels/join/${inv.token}`;
                      return (
                        <div
                          key={inv.id}
                          className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70"
                        >
                          <code className="text-xs font-mono truncate text-slate-700 dark:text-slate-200">
                            {inviteUrl}
                          </code>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleCopyInvite(inv.token)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                            >
                              {copiedToken === inv.token ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-500" /> Copied
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" /> Copy
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRevokeInvite(inv.id)}
                              className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                              title="Revoke invite"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Members Panel */}
            {showMembersPanel && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm space-y-3 animate-fade-slide-up">
                <h2 className="text-sm font-bold">
                  Members ({enrichedMembers.length}) · {liveOnlineCount} Online
                </h2>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto">
                  {enrichedMembers.map((member) => (
                    <div
                      key={member.user_id}
                      className="py-2.5 flex items-center justify-between gap-3"
                    >
                      <Link
                        to={`/users/${member.user_id}`}
                        className="flex items-center gap-2.5 min-w-0"
                      >
                        <Avatar
                          name={member.full_name}
                          src={member.profile_image}
                          size="sm"
                          isOnline={member.is_online}
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold truncate">
                            {member.full_name}{' '}
                            {member.role === 'owner' && (
                              <span className="ml-1 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-teal-50 dark:bg-teal-950/60 text-[#1F7A7A] dark:text-teal-300">
                                Owner
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            @{member.username} · {member.is_online ? 'Online' : 'Offline'}
                          </p>
                        </div>
                      </Link>
                      {isOwner && member.user_id !== user?.id && (
                        <button
                          type="button"
                          onClick={() => handleRemoveMember(member.user_id, member.username)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 shrink-0"
                        >
                          <UserMinus className="w-3.5 h-3.5" />
                          Remove
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Message Composer (for members) */}
            {channel.is_member ? (
              <form
                onSubmit={handleSendMessage}
                className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-sm space-y-3"
              >
                <textarea
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  rows={2}
                  maxLength={2000}
                  placeholder={`Message #${channel.name}...`}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F7A7A] resize-none"
                />

                {previewUrl && (
                  <div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800">
                    <img src={previewUrl} alt="Upload preview" className="w-full max-h-60 object-contain" />
                    <button
                      type="button"
                      onClick={clearImage}
                      className="absolute top-2 right-2 p-1 rounded-full bg-slate-900/75 text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                <div className="flex items-center justify-between">
                  <div>
                    <input
                      ref={fileRef}
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                      onChange={(e) => handleImagePick(e.target.files?.[0])}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
                    >
                      <ImagePlus className="w-4 h-4 text-[#1F7A7A]" />
                      Photo
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={sending || (!text.trim() && !imageFile)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-[#1F7A7A] hover:bg-[#196666] text-white disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {sending ? 'Sending...' : 'Send'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200/70 dark:border-teal-900 rounded-2xl p-4 flex items-center justify-between gap-3">
                <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200">
                  Join this public channel to post messages and share photos.
                </p>
                <button
                  type="button"
                  onClick={handleJoinPublic}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#1F7A7A] text-white shrink-0"
                >
                  Join Channel
                </button>
              </div>
            )}

            {/* Channel Messages */}
            {messages.length === 0 ? (
              <EmptyState
                title="No messages yet"
                description="Start the conversation in this channel!"
              />
            ) : (
              <div className="space-y-3">
                {messages.map((msg) => {
                  const canDelete = msg.user_id === user?.id || isOwner;
                  return (
                    <div
                      key={msg.id}
                      className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-sm space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <Link to={`/users/${msg.author.id}`} className="flex items-center gap-2.5">
                          <Avatar
                            name={msg.author.full_name}
                            src={msg.author.profile_image}
                            size="sm"
                            isOnline={onlineUserIds.has(msg.author.id)}
                          />
                          <div>
                            <p className="text-sm font-semibold">{msg.author.full_name}</p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              @{msg.author.username} · {formatRelativeTime(msg.created_at)}
                            </p>
                          </div>
                        </Link>
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => handleDeleteMessage(msg.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                            title="Delete message"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      {msg.content && (
                        <p className="text-sm text-slate-800 dark:text-slate-100 whitespace-pre-wrap break-words">
                          {msg.content}
                        </p>
                      )}

                      {msg.media_path && (
                        <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950">
                          <img
                            src={msg.media_path}
                            alt="Channel attachment"
                            className="w-full max-h-96 object-contain"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </AppLayout>
  );
}
