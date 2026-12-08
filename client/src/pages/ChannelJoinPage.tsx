import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AppLayout } from '../components/AppLayout';
import { EmptyState } from '../components/EmptyState';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { useToast } from '../contexts/ToastContext';
import { api } from '../services/api';

export function ChannelJoinPage() {
  const { token } = useParams();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const [error, setError] = useState('');

  useEffect(() => {
    if (!token) {
      setError('Invalid invite link.');
      return;
    }

    api
      .joinChannelByInvite(token)
      .then((res) => {
        showToast(`Joined "${res.channel.name}"!`, 'success');
        navigate(`/channels/${res.channel.id}`, { replace: true });
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'This invite link is invalid or expired.');
      });
  }, [token, navigate, showToast]);

  return (
    <AppLayout>
      {error ? (
        <EmptyState
          title="Could not join channel"
          description={error}
          action={
            <Link
              to="/channels"
              className="inline-flex items-center px-4 py-2 rounded-xl text-sm font-semibold bg-[#1F7A7A] text-white"
            >
              Back to Channels
            </Link>
          }
        />
      ) : (
        <LoadingSpinner label="Joining channel..." />
      )}
    </AppLayout>
  );
}
