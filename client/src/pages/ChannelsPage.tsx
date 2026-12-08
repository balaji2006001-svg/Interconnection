import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Check,
  Clock,
  Copy,
  Eye,
  EyeOff,
  Globe,
  Hash,
  KeyRound,
  Lock,
  Plus,
  Search,
  ShieldAlert,
  Users as UsersIcon,
  X,
} from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { EmptyState } from '../components/EmptyState';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { useSocket } from '../contexts/SocketContext';
import { useToast } from '../contexts/ToastContext';
import { api } from '../services/api';
import { Channel, ChannelVisibility, MyJoinRequest } from '../types';
import { copyToClipboard, formatRelativeTime } from '../utils/format';

export function ChannelsPage() {
  const { socket } = useSocket();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [channels, setChannels] = useState<Channel[]>([]);
  const [myRequests, setMyRequests] = useState<MyJoinRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'public' | 'private'>('all');

  // Create channel state
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<ChannelVisibility>('public');
  const [channelPassword, setChannelPassword] = useState('');
  const [showCreatePassword, setShowCreatePassword] = useState(false);
  const [creating, setCreating] = useState(false);

  // Created private channel code reveal card
  const [createdPrivateChannel, setCreatedPrivateChannel] = useState<Channel | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Join private channel form state
  const [showJoinPrivate, setShowJoinPrivate] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [joinPassword, setJoinPassword] = useState('');
  const [showJoinPassword, setShowJoinPassword] = useState(false);
  const [requestingJoin, setRequestingJoin] = useState(false);
  const [joinSuccessMessage, setJoinSuccessMessage] = useState('');

  const loadChannels = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const [chRes, reqRes] = await Promise.all([
          api.getChannels(search.trim()),
          api.getMyJoinRequests(),
        ]);
        setChannels((prev) => {
          if (
            prev.length === chRes.channels.length &&
            JSON.stringify(prev) === JSON.stringify(chRes.channels)
          ) {
            return prev;
          }
          return chRes.channels;
        });
        setMyRequests((prev) => {
          if (
            prev.length === reqRes.requests.length &&
            JSON.stringify(prev) === JSON.stringify(reqRes.requests)
          ) {
            return prev;
          }
          return reqRes.requests;
        });
      } catch (err) {
        if (!silent) {
          showToast(err instanceof Error ? err.message : 'Failed to load channels.', 'error');
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [search, showToast]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      loadChannels(false);
    }, 180);
    return () => clearTimeout(timer);
  }, [loadChannels]);

  // Silent background refresh
  useEffect(() => {
    const silentSync = () => {
      if (document.visibilityState === 'visible') {
        loadChannels(true);
      }
    };

    const intervalId = window.setInterval(silentSync, 10000);
    window.addEventListener('focus', silentSync);
    document.addEventListener('visibilitychange', silentSync);
    socket?.on('connect', silentSync);
    socket?.on('public_channel_created', silentSync);
    socket?.on('channel_removed', silentSync);
    socket?.on('channel_request_resolved', silentSync);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', silentSync);
      document.removeEventListener('visibilitychange', silentSync);
      socket?.off('connect', silentSync);
      socket?.off('public_channel_created', silentSync);
      socket?.off('channel_removed', silentSync);
      socket?.off('channel_request_resolved', silentSync);
    };
  }, [loadChannels, socket]);

  const handleCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      showToast('Channel name must be at least 2 characters.', 'error');
      return;
    }
    if (visibility === 'private' && channelPassword.length < 6) {
      showToast('Private channels require a password of at least 6 characters.', 'error');
      return;
    }

    setCreating(true);
    try {
      const res = await api.createChannel({
        name: name.trim(),
        description: description.trim(),
        visibility,
        password: visibility === 'private' ? channelPassword : undefined,
      });
      setShowCreate(false);
      setName('');
      setDescription('');
      setChannelPassword('');
      setShowCreatePassword(false);

      if (visibility === 'private') {
        setCreatedPrivateChannel(res.channel);
        loadChannels(true);
        showToast(`Private channel "${res.channel.name}" created!`, 'success');
      } else {
        setVisibility('public');
        showToast(`Public channel "${res.channel.name}" created!`, 'success');
        navigate(`/channels/${res.channel.id}`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not create channel.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleCopyCode = async (code: string) => {
    if (await copyToClipboard(code)) {
      setCopiedCode(true);
      showToast('Channel Code copied!', 'success');
      setTimeout(() => setCopiedCode(false), 2000);
    }
  };

  const handleRequestJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoinSuccessMessage('');

    const code = joinCode.trim().toUpperCase();
    if (!code || !joinPassword) {
      showToast('Enter both the Channel Code and password.', 'error');
      return;
    }

    setRequestingJoin(true);
    try {
      const res = await api.requestJoinPrivateChannel({
        channel_code: code,
        password: joinPassword,
      });
      setJoinCode('');
      setJoinPassword('');
      setShowJoinPassword(false);
      setJoinSuccessMessage(res.message);
      showToast(res.message, 'success');
      loadChannels(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Invalid code or password', 'error');
    } finally {
      setRequestingJoin(false);
    }
  };

  const handleCancelRequest = async (requestId: number) => {
    try {
      await api.cancelMyJoinRequest(requestId);
      setMyRequests((prev) => prev.filter((r) => r.id !== requestId));
      showToast('Join request cancelled.', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not cancel request.', 'error');
    }
  };

  const filteredChannels =
    filter === 'all' ? channels : channels.filter((c) => c.visibility === filter);

  const pendingRequests = myRequests.filter((r) => r.status === 'pending');

  return (
    <AppLayout>
      <div className="space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-tight">Channels</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Open public communities &amp; password-protected private groups
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setJoinSuccessMessage('');
                setShowJoinPrivate((prev) => !prev);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <KeyRound className="w-3.5 h-3.5 text-[#1F7A7A]" />
              Join Private Channel
            </button>
            <button
              type="button"
              onClick={() => setShowCreate((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-[#1F7A7A] hover:bg-[#196666] text-white shadow-sm transition-colors"
            >
              <Plus className="w-4 h-4" />
              New Channel
            </button>
          </div>
        </div>

        {/* Created Private Channel Code Banner */}
        {createdPrivateChannel && (
          <div className="bg-teal-50/90 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 rounded-2xl p-5 shadow-sm space-y-3 animate-fade-slide-up">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Lock className="w-4 h-4 text-[#1F7A7A]" />
                  Private channel &ldquo;{createdPrivateChannel.name}&rdquo; created!
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                  Share the Channel Code and password <strong>separately</strong>. Anyone joining will
                  also need your approval.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreatedPrivateChannel(null)}
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {createdPrivateChannel.channel_code && (
              <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 border border-teal-200 dark:border-teal-800 rounded-xl p-3">
                <div>
                  <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    Channel Code
                  </span>
                  <span className="font-mono text-lg font-extrabold tracking-wider text-[#1F7A7A] dark:text-teal-300">
                    {createdPrivateChannel.channel_code}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopyCode(createdPrivateChannel.channel_code!)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700"
                  >
                    {copiedCode ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-500" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" /> Copy Code
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate(`/channels/${createdPrivateChannel.id}`)}
                    className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[#1F7A7A] text-white hover:bg-[#196666]"
                  >
                    Open Channel →
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Join Private Channel Form */}
        {showJoinPrivate && (
          <form
            onSubmit={handleRequestJoin}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4 animate-fade-slide-up"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#1F7A7A]" />
                  Join Private Channel
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Enter the Channel Code and password. An admin will review your request.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowJoinPrivate(false)}
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {joinSuccessMessage && (
              <div className="p-3 rounded-xl bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 text-xs sm:text-sm text-[#1F7A7A] dark:text-teal-300 font-medium">
                {joinSuccessMessage}
              </div>
            )}

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1">
                  Channel Code
                </label>
                <input
                  type="text"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="MSH-4K7P2Q"
                  required
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-[#1F7A7A]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1">
                  Channel Password
                </label>
                <div className="relative">
                  <input
                    type={showJoinPassword ? 'text' : 'password'}
                    value={joinPassword}
                    onChange={(e) => setJoinPassword(e.target.value)}
                    placeholder="Enter channel password"
                    required
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F7A7A]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowJoinPassword((p) => !p)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    aria-label="Toggle password visibility"
                  >
                    {showJoinPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-400 flex items-center gap-1">
                <ShieldAlert className="w-3.5 h-3.5" />
                Max 5 failed attempts per 15 minutes
              </span>
              <button
                type="submit"
                disabled={requestingJoin}
                className="px-4 py-2 rounded-xl text-sm font-semibold bg-[#1F7A7A] hover:bg-[#196666] text-white disabled:opacity-60"
              >
                {requestingJoin ? 'Submitting...' : 'Request to Join'}
              </button>
            </div>
          </form>
        )}

        {/* User's Pending Private Channel Requests */}
        {pendingRequests.length > 0 && (
          <div className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-amber-900/50 rounded-2xl p-4 shadow-sm space-y-2.5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" />
              Pending Private Channel Requests
            </h2>
            <div className="space-y-2">
              {pendingRequests.map((req) => (
                <div
                  key={req.id}
                  className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-amber-50/60 dark:bg-amber-950/20 text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-800 dark:text-slate-200">
                      Request sent, waiting for admin approval
                    </p>
                    <p className="text-slate-500 dark:text-slate-400">
                      Submitted {formatRelativeTime(req.created_at)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCancelRequest(req.id)}
                    className="px-2.5 py-1 rounded-lg font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 shrink-0"
                  >
                    Cancel Request
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Create Channel Form */}
        {showCreate && (
          <form
            onSubmit={handleCreateChannel}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4 animate-fade-slide-up"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold">Create a Channel</h2>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1">
                Channel Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., CS Study Group or Campus Photography"
                required
                minLength={2}
                maxLength={60}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F7A7A]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1">
                Description
              </label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={2}
                maxLength={300}
                placeholder="What is this channel about?"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F7A7A]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-2">
                Channel Visibility
              </label>
              <div className="grid sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setVisibility('public')}
                  className={`p-3.5 rounded-xl border text-left transition-all ${
                    visibility === 'public'
                      ? 'border-[#1F7A7A] bg-teal-50/70 dark:bg-teal-950/30'
                      : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-2 font-semibold text-sm">
                    <Globe className="w-4 h-4 text-[#1F7A7A]" />
                    Public
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Open to all users. Anyone can find it in search, join, and participate.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setVisibility('private')}
                  className={`p-3.5 rounded-xl border text-left transition-all ${
                    visibility === 'private'
                      ? 'border-[#1F7A7A] bg-teal-50/70 dark:bg-teal-950/30'
                      : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-2 font-semibold text-sm">
                    <Lock className="w-4 h-4 text-amber-500" />
                    Private
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Channel Code + password + admin approval required. Hidden from non-members.
                  </p>
                </button>
              </div>
            </div>

            {visibility === 'private' && (
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1">
                  Channel Password <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showCreatePassword ? 'text' : 'password'}
                    value={channelPassword}
                    onChange={(e) => setChannelPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    required
                    minLength={6}
                    maxLength={128}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F7A7A]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCreatePassword((p) => !p)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    aria-label="Toggle channel password visibility"
                  >
                    {showCreatePassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  A unique Channel Code (e.g. MSH-XXXXXX) will be generated after creation.
                </p>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-4 py-2 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="px-5 py-2 rounded-xl text-sm font-semibold bg-[#1F7A7A] hover:bg-[#196666] text-white disabled:opacity-60"
              >
                {creating ? 'Creating...' : 'Create Channel'}
              </button>
            </div>
          </form>
        )}

        {/* Search & Filter */}
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search channels..."
              className="w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-10 pr-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F7A7A] shadow-sm"
            />
          </div>
          <div className="inline-flex rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-1 shrink-0">
            {(['all', 'public', 'private'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors ${
                  filter === tab
                    ? 'bg-[#1F7A7A] text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        {/* Channel List */}
        {loading ? (
          <LoadingSpinner label="Loading channels..." />
        ) : filteredChannels.length === 0 ? (
          <EmptyState
            title="No channels yet"
            description="Create a public channel for everyone or a password-protected private channel for your group."
          />
        ) : (
          <div className="space-y-3">
            {filteredChannels.map((channel) => (
              <Link
                key={channel.id}
                to={`/channels/${channel.id}`}
                className="block bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-sm hover:border-[#1F7A7A]/60 transition-colors"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 text-[#1F7A7A]">
                        {channel.visibility === 'private' ? (
                          <Lock className="w-4 h-4 text-amber-500" />
                        ) : (
                          <Hash className="w-4 h-4" />
                        )}
                      </span>
                      <h3 className="font-bold text-sm sm:text-base truncate">{channel.name}</h3>
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                          channel.visibility === 'private'
                            ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                            : 'bg-teal-50 dark:bg-teal-950/60 text-[#1F7A7A] dark:text-teal-300'
                        }`}
                      >
                        {channel.visibility === 'private' ? 'Private' : 'Public'}
                      </span>
                      {channel.is_member && (
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          {channel.my_role === 'owner'
                            ? 'Owner'
                            : channel.my_role === 'admin'
                              ? 'Admin'
                              : 'Joined'}
                        </span>
                      )}
                      {channel.pending_requests_count > 0 && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-500 text-white">
                          {channel.pending_requests_count} request{channel.pending_requests_count === 1 ? '' : 's'}
                        </span>
                      )}
                    </div>

                    {channel.description && (
                      <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1.5 line-clamp-2">
                        {channel.description}
                      </p>
                    )}

                    <div className="flex items-center gap-4 mt-2.5 text-xs text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <UsersIcon className="w-3.5 h-3.5" />
                        {channel.members_count} member{channel.members_count === 1 ? '' : 's'}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-emerald-500" />
                        {channel.online_count} online
                      </span>
                      <span>by @{channel.owner.username}</span>
                    </div>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
