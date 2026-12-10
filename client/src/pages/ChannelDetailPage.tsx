import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Globe,
  ImagePlus,
  KeyRound,
  Lock,
  LogOut,
  RefreshCw,
  Send,
  Shield,
  Trash2,
  UserCheck,
  UserMinus,
  Users as UsersIcon,
  X,
  XCircle,
} from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { Avatar } from '../components/Avatar';
import { EmptyState } from '../components/EmptyState';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { ProtectedImage } from '../components/ProtectedImage';
import { useAuth } from '../contexts/AuthContext';
import { useSocket } from '../contexts/SocketContext';
import { useToast } from '../contexts/ToastContext';
import { api } from '../services/api';
import { Channel, ChannelJoinRequest, ChannelMember, ChannelMessage } from '../types';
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
  const [joinRequests, setJoinRequests] = useState<ChannelJoinRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const [showMembersPanel, setShowMembersPanel] = useState(false);
  const [showRequestsPanel, setShowRequestsPanel] = useState(false);
  const [showSecurityPanel, setShowSecurityPanel] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  // Owner security controls
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [regeneratingCode, setRegeneratingCode] = useState(false);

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
        setJoinRequests(res.joinRequests || []);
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

    const onRequestsUpdated = (payload: { channelId: number }) => {
      if (payload.channelId === channelId) {
        loadChannel(true);
      }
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
    socket.on('channel_requests_updated', onRequestsUpdated);
    socket.on('channel_updated', onChannelUpdated);
    socket.on('channel_removed', onRemovedOrDeleted);
    socket.on('channel_deleted', onRemovedOrDeleted);

    return () => {
      socket.emit('leave_channel', { channelId });
      socket.off('connect', onReconnect);
      socket.off('channel_message', onMessage);
      socket.off('channel_message_deleted', onMessageDeleted);
      socket.off('channel_members_updated', onMembersUpdated);
      socket.off('channel_requests_updated', onRequestsUpdated);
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

  const handleApproveRequest = async (requestId: number, username: string) => {
    try {
      const res = await api.approveChannelJoinRequest(channelId, requestId);
      setMembers(res.members);
      setJoinRequests(res.joinRequests);
      setChannel((prev) =>
        prev
          ? {
              ...prev,
              members_count: res.members.length,
              pending_requests_count: res.joinRequests.length,
            }
          : prev
      );
      showToast(`Approved @${username}.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not approve request.', 'error');
    }
  };

  const handleRejectRequest = async (requestId: number, username: string) => {
    try {
      const res = await api.rejectChannelJoinRequest(channelId, requestId);
      setJoinRequests(res.joinRequests);
      setChannel((prev) =>
        prev ? { ...prev, pending_requests_count: res.joinRequests.length } : prev
      );
      showToast(`Rejected @${username}.`, 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not reject request.', 'error');
    }
  };

  const handleCopyCode = async (code: string) => {
    if (await copyToClipboard(code)) {
      setCopiedCode(true);
      showToast('Channel Code copied!', 'success');
      setTimeout(() => setCopiedCode(false), 2000);
    }
  };

  const handleRegenerateCode = async () => {
    setRegeneratingCode(true);
    try {
      const res = await api.regenerateChannelCode(channelId);
      setChannel(res.channel);
      showToast(res.message, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not regenerate code.', 'error');
    } finally {
      setRegeneratingCode(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      showToast('Channel password must be at least 6 characters.', 'error');
      return;
    }

    setSavingPassword(true);
    try {
      const res = await api.changeChannelPassword(channelId, newPassword);
      setChannel(res.channel);
      setNewPassword('');
      setShowNewPassword(false);
      showToast('Channel password updated. Old password no longer works.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update password.', 'error');
    } finally {
      setSavingPassword(false);
    }
  };

  const isOwner = channel?.my_role === 'owner';
  const isOwnerOrAdmin = channel?.my_role === 'owner' || channel?.my_role === 'admin';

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
            description="This channel does not exist or is private and requires approval."
          />
        ) : (
          <>
            {/* Missing password warning for legacy private channels */}
            {isOwner && channel.visibility === 'private' && !channel.has_password && (
              <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 text-xs sm:text-sm text-amber-800 dark:text-amber-200">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <span>Set a password so people can request to join.</span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSecurityPanel(true)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-600 text-white hover:bg-amber-700 shrink-0"
                >
                  Set Password
                </button>
              </div>
            )}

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

                  {isOwnerOrAdmin && channel.visibility === 'private' && (
                    <button
                      type="button"
                      onClick={() => setShowRequestsPanel((p) => !p)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 hover:bg-amber-100"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      Join Requests
                      {joinRequests.length > 0 && (
                        <span className="px-1.5 py-0.2 rounded-full bg-amber-600 text-white text-[10px] font-bold">
                          {joinRequests.length}
                        </span>
                      )}
                    </button>
                  )}

                  {isOwner && channel.visibility === 'private' && (
                    <button
                      type="button"
                      onClick={() => setShowSecurityPanel((p) => !p)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#1F7A7A] text-white hover:bg-[#196666]"
                    >
                      <Shield className="w-3.5 h-3.5" />
                      Security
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

            {/* Owner/Admin Join Requests Panel */}
            {isOwnerOrAdmin && channel.visibility === 'private' && showRequestsPanel && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm space-y-3 animate-fade-slide-up">
                <h2 className="text-sm font-bold flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-[#1F7A7A]" />
                  Join Requests ({joinRequests.length})
                </h2>

                {joinRequests.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No pending join requests right now.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {joinRequests.map((reqItem) => (
                      <div
                        key={reqItem.id}
                        className="py-2.5 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar
                            name={reqItem.user.full_name}
                            src={reqItem.user.profile_image}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold truncate">
                              {reqItem.user.full_name}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                              @{reqItem.user.username} · {formatRelativeTime(reqItem.created_at)}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleApproveRequest(reqItem.id, reqItem.user.username)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRejectRequest(reqItem.id, reqItem.user.username)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-300 hover:bg-rose-100"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            Reject
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Owner Security Panel (Channel Code + Password Management) */}
            {isOwner && channel.visibility === 'private' && showSecurityPanel && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4 animate-fade-slide-up">
                <h2 className="text-sm font-bold flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#1F7A7A]" />
                  Private Channel Access &amp; Security
                </h2>

                {!channel.has_password && (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 font-medium">
                    Set a password so people can request to join.
                  </div>
                )}

                {/* Channel Code */}
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                        Channel Code
                      </span>
                      <span className="font-mono text-base font-extrabold tracking-wider text-[#1F7A7A] dark:text-teal-300">
                        {channel.channel_code || 'Not generated'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {channel.channel_code && (
                        <button
                          type="button"
                          onClick={() => handleCopyCode(channel.channel_code!)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                        >
                          {copiedCode ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-500" /> Copied
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" /> Copy
                            </>
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleRegenerateCode}
                        disabled={regeneratingCode}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 disabled:opacity-60"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${regeneratingCode ? 'animate-spin' : ''}`} />
                        Regenerate Code
                      </button>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Share the Channel Code and password separately. Regenerating stops the old code from working.
                  </p>
                </div>

                {/* Change Password */}
                <form onSubmit={handleChangePassword} className="space-y-2.5">
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    {channel.has_password ? 'Change Channel Password' : 'Set Channel Password'}
                  </label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <input
                        type={showNewPassword ? 'text' : 'password'}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Min 6 characters"
                        minLength={6}
                        maxLength={128}
                        required
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F7A7A]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword((p) => !p)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                        aria-label="Toggle password visibility"
                      >
                        {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    <button
                      type="submit"
                      disabled={savingPassword}
                      className="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-[#1F7A7A] hover:bg-[#196666] text-white disabled:opacity-60 shrink-0"
                    >
                      {savingPassword ? 'Saving...' : 'Save Password'}
                    </button>
                  </div>
                </form>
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
                            {(member.role === 'owner' || member.role === 'admin') && (
                              <span className="ml-1 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-teal-50 dark:bg-teal-950/60 text-[#1F7A7A] dark:text-teal-300">
                                {member.role}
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

            {/* Message Composer */}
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
                  const canDelete = msg.user_id === user?.id || isOwnerOrAdmin;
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
                          <ProtectedImage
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
