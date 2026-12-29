import React, {useRef, useState} from 'react';
import {
  Brain,
  Cloud,
  Database,
  Download,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import {ChatMessage, MemoryFact} from '../types';
import {
  MAX_PERMANENT_MEMORIES,
  MAX_STORED_MESSAGES,
  searchMemories,
} from '../utils/memoryEngine';
import {
  formatStorageBytes,
  JarvisBackupBundle,
  parseAndValidateJarvisBackup,
} from '../utils/workspaceHelpers';
import {VaultStorageStats} from '../services/memoryVaultDb';

interface MemoryVaultViewProps {
  memories: MemoryFact[];
  messages: ChatMessage[];
  vaultStats: VaultStorageStats | null;
  onAddMemory: (fact: string, category?: MemoryFact['category']) => void;
  onDeleteMemory: (id: string) => void;
  onClearHistory: () => void;
  onBuildBackupBundle: () => JarvisBackupBundle;
  onImportBackupBundle: (bundle: JarvisBackupBundle) => Promise<void>;
  onOpenCloudBackup: () => void;
}

const CATEGORY_OPTIONS: Array<{
  id: 'all' | MemoryFact['category'];
  label: string;
}> = [
  {id: 'all', label: 'All'},
  {id: 'personal', label: 'Personal'},
  {id: 'preference', label: 'Preferences'},
  {id: 'event', label: 'Events'},
  {id: 'contact', label: 'People'},
  {id: 'general', label: 'General'},
];

export const MemoryVaultView: React.FC<MemoryVaultViewProps> = ({
  memories,
  messages,
  vaultStats,
  onAddMemory,
  onDeleteMemory,
  onClearHistory,
  onBuildBackupBundle,
  onImportBackupBundle,
  onOpenCloudBackup,
}) => {
  const [newFact, setNewFact] = useState('');
  const [newCategory, setNewCategory] =
    useState<MemoryFact['category']>('personal');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<
    'all' | MemoryFact['category']
  >('all');
  const [visibleMemoriesLimit, setVisibleMemoriesLimit] = useState(50);
  const [visibleChatLimit, setVisibleChatLimit] = useState(60);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFact.trim()) return;
    onAddMemory(newFact.trim(), newCategory);
    setNewFact('');
  };

  const handleExport = () => {
    const payload = onBuildBackupBundle();
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jarvis-memory-backup-${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseAndValidateJarvisBackup(text);
      if (parsed.ok === false) {
        setImportNotice(parsed.error);
        return;
      }
      await onImportBackupBundle(parsed.bundle);
      setImportNotice(
        `Imported ${parsed.bundle.stats.memoriesCount} memories and ${parsed.bundle.stats.messagesCount} messages.`
      );
    } catch {
      setImportNotice('Could not read the selected backup file.');
    }
  };

  const q = search.trim().toLowerCase();
  const filteredMemories = searchMemories(memories, search, categoryFilter);
  const filteredChat = messages
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .filter((m) => !q || m.text.toLowerCase().includes(q))
    .slice(-visibleChatLimit)
    .reverse();

  return (
    <section className="space-y-5" data-testid="memory-vault-view">
      {/* Header + Export / Import / Drive Actions */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-sky-50">
            Jarvis High-Capacity Memory Vault
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500 dark:text-slate-400 tabular-nums">
            {memories.length.toLocaleString()} /{' '}
            {MAX_PERMANENT_MEMORIES.toLocaleString()} facts ·{' '}
            {messages.length.toLocaleString()} /{' '}
            {MAX_STORED_MESSAGES.toLocaleString()} messages
            {vaultStats
              ? ` · ${formatStorageBytes(vaultStats.estimatedPayloadBytes)}`
              : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <input
            ref={importInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportFile}
            className="hidden"
          />
          <button
            type="button"
            onClick={onOpenCloudBackup}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 cursor-pointer"
          >
            <Cloud className="h-3.5 w-3.5" />
            <span>Drive Sync</span>
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-zinc-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-slate-200 hover:bg-zinc-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export</span>
          </button>
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-zinc-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-slate-200 hover:bg-zinc-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Import</span>
          </button>
        </div>
      </div>

      {/* IndexedDB High-Capacity Vault Telemetry Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-500/20 bg-white dark:bg-[#0D1524] px-4 py-3 text-xs">
        <div className="flex items-center gap-2 text-zinc-700 dark:text-sky-100">
          <Database className="h-4 w-4 text-sky-500 shrink-0" />
          <span className="font-medium">
            {vaultStats?.backend === 'indexeddb'
              ? 'IndexedDB Deep Storage Engine Active'
              : 'Local Vault Active'}
          </span>
        </div>
        <span className="font-mono text-[11px] tabular-nums text-zinc-500 dark:text-slate-400">
          {vaultStats?.browserQuotaBytes
            ? `Available Browser Quota: ${formatStorageBytes(
                vaultStats.browserQuotaBytes
              )}`
            : 'Up to 10,000 facts · 20,000 messages offline'}
        </span>
      </div>

      {importNotice && (
        <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-2.5 text-xs text-sky-800 dark:text-sky-200">
          {importNotice}
        </div>
      )}

      {/* Add Memory Manually with Category */}
      <form onSubmit={handleAdd} className="space-y-2">
        <div className="flex gap-2">
          <input
            type="text"
            value={newFact}
            onChange={(e) => setNewFact(e.target.value)}
            placeholder='Jarvis ko kuch yaad karwayein (e.g. "Mera naam Hamid hai aur main Lahore mein rehta hoon")'
            aria-label="Add permanent memory for Jarvis"
            className="min-h-[44px] flex-1 rounded-xl border border-zinc-300 dark:border-slate-700 bg-zinc-50 dark:bg-[#080E1A] px-3.5 text-sm text-zinc-900 dark:text-slate-100 placeholder:text-zinc-400 focus:border-sky-500 focus:outline-none"
          />
          <select
            value={newCategory}
            onChange={(e) =>
              setNewCategory(e.target.value as MemoryFact['category'])
            }
            aria-label="Memory category"
            className="min-h-[44px] rounded-xl border border-zinc-300 dark:border-slate-700 bg-zinc-50 dark:bg-[#080E1A] px-2.5 text-xs font-medium text-zinc-700 dark:text-slate-200 focus:border-sky-500 focus:outline-none"
          >
            <option value="personal">Personal</option>
            <option value="preference">Preference</option>
            <option value="event">Event</option>
            <option value="contact">People</option>
            <option value="general">General</option>
          </select>
          <button
            type="submit"
            aria-label="Save memory"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-500 text-slate-950 hover:bg-sky-400 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
      </form>

      {/* Search + Category Filter Tabs */}
      <div className="space-y-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search all saved memories and past conversations..."
            aria-label="Search memories and past conversations"
            className="w-full min-h-[44px] rounded-xl border border-zinc-200 dark:border-slate-800 bg-white dark:bg-[#0D1524] pl-10 pr-4 text-sm text-zinc-900 dark:text-slate-100 placeholder:text-zinc-400 focus:border-sky-500 focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {CATEGORY_OPTIONS.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategoryFilter(cat.id)}
              className={`min-h-[34px] shrink-0 rounded-lg px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                categoryFilter === cat.id
                  ? 'bg-sky-500/20 text-sky-700 dark:text-sky-200'
                  : 'text-zinc-600 dark:text-slate-400 hover:bg-zinc-200/70 dark:hover:bg-slate-800/70'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </div>

      {/* Saved Permanent Facts */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between text-xs font-semibold text-zinc-600 dark:text-slate-300">
          <div className="flex items-center gap-2">
            <Brain className="h-4 w-4 text-sky-500" />
            <span>Remembered Facts ({filteredMemories.length})</span>
          </div>
        </div>

        {filteredMemories.length === 0 ? (
          <p className="rounded-xl border border-zinc-200 dark:border-slate-800 bg-white dark:bg-[#0D1524] px-4 py-4 text-xs text-zinc-500 dark:text-slate-400">
            No matching saved facts yet. Say &ldquo;Yaad rakhna...&rdquo; or add a fact above and Jarvis will store it permanently.
          </p>
        ) : (
          <div className="divide-y divide-zinc-100 dark:divide-slate-800/80 rounded-2xl border border-zinc-200 dark:border-slate-800 bg-white dark:bg-[#0D1524]">
            {filteredMemories.slice(0, visibleMemoriesLimit).map((mem) => (
              <div
                key={mem.id}
                className="flex items-start justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="text-sm text-zinc-900 dark:text-slate-100 break-words">
                    {mem.fact}
                  </p>
                  <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-slate-400">
                    {mem.category} · {mem.createdAt}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteMemory(mem.id)}
                  aria-label={`Forget ${mem.fact}`}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:text-red-500 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
            {filteredMemories.length > visibleMemoriesLimit && (
              <div className="p-3 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleMemoriesLimit((n) => n + 100)}
                  className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                >
                  Load more ({filteredMemories.length - visibleMemoriesLimit}{' '}
                  remaining)
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Full Persistent Conversation Archive */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-zinc-600 dark:text-slate-300">
            Conversation Archive ({messages.length.toLocaleString()})
          </span>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={onClearHistory}
              className="text-xs text-zinc-500 hover:text-red-500 cursor-pointer"
            >
              Clear Chat Log
            </button>
          )}
        </div>

        {filteredChat.length === 0 ? (
          <p className="text-xs text-zinc-500 dark:text-slate-400">
            No matching conversation entries yet.
          </p>
        ) : (
          <div className="divide-y divide-zinc-100 dark:divide-slate-800/80 rounded-2xl border border-zinc-200 dark:border-slate-800 bg-white dark:bg-[#0D1524] max-h-80 overflow-y-auto">
            {filteredChat.map((m) => (
              <div key={m.id} className="px-4 py-3">
                <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-500">
                  <span className="font-medium text-zinc-700 dark:text-slate-300">
                    {m.role === 'user' ? 'You' : 'Jarvis'}
                  </span>
                  <span>{m.timestamp}</span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-zinc-700 dark:text-slate-300 break-words">
                  {m.text}
                </p>
              </div>
            ))}
            {messages.length > visibleChatLimit && (
              <div className="p-3 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleChatLimit((n) => n + 100)}
                  className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                >
                  Show older messages
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
