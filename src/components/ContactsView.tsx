import React, {useState} from 'react';
import {
  Phone,
  MessageCircle,
  MessageSquare,
  Plus,
  Trash2,
  Pencil,
  Check,
  X,
  Download,
  Search,
} from 'lucide-react';
import {Contact} from '../types';
import {
  buildSmsUrl,
  buildTelUrl,
  buildWhatsAppUrl,
} from '../services/deviceHardware';

interface ContactsViewProps {
  contacts: Contact[];
  onAddContact: (contact: Omit<Contact, 'id'>) => void;
  onUpdateContact: (contact: Contact) => void;
  onDeleteContact: (id: string) => void;
  onQuickWhatsAppCommand: (contact: Contact) => void;
}

export const ContactsView: React.FC<ContactsViewProps> = ({
  contacts,
  onAddContact,
  onUpdateContact,
  onDeleteContact,
  onQuickWhatsAppCommand,
}) => {
  const [query, setQuery] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [aliases, setAliases] = useState('');
  const [relation, setRelation] = useState('Family');
  const [importNotice, setImportNotice] = useState<string | null>(null);

  const supportsContactPicker =
    typeof navigator !== 'undefined' &&
    'contacts' in navigator &&
    typeof (navigator as unknown as {contacts?: {select?: unknown}}).contacts
      ?.select === 'function';

  const resetForm = () => {
    setName('');
    setPhone('');
    setAliases('');
    setRelation('Family');
    setEditingId(null);
    setShowForm(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !phone.trim()) return;
    const parsedAliases = aliases
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (editingId) {
      onUpdateContact({
        id: editingId,
        name: name.trim(),
        phone: phone.trim(),
        aliases: parsedAliases,
        relation: relation.trim() || 'Contact',
      });
    } else {
      onAddContact({
        name: name.trim(),
        phone: phone.trim(),
        aliases: parsedAliases,
        relation: relation.trim() || 'Contact',
      });
    }
    resetForm();
  };

  const handleEditStart = (contact: Contact) => {
    setEditingId(contact.id);
    setName(contact.name);
    setPhone(contact.phone);
    setAliases(contact.aliases.join(', '));
    setRelation(contact.relation || 'Contact');
    setShowForm(true);
  };

  const handlePhoneImport = async () => {
    setImportNotice(null);
    if (!supportsContactPicker) {
      setImportNotice(
        'Phone contact import works in Chrome on Android. You can add contacts manually below.'
      );
      return;
    }
    try {
      const picker = (
        navigator as unknown as {
          contacts: {
            select: (
              props: string[],
              opts?: {multiple?: boolean}
            ) => Promise<Array<{name?: string[]; tel?: string[]}>>;
          };
        }
      ).contacts;
      const picked = await picker.select(['name', 'tel'], {multiple: true});
      let added = 0;
      for (const entry of picked) {
        const contactName = entry.name?.[0]?.trim();
        const contactTel = entry.tel?.[0]?.trim();
        if (contactName && contactTel) {
          onAddContact({
            name: contactName,
            phone: contactTel,
            aliases: [],
            relation: 'Phone Contact',
          });
          added++;
        }
      }
      if (added > 0) {
        setImportNotice(`Imported ${added} contact${added > 1 ? 's' : ''} from phone.`);
      }
    } catch {
      setImportNotice('Contact selection was cancelled or unavailable.');
    }
  };

  const filtered = contacts.filter((c) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      c.name.toLowerCase().includes(q) ||
      c.phone.toLowerCase().includes(q) ||
      c.aliases.some((a) => a.toLowerCase().includes(q))
    );
  });

  return (
    <section className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            Voice Directory & Contacts
          </h2>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Save phone numbers with Urdu or English nicknames so Jarvis resolves commands like &ldquo;Ammi ko direct call karo&rdquo;, &ldquo;Ammi ko SMS bhejo&rdquo;, or &ldquo;Ali ko WhatsApp karo&rdquo;.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {supportsContactPicker && (
            <button
              type="button"
              onClick={handlePhoneImport}
              className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-xl border border-zinc-300 dark:border-zinc-700 px-3.5 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
            >
              <Download className="h-4 w-4" />
              <span>Import Phone</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (showForm && !editingId) {
                resetForm();
              } else {
                setEditingId(null);
                setName('');
                setPhone('');
                setAliases('');
                setRelation('Family');
                setShowForm(true);
              }
            }}
            className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-xl bg-[#E5A23C] px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-[#D4912B] transition-colors"
          >
            <Plus className="h-4 w-4" />
            <span>Add Contact</span>
          </button>
        </div>
      </div>

      {importNotice && (
        <p className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12161E] px-4 py-3 text-xs text-zinc-600 dark:text-zinc-300">
          {importNotice}
        </p>
      )}

      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12161E] p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              {editingId ? 'Edit Contact' : 'New Voice Contact'}
            </h3>
            <button
              type="button"
              onClick={resetForm}
              aria-label="Cancel contact form"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1.5">
                Name
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Ammi, Ali Bhai"
                className="w-full min-h-[44px] rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-[#0A0C10] px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:border-[#E5A23C] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1.5">
                Phone Number (with country code for WhatsApp)
              </label>
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+923001234567"
                className="w-full min-h-[44px] rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-[#0A0C10] px-3.5 py-2 font-mono text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:border-[#E5A23C] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1.5">
                Voice Aliases (comma separated)
              </label>
              <input
                type="text"
                value={aliases}
                onChange={(e) => setAliases(e.target.value)}
                placeholder="Mom, Ami, Mother"
                className="w-full min-h-[44px] rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-[#0A0C10] px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:border-[#E5A23C] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1.5">
                Group
              </label>
              <input
                type="text"
                value={relation}
                onChange={(e) => setRelation(e.target.value)}
                placeholder="Family, Friend, Work"
                className="w-full min-h-[44px] rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-[#0A0C10] px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:border-[#E5A23C] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={resetForm}
              className="min-h-[44px] rounded-xl border border-zinc-300 dark:border-zinc-700 px-4 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-zinc-900 dark:bg-zinc-100 px-4 py-2 text-xs font-semibold text-white dark:text-zinc-900 hover:opacity-90"
            >
              <Check className="h-4 w-4" />
              <span>{editingId ? 'Save Changes' : 'Save Contact'}</span>
            </button>
          </div>
        </form>
      )}

      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search contacts by name, alias, or number..."
          className="w-full min-h-[46px] rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12161E] pl-10 pr-4 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:border-[#E5A23C] focus:outline-none"
        />
      </div>

      <div className="overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12161E] divide-y divide-zinc-100 dark:divide-zinc-800/80">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-zinc-500 dark:text-zinc-400">
            No matching contacts. Add a contact above so Jarvis can call or message them by voice.
          </div>
        ) : (
          filtered.map((contact) => (
            <div
              key={contact.id}
              className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  <span className="truncate">{contact.name}</span>
                  {contact.relation && (
                    <>
                      <span aria-hidden="true" className="text-zinc-400">
                        ·
                      </span>
                      <span className="text-xs font-normal text-zinc-500 dark:text-zinc-400">
                        {contact.relation}
                      </span>
                    </>
                  )}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                  <span className="font-mono tabular-nums">{contact.phone}</span>
                  {contact.aliases.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">
                        Also answers to: {contact.aliases.join(', ')}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <a
                  href={buildTelUrl(contact.phone)}
                  aria-label={`Call ${contact.name}`}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-emerald-600/12 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-600/20 transition-colors"
                >
                  <Phone className="h-3.5 w-3.5" />
                  <span>Call</span>
                </a>
                <a
                  href={buildSmsUrl(contact.phone, '')}
                  aria-label={`SMS ${contact.name}`}
                  data-testid={`contact-sms-${contact.id}`}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-sky-500/12 px-3 py-2 text-xs font-medium text-sky-700 dark:text-sky-400 hover:bg-sky-500/20 transition-colors"
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  <span>SMS</span>
                </a>
                <a
                  href={buildWhatsAppUrl(contact.phone, 'Assalam o Alaikum')}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`WhatsApp ${contact.name}`}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 px-3 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  <span>WhatsApp</span>
                </a>
                <button
                  type="button"
                  onClick={() => onQuickWhatsAppCommand(contact)}
                  className="hidden sm:inline-flex min-h-[44px] items-center rounded-xl border border-zinc-200 dark:border-zinc-700 px-2.5 py-2 text-xs text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                >
                  Draft AI
                </button>
                <button
                  type="button"
                  onClick={() => handleEditStart(contact)}
                  aria-label={`Edit ${contact.name}`}
                  className="flex h-11 w-11 items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100"
                >
                  <Pencil className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteContact(contact.id)}
                  aria-label={`Delete ${contact.name}`}
                  className="flex h-11 w-11 items-center justify-center rounded-xl text-zinc-500 hover:bg-red-500/10 hover:text-red-500"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
};
