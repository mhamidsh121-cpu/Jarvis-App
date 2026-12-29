import React, {useRef, useState} from 'react';
import {
  BookmarkPlus,
  Check,
  Copy,
  FileText,
  Globe,
  Loader2,
  Sparkles,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {LanguageMode} from '../types';

type ProductivityToolId =
  | 'document'
  | 'email'
  | 'grammar'
  | 'translate'
  | 'summarize'
  | 'meeting'
  | 'presentation'
  | 'spreadsheet'
  | 'social'
  | 'ocr';

const TOOLS: Array<{id: ProductivityToolId; label: string; placeholder: string}> = [
  {id: 'document', label: 'Document Writer', placeholder: 'Topic or key points for your letter, report, or document...'},
  {id: 'email', label: 'Email Writer', placeholder: 'Who is the email for and what should it say?'},
  {id: 'grammar', label: 'Grammar Fix', placeholder: 'Paste your sentence or paragraph to polish grammar & tone...'},
  {id: 'translate', label: 'Translator', placeholder: 'Paste text to translate cleanly into your chosen language...'},
  {id: 'summarize', label: 'File / Text Summary', placeholder: 'Paste text or upload a PDF/TXT file to summarize...'},
  {id: 'meeting', label: 'Meeting Notes', placeholder: 'Paste meeting notes/transcript for summary & action items...'},
  {id: 'presentation', label: 'Slides Outline', placeholder: 'Presentation topic & slide count (e.g. 6 slides on Solar Energy)...'},
  {id: 'spreadsheet', label: 'Excel / Sheets', placeholder: 'Describe the table or Excel formula you need...'},
  {id: 'social', label: 'Social Content', placeholder: 'Post topic & platform (LinkedIn, YouTube, Instagram)...'},
  {id: 'ocr', label: 'PDF / Image OCR', placeholder: 'Upload an image or PDF above to extract clean text...'},
];

interface ProductivityStudioViewProps {
  language: LanguageMode;
  onSaveToNotes: (content: string) => void;
  onSpeakText: (text: string) => void;
  onRecordSearchHistory?: (entry: {
    query: string;
    kind: 'wiki' | 'currency';
    summary?: string;
  }) => void;
}

export const ProductivityStudioView: React.FC<ProductivityStudioViewProps> = ({
  language,
  onSaveToNotes,
  onSpeakText,
  onRecordSearchHistory,
}) => {
  const [tool, setTool] = useState<ProductivityToolId>('document');
  const [content, setContent] = useState('');
  const [targetLang, setTargetLang] = useState('Urdu');
  const [attachment, setAttachment] = useState<{
    name: string;
    mimeType: string;
    base64?: string;
    textContent?: string;
  } | null>(null);
  const [output, setOutput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [savedNote, setSavedNote] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  // Quick Currency & Wikipedia Intelligence bar
  const [curAmount, setCurAmount] = useState('100');
  const [curFrom, setCurFrom] = useState('USD');
  const [curTo, setCurTo] = useState('PKR');
  const [curResult, setCurResult] = useState<string | null>(null);
  const [wikiQuery, setWikiQuery] = useState('');
  const [wikiResult, setWikiResult] = useState<{
    title: string;
    extract: string;
    url: string;
  } | null>(null);
  const [intelBusy, setIntelBusy] = useState(false);

  const activeTool = TOOLS.find((t) => t.id === tool) || TOOLS[0];

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setError('File 10 MB se bari hai.');
      return;
    }
    setError(null);
    const isPlainText =
      file.type.startsWith('text/') || /\.(txt|md|csv|json)$/i.test(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (isPlainText && typeof reader.result === 'string') {
        setAttachment({
          name: file.name,
          mimeType: file.type || 'text/plain',
          textContent: reader.result.slice(0, 14000),
        });
      } else if (typeof reader.result === 'string') {
        const comma = reader.result.indexOf(',');
        setAttachment({
          name: file.name,
          mimeType: file.type || 'application/pdf',
          base64: comma >= 0 ? reader.result.slice(comma + 1) : '',
        });
      }
    };
    if (isPlainText) reader.readAsText(file);
    else reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const combinedText = [content.trim(), attachment?.textContent || '']
      .filter(Boolean)
      .join('\n\n');
    if (!combinedText && !attachment?.base64) {
      setError('Kuch likhein ya PDF / Image / TXT file attach karein.');
      return;
    }
    setLoading(true);
    setError(null);
    setOutput('');
    setSavedNote(false);
    try {
      const resp = await fetch('/api/productivity', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          task: tool,
          content: combinedText,
          targetLanguage: tool === 'translate' ? targetLang : undefined,
          language,
          fileBase64: attachment?.base64,
          fileMimeType: attachment?.base64 ? attachment.mimeType : undefined,
        }),
      });
      const data = (await resp.json()) as {result?: string; error?: string};
      if (!resp.ok || !data.result) {
        throw new Error(data.error || 'Generation failed.');
      }
      setOutput(data.result);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Network error — try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCurrencyConvert = async () => {
    setIntelBusy(true);
    setCurResult(null);
    try {
      const resp = await fetch(
        `/api/currency?amount=${encodeURIComponent(curAmount)}&from=${encodeURIComponent(curFrom)}&to=${encodeURIComponent(curTo)}`
      );
      const data = (await resp.json()) as {
        amount?: number;
        from?: string;
        to?: string;
        converted?: number;
        rate?: number;
        error?: string;
      };
      if (!resp.ok || typeof data.converted !== 'number') {
        setCurResult(data.error || 'Exchange rate unavailable right now.');
      } else {
        const txt = `${data.amount} ${data.from} = ${data.converted.toLocaleString()} ${data.to} (1 ${data.from} = ${data.rate} ${data.to})`;
        setCurResult(txt);
        onRecordSearchHistory?.({
          query: `${curAmount} ${curFrom} to ${curTo}`,
          kind: 'currency',
          summary: txt,
        });
      }
    } catch {
      setCurResult('Internet offline — live rates require connection.');
    } finally {
      setIntelBusy(false);
    }
  };

  const handleWikiLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wikiQuery.trim()) return;
    setIntelBusy(true);
    setWikiResult(null);
    try {
      const resp = await fetch(
        `/api/wiki?q=${encodeURIComponent(wikiQuery.trim())}`
      );
      const data = (await resp.json()) as {
        found?: boolean;
        title?: string;
        extract?: string;
        url?: string;
        error?: string;
      };
      if (!resp.ok || !data.found || !data.title) {
        setWikiResult({
          title: 'Not Found',
          extract: data.error || 'No Wikipedia article matched that query.',
          url: '',
        });
      } else {
        setWikiResult({
          title: data.title,
          extract: data.extract || '',
          url: data.url || '',
        });
        onRecordSearchHistory?.({
          query: wikiQuery.trim(),
          kind: 'wiki',
          summary: (data.extract || '').slice(0, 140),
        });
      }
    } catch {
      setWikiResult({
        title: 'Offline',
        extract: 'Wikipedia lookup requires an internet connection.',
        url: '',
      });
    } finally {
      setIntelBusy(false);
    }
  };

  return (
    <div className="space-y-4" data-testid="productivity-studio-view">
      {/* AI Productivity Writer / PDF / OCR Studio */}
      <section className="rounded-2xl border border-[#0284C7]/15 dark:border-[#00D8FF]/15 bg-white/75 dark:bg-[#08172B]/80 p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[#0284C7] dark:text-[#00D8FF]" />
          <h3 className="text-sm font-semibold">AI Productivity Studio</h3>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {TOOLS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTool(t.id)}
              className={`min-h-[32px] rounded-xl px-2.5 text-[11px] font-medium transition-colors cursor-pointer ${
                tool === t.id
                  ? 'bg-[#0284C7] dark:bg-[#00D8FF] text-white dark:text-[#031320] font-semibold'
                  : 'border border-black/[0.08] dark:border-white/[0.1] text-[#475569] dark:text-[#9EC1DB]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleGenerate} className="space-y-2.5">
          {tool === 'translate' && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-[#64748B] dark:text-[#7FAAC4]">
                Translate to:
              </span>
              <select
                value={targetLang}
                onChange={(e) => setTargetLang(e.target.value)}
                className="min-h-[34px] rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#040B16] px-2.5 text-xs"
              >
                <option value="Urdu">Urdu (اردو)</option>
                <option value="Roman Urdu">Roman Urdu</option>
                <option value="English">English</option>
                <option value="Punjabi">Punjabi</option>
                <option value="Hindi">Hindi</option>
                <option value="Arabic">Arabic</option>
              </select>
            </div>
          )}

          <input
            ref={fileRef}
            type="file"
            accept=".txt,.md,.csv,.pdf,image/*"
            onChange={handleFileChange}
            className="hidden"
          />

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-[#0284C7]/30 dark:border-[#00D8FF]/30 bg-[#0284C7]/10 dark:bg-[#00D8FF]/10 px-3 text-xs font-medium text-[#0369A1] dark:text-[#7CEEFF] cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Attach PDF / Image / TXT</span>
            </button>
            {attachment && (
              <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2 py-1 text-[11px] text-emerald-700 dark:text-emerald-300 truncate max-w-[190px]">
                <FileText className="h-3 w-3 shrink-0" />
                <span className="truncate">{attachment.name}</span>
                <button
                  type="button"
                  onClick={() => setAttachment(null)}
                  aria-label="Remove file"
                  className="cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
          </div>

          <textarea
            rows={4}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder={activeTool.placeholder}
            className="w-full rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#040B16] p-3 text-xs leading-relaxed focus:border-[#0284C7] focus:outline-none"
          />

          <button
            type="submit"
            disabled={loading}
            data-testid="studio-generate-btn"
            className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl bg-[#0284C7] dark:bg-[#00D8FF] text-white dark:text-[#031320] text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Generating with Jarvis AI...</span>
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                <span>Run {activeTool.label}</span>
              </>
            )}
          </button>
        </form>

        {error && (
          <p className="text-xs text-red-600 dark:text-red-400">{error}</p>
        )}

        {output && (
          <div className="rounded-xl border border-[#0284C7]/25 dark:border-[#00D8FF]/25 bg-black/[0.02] dark:bg-[#040B16] p-3 space-y-2.5">
            <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-[#0F172A] dark:text-[#E2F1FF]">
              {output}
            </pre>
            <div className="flex flex-wrap items-center gap-1.5 border-t border-black/10 dark:border-white/10 pt-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(output);
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 1500);
                  } catch {
                    // Ignore
                  }
                }}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-black/10 dark:border-white/15 px-2.5 text-[11px] font-medium cursor-pointer"
              >
                {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
              <button
                type="button"
                onClick={() => onSpeakText(output.slice(0, 600))}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-black/10 dark:border-white/15 px-2.5 text-[11px] font-medium cursor-pointer"
              >
                <Volume2 className="h-3 w-3" />
                <span>Listen</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onSaveToNotes(`[${activeTool.label}] ${output.slice(0, 1200)}`);
                  setSavedNote(true);
                }}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-black/10 dark:border-white/15 px-2.5 text-[11px] font-medium cursor-pointer"
              >
                <BookmarkPlus className="h-3 w-3" />
                <span>{savedNote ? 'Saved to Notes' : 'Save Note'}</span>
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Internet Intelligence: Live Currency & Wikipedia Research */}
      <section className="rounded-2xl border border-[#0284C7]/15 dark:border-[#00D8FF]/15 bg-white/75 dark:bg-[#08172B]/80 p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Globe className="h-4 w-4 text-emerald-500" />
          <h3 className="text-sm font-semibold">Live Currency & Wikipedia Research</h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="number"
            value={curAmount}
            onChange={(e) => setCurAmount(e.target.value)}
            className="min-h-[36px] w-20 rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#040B16] px-2.5 text-xs"
          />
          <select
            value={curFrom}
            onChange={(e) => setCurFrom(e.target.value)}
            className="min-h-[36px] rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#040B16] px-2 text-xs"
          >
            {['USD', 'PKR', 'EUR', 'GBP', 'AED', 'SAR', 'INR', 'CAD', 'AUD'].map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <span className="text-xs text-[#64748B]">→</span>
          <select
            value={curTo}
            onChange={(e) => setCurTo(e.target.value)}
            className="min-h-[36px] rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#040B16] px-2 text-xs"
          >
            {['PKR', 'USD', 'EUR', 'GBP', 'AED', 'SAR', 'INR', 'CAD', 'AUD'].map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={intelBusy}
            onClick={() => void handleCurrencyConvert()}
            className="min-h-[36px] rounded-xl bg-emerald-600 px-3 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
          >
            Convert
          </button>
        </div>
        {curResult && (
          <p className="rounded-xl bg-emerald-500/10 px-3 py-2 font-mono text-xs text-emerald-700 dark:text-emerald-300">
            {curResult}
          </p>
        )}

        <form onSubmit={handleWikiLookup} className="flex gap-2 pt-1">
          <input
            type="text"
            value={wikiQuery}
            onChange={(e) => setWikiQuery(e.target.value)}
            placeholder="Wikipedia research (e.g. Allama Iqbal, Quantum Computing)"
            className="min-h-[38px] min-w-0 flex-1 rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#040B16] px-3 text-xs"
          />
          <button
            type="submit"
            disabled={intelBusy}
            className="min-h-[38px] rounded-xl bg-[#0284C7] dark:bg-[#00D8FF] px-3 text-xs font-semibold text-white dark:text-[#031320] cursor-pointer disabled:opacity-50"
          >
            Wiki
          </button>
        </form>
        {wikiResult && (
          <div className="rounded-xl border border-black/10 dark:border-white/10 bg-black/[0.02] dark:bg-[#040B16] p-3 space-y-1.5">
            <p className="text-xs font-semibold">{wikiResult.title}</p>
            <p className="text-xs leading-relaxed text-[#475569] dark:text-[#A9C7DD]">
              {wikiResult.extract}
            </p>
            {wikiResult.url && (
              <a
                href={wikiResult.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-block text-[11px] font-medium text-[#0284C7] dark:text-[#7CEEFF] hover:underline"
              >
                Source: Wikipedia ↗
              </a>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
