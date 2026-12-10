import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ImagePlus, Send, X, ArrowLeft } from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { Avatar } from '../components/Avatar';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { api } from '../services/api';
import { compressImageFile } from '../utils/imageCompression';

const ALLOWED_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
const MAX_SIZE_BYTES = 5 * 1024 * 1024;

export function CreatePostPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [content, setContent] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [error, setError] = useState('');

  const handleFileChange = async (file: File | undefined) => {
    setError('');
    if (!file) return;

    if (!ALLOWED_TYPES.includes(file.type.toLowerCase())) {
      setError('Only JPG, JPEG, PNG, and WEBP images are supported.');
      return;
    }

    const compressed = await compressImageFile(file);
    if (compressed.size > MAX_SIZE_BYTES) {
      setError('Image size must be 5 MB or less.');
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setImageFile(compressed);
    setPreviewUrl(URL.createObjectURL(compressed));
  };

  const clearImage = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setImageFile(null);
    setPreviewUrl(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!content.trim() && !imageFile) {
      setError('Write a message or choose an image before publishing.');
      return;
    }

    const formData = new FormData();
    formData.append('content', content.trim());
    if (imageFile) {
      formData.append('image', imageFile);
    }

    setSubmitting(true);
    setUploadProgress(imageFile ? 5 : null);
    try {
      await api.createPost(formData, imageFile ? setUploadProgress : undefined);
      showToast('Post shared!', 'success');
      navigate('/feed');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish post.');
    } finally {
      setSubmitting(false);
      setUploadProgress(null);
    }
  };

  return (
    <AppLayout>
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
          >
            <ArrowLeft className="w-4 h-4" />
            Cancel
          </button>
          <h1 className="text-lg font-bold">Create Post</h1>
          <div className="w-16" />
        </div>

        <form
          onSubmit={handleSubmit}
          className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4"
        >
          <div className="flex items-center gap-3">
            <Avatar name={user?.full_name || ''} src={user?.profile_image} size="md" />
            <div>
              <p className="font-semibold text-sm">{user?.full_name}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">@{user?.username}</p>
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-sm text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <div>
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              rows={5}
              maxLength={2000}
              placeholder="What do you want to share with the Meshly community?"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-3.5 text-sm sm:text-base focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y"
            />
            <div className="flex justify-end mt-1">
              <span className="text-xs text-slate-400">{content.length} / 2000</span>
            </div>
          </div>

          {/* Image Preview */}
          {previewUrl && (
            <div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800">
              <img
                src={previewUrl}
                alt="Upload preview"
                className="w-full max-h-96 object-contain"
              />
              <button
                type="button"
                onClick={clearImage}
                className="absolute top-2.5 right-2.5 p-1.5 rounded-full bg-slate-900/75 text-white hover:bg-slate-900"
                aria-label="Remove selected image"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                onChange={(e) => void handleFileChange(e.target.files?.[0])}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[44px] inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
              >
                <ImagePlus className="w-4 h-4 text-[#1F7A7A] dark:text-teal-300" />
                {imageFile ? 'Change Image' : 'Attach Image'}
              </button>
              <span className="ml-2 text-xs text-slate-400 hidden sm:inline">
                JPG, PNG, WEBP (max 5 MB)
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => navigate('/feed')}
                className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || (!content.trim() && !imageFile)}
                className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold bg-[#1F7A7A] hover:bg-[#196565] text-white shadow-sm disabled:opacity-50 active:scale-95 transition-all"
              >
                <Send className="w-4 h-4" />
                {submitting ? 'Sharing...' : 'Share Post'}
              </button>
            </div>
          </div>

          {uploadProgress !== null && (
            <div className="space-y-1">
              <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-[#1F7A7A] transition-all duration-150"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-500 text-right">Uploading {uploadProgress}%</p>
            </div>
          )}
        </form>
      </div>
    </AppLayout>
  );
}
