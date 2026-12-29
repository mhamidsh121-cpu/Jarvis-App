import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  Film,
  FolderOpen,
  Image as ImageIcon,
  Music2,
  Play,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import {LocalMediaItem, LocalMediaKind} from '../types';
import {formatFileSize} from '../utils/localMediaHelpers';

interface MediaLibraryViewProps {
  items: LocalMediaItem[];
  activeItemId?: string | null;
  initialFilter?: 'all' | LocalMediaKind;
  onImportFiles: (files: FileList | File[]) => void;
  onPickFolder: () => Promise<{added: number; error?: string}>;
  onPlayItem: (item: LocalMediaItem) => void;
  onRemoveItem: (id: string) => void;
  onClearAll: () => void;
}

export const MediaLibraryView: React.FC<MediaLibraryViewProps> = ({
  items,
  activeItemId,
  initialFilter = 'all',
  onImportFiles,
  onPickFolder,
  onPlayItem,
  onRemoveItem,
  onClearAll,
}) => {
  const [filter, setFilter] = useState<'all' | LocalMediaKind>(initialFilter);
  const [search, setSearch] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setFilter(initialFilter);
  }, [initialFilter]);

  const counts = useMemo(() => {
    let audio = 0;
    let video = 0;
    let image = 0;
    for (const item of items) {
      if (item.kind === 'audio') audio++;
      else if (item.kind === 'video') video++;
      else if (item.kind === 'image') image++;
    }
    return {all: items.length, audio, video, image};
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (filter !== 'all' && item.kind !== filter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        (item.folder || '').toLowerCase().includes(q)
      );
    });
  }, [items, filter, search]);

  const handleFolderClick = async () => {
    setStatusMsg(null);
    const hasModernPicker =
      typeof window !== 'undefined' && 'showDirectoryPicker' in window;
    if (hasModernPicker) {
      const res = await onPickFolder();
      if (res.error) {
        setStatusMsg(res.error);
      } else if (res.added > 0) {
        setStatusMsg(`${res.added} media files phone folder se add ho gayi hain.`);
      }
      return;
    }
    folderInputRef.current?.click();
  };

  return (
    <section className="space-y-5">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
          Phone Gallery, MP3 Songs &amp; Movies
        </h2>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Apne phone ke MP3 songs, movies aur gallery photos yahan load karein — phir Jarvis ko bol kar play, pause, replay ya next karein.
        </p>
      </div>

      {/* Hidden Universal File & Folder Pickers */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="audio/*,video/*,image/*,.mp3,.m4a,.wav,.flac,.mp4,.mkv,.webm,.mov"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onImportFiles(e.target.files);
            setStatusMsg(`${e.target.files.length} files Jarvis library mein add ho gayi hain.`);
          }
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        webkitdirectory=""
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onImportFiles(e.target.files);
            setStatusMsg(`${e.target.files.length} folder files scan ho kar add ho gayi hain.`);
          }
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* Access Action Bar */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#E5A23C] px-4 py-2.5 text-xs font-semibold text-zinc-950 hover:bg-[#D4912B] transition-colors cursor-pointer"
        >
          <Upload className="h-4 w-4" />
          <span>Phone MP3, Movies &amp; Gallery Select Karein</span>
        </button>

        <button
          type="button"
          onClick={handleFolderClick}
          className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-[#12161E] px-4 py-2.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
        >
          <FolderOpen className="h-4 w-4 text-[#E5A23C]" />
          <span>Poora Music / Movies Folder Access Dein</span>
        </button>
      </div>

      {statusMsg && (
        <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
          {statusMsg}
        </p>
      )}

      {/* Filter Tabs & Search */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex rounded-xl bg-zinc-200/70 dark:bg-zinc-900 p-1 text-xs">
          {(
            [
              {id: 'all', label: `All (${counts.all})`},
              {id: 'audio', label: `MP3 (${counts.audio})`},
              {id: 'video', label: `Movies (${counts.video})`},
              {id: 'image', label: `Gallery (${counts.image})`},
            ] as Array<{id: 'all' | LocalMediaKind; label: string}>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`min-h-[32px] rounded-lg px-2.5 font-medium whitespace-nowrap transition-colors cursor-pointer ${
                filter === tab.id
                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-2xs'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-52">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Song ya movie dhoondein..."
              aria-label="Search local media"
              className="min-h-[38px] w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12161E] pl-8 pr-3 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:border-[#E5A23C] focus:outline-none"
            />
          </div>
          {items.length > 0 && (
            <button
              type="button"
              onClick={onClearAll}
              aria-label="Clear local media list"
              className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-800 text-zinc-500 hover:border-red-500/40 hover:text-red-500 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Media Items List / Gallery Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-800 bg-white/50 dark:bg-[#12161E]/50 p-7 text-center space-y-2">
          <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
            {items.length === 0
              ? 'Abhi koi phone MP3, movie ya photo load nahi ki gayi.'
              : 'Is category ya search mein koi file nahi mili.'}
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Upar <strong>Phone MP3, Movies &amp; Gallery Select Karein</strong> dabayein — phir aap bol sakte hain: &ldquo;mera mp3 chalao&rdquo;, &ldquo;next song play kar do&rdquo;, &ldquo;song replay kar do&rdquo;, ya &ldquo;movie chalao&rdquo;.
          </p>
        </div>
      ) : filter === 'image' ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {filtered.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onPlayItem(item)}
              className="group relative overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800 bg-black aspect-square cursor-pointer"
            >
              <img
                src={item.url}
                alt={item.title}
                className="h-full w-full object-cover group-hover:scale-105 transition-transform"
              />
              <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-2.5 py-2 text-left text-[11px] font-medium text-white truncate">
                {item.title}
              </span>
            </button>
          ))}
        </div>
      ) : (
        <div className="divide-y divide-zinc-200/80 dark:divide-zinc-800 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12161E] overflow-hidden">
          {filtered.map((item) => {
            const isActive = item.id === activeItemId;
            return (
              <div
                key={item.id}
                className={`flex items-center justify-between gap-3 px-4 py-3 ${
                  isActive ? 'bg-[#E5A23C]/10' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={() => onPlayItem(item)}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E5A23C]/15 text-[#C8841D] dark:text-[#E5A23C]">
                    {item.kind === 'video' ? (
                      <Film className="h-4 w-4" />
                    ) : item.kind === 'image' ? (
                      <ImageIcon className="h-4 w-4" />
                    ) : (
                      <Music2 className="h-4 w-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
                      {item.title}
                    </p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                      {item.kind === 'video'
                        ? 'Movie / Video'
                        : item.kind === 'image'
                          ? 'Gallery Photo'
                          : 'MP3 Audio'}
                      {item.size ? ` · ${formatFileSize(item.size)}` : ''}
                    </p>
                  </div>
                </button>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onPlayItem(item)}
                    aria-label={`Play ${item.title}`}
                    className="inline-flex h-9 items-center gap-1 rounded-xl bg-[#E5A23C] px-3 text-xs font-semibold text-zinc-950 hover:bg-[#D4912B] cursor-pointer"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    <span>{item.kind === 'image' ? 'View' : 'Play'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveItem(item.id)}
                    aria-label={`Remove ${item.title}`}
                    className="flex h-9 w-9 items-center justify-center rounded-xl text-zinc-400 hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
