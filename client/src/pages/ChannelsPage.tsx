import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Globe,
  Hash,
  KeyRound,
  Lock,
  Plus,
  Search,
  Users as UsersIcon,
  X,
} from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { EmptyState } from '../components/EmptyState';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { useSocket } from '../contexts/SocketContext';
import { useToast } from '../contexts/ToastContext';
import { api } from '../services/api';
import { Channel, ChannelVisibility } from '../types';

export function ChannelsPage() {
  const { socket } = useSocket();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [channels, setChannels] = useState<Channel[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'public' | 'private'>('all');

  // Create channel modal/panel
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<ChannelVisibility>('public');
  const [creating, setCreating] = useState(false);

  // Join by invite token modal/panel
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteInput, setInviteInput] = useState('');
  const [joiningInvite, setJoiningInvite] = useState(false);

  const loadChannels = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await api.getChannels(search.trim());
        setChannels((prev) => {
          if (
            prev.length === res.channels.length &&
            JSON.stringify(prev) === JSON.stringify(res.channels)
          ) {
            return prev;
          }
          return res.channels;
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

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', silentSync);
      document.removeEventListener('visibilitychange', silentSync);
      socket?.off('connect', silentSync);
      socket?.off('public_channel_created', silentSync);
      socket?.off('channel_removed', silentSync);
    };
  }, [loadChannels, socket]);

  const handleCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      showToast('Channel name must be at least 2 characters.', 'error');
      return;
    }

    setCreating(true);
    try {
      const res = await api.createChannel({
        name: name.trim(),
        description: description.trim(),
        visibility,
      });
      showToast(
        `${visibility === 'private' ? 'Private' : 'Public'} channel "${res.channel.name}" created!`,
        'success'
      );
      setShowCreate(false);
      setName('');
      setDescription('');
      setVisibility('public');
      navigate(`/channels/${res.channel.id}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not create channel.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleJoinInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = inviteInput.trim();
    if (!raw) return;

    // Accept either full URL or raw token
    const parts = raw.split('/').filter(Boolean);
    const token = parts[parts.length - 1] || raw;

    setJoiningInvite(true);
    try {
      const res = await api.joinChannelByInvite(token);
      showToast(`Joined "${res.channel.name}"!`, 'success');
      setShowInviteModal(false);
      setInviteInput('');
      navigate(`/channels/${res.channel.id}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Invalid or expired invite.', 'error');
    } finally {
      setJoiningInvite(false);
    }
  };

  const filteredChannels =
    filter === 'all' ? channels : channels.filter((c) => c.visibility === filter);

  return (
    <AppLayout>
      <div className="space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-tight">Channels</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Open public communities &amp; invite-only private groups
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowInviteModal((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <KeyRound className="w-3.5 h-3.5 text-[#1F7A7A]" />
              Join via Invite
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

        {/* Invite Join Form */}
        {showInviteModal && (
          <form
            onSubmit={handleJoinInviteSubmit}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm space-y-3 animate-fade-slide-up"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#1F7A7A]" />
                Join a Private Channel with Invite Link or Token
              </h2>
              <button
                type="button"
                onClick={() => setShowInviteModal(false)}
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={inviteInput}
                onChange={(e) => setInviteInput(e.target.value)}
                placeholder="Paste invite URL or token..."
                required
                className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F7A7A]"
              />
              <button
                type="submit"
                disabled={joiningInvite}
                className="px-4 py-2 rounded-xl text-sm font-semibold bg-[#1F7A7A] hover:bg-[#196666] text-white disabled:opacity-60"
              >
                {joiningInvite ? 'Joining...' : 'Join'}
              </button>
            </div>
          </form>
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
                    Invite-only. Hidden from non-members; messages, members &amp; media are server-locked.
                  </p>
                </button>
              </div>
            </div>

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
            description="Create a public channel for everyone or an invite-only private channel for your group."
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
                          {channel.my_role === 'owner' ? 'Owner' : 'Joined'}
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
