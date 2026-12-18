import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Brain, Key, Monitor, Moon, Sun } from 'lucide-react';
import { UmbrelHomeSettings } from './UmbrelHomeSettings';
import { Section, SettingRow } from './SettingsPage';
import { useUmbrelContext } from '../lib/umbrel-app-context';
import { consoleFetch, type Language, type Note } from '../lib/umbrel-voice';
import { useAppStore } from '../lib/store';

const descriptionColor = { color: 'var(--color-text-tertiary)' };
const fieldStyle = { background: 'var(--color-bg-secondary)', color: 'var(--color-text)', border: '1px solid var(--color-border)' };
const buttonClass = 'inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed';

function Page({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-10">
      <div className="max-w-2xl mx-auto">
        <header className="mb-6">
          <h1 className="text-lg font-semibold" style={{ color: 'var(--color-text)' }}>{title}</h1>
          <p className="text-sm mt-1" style={descriptionColor}>{subtitle}</p>
        </header>
        <div className="flex flex-col gap-4">{children}</div>
      </div>
    </div>
  );
}

export function UmbrelSettings() {
  const app = useUmbrelContext();
  const theme = useAppStore((s) => s.settings.theme);
  const update = useAppStore((s) => s.updateSettings);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const secure = location.protocol === 'https:';
  if (!app) return null;
  const save = async (method: 'PUT' | 'DELETE') => {
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await consoleFetch('/api/groq/settings', {
        method, ...(method === 'PUT' ? { body: JSON.stringify({ key: key.trim() }) } : {}),
      });
      const data = await response.json() as { configured: boolean };
      setKey('');
      await app.refresh(data.configured);
      setNotice(data.configured ? 'Groq key verified and saved on Umbrel.' : 'Groq key removed.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not update the connection.'); }
    finally { setBusy(false); }
  };
  return (
    <Page title="Settings" subtitle="Configure your OpenJarvis experience">
      <Section title="Appearance">
        <SettingRow label="Theme" description="Choose how OpenJarvis looks on this device">
          <div className="flex gap-1">
            {[{ value: 'light', Icon: Sun }, { value: 'dark', Icon: Moon }, { value: 'system', Icon: Monitor }].map(({ value, Icon }) => (
              <button key={value} type="button" aria-label={`${value} theme`} aria-pressed={theme === value}
                className="rounded-md p-2 cursor-pointer" style={theme === value ? { ...fieldStyle, color: 'var(--color-accent)' } : fieldStyle}
                onClick={() => update({ theme: value as typeof theme })}><Icon size={14} /></button>
            ))}
          </div>
        </SettingRow>
      </Section>
      <Section title="API Keys">
        <SettingRow label="Groq" description="Chat, speech recognition and spoken replies">
          <span className="flex items-center gap-1.5 text-xs whitespace-nowrap" style={descriptionColor}>
            <Key size={13} /> {app.configured ? 'Key saved' : 'No key saved'}
          </span>
        </SettingRow>
        <form className="mt-3" onSubmit={(event) => { event.preventDefault(); if (secure && key.trim() && !busy) void save('PUT'); }}>
          <label className="block text-xs mb-1.5" htmlFor="groq-key">{app.configured ? 'Replace Groq API key' : 'Groq API key'}</label>
          <div className="flex flex-wrap gap-2">
            <input id="groq-key" type="password" placeholder="gsk_…" autoComplete="off" spellCheck={false} maxLength={254} value={key}
              disabled={!secure || busy} onChange={(event) => setKey(event.target.value)} className="flex-1 min-w-28 rounded-lg px-3 py-1.5 text-xs" style={fieldStyle} />
            <button className={buttonClass} style={fieldStyle} disabled={!secure || !key.trim() || busy} type="submit">{busy ? 'Working…' : 'Verify & save'}</button>
            {app.configured && <button className={buttonClass} style={fieldStyle} disabled={!secure || busy} type="button" onClick={() => void save('DELETE')}>Remove key</button>}
          </div>
        </form>
        <p className="mt-3 text-xs" style={descriptionColor}>Use your own Groq key. The app stores it on Umbrel. During calls Groq receives recordings and chat for inference.</p>
        {!secure && <p role="alert" className="mt-2 text-xs" style={{ color: 'var(--color-error)' }}>Open through Umbrel over trusted HTTPS before entering a key.</p>}
        {error && <p role="alert" className="mt-2 text-xs" style={{ color: 'var(--color-error)' }}>{error}</p>}
        {notice && <p role="status" className="mt-2 text-xs" style={{ color: 'var(--color-success)' }}>{notice}</p>}
      </Section>
      <Section title="Voice">
        <SettingRow label="Speech language" description="Auto-detect or select what you'll speak">
          <select aria-label="Speech language" className="rounded-lg px-2 py-1.5 text-xs" style={fieldStyle} value={app.language} onChange={(event) => app.setLanguage(event.target.value as Language)}>
            <option value="auto">Auto</option><option value="en">English</option><option value="he">עברית</option><option value="ar">العربية</option>
          </select>
        </SettingRow>
        <p className="mt-3 text-xs" style={descriptionColor}>Groq speaks English and Saudi Arabic. For Hebrew, an installed offline voice can read replies; otherwise they appear as text.</p>
      </Section>
      <UmbrelHomeSettings />
      <Section title="Memory">
        <SettingRow label="Saved notes" description="Stored on Umbrel, separate from the temporary chat transcript">
          <Link className={buttonClass} style={fieldStyle} to="/memory"><Brain size={13} /> Manage</Link>
        </SettingRow>
      </Section>
    </Page>
  );
}

export function UmbrelMemory() {
  const app = useUmbrelContext();
  const [notes, setNotes] = useState<Note[]>([]);
  const [status, setStatus] = useState('Loading saved notes…');
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<number | null>(null);
  const secure = location.protocol === 'https:';
  useEffect(() => {
    const controller = new AbortController();
    void consoleFetch('/api/memory', { signal: controller.signal }).then(async (response) => {
      const data = await response.json() as { notes: Note[] };
      if (!controller.signal.aborted) { setNotes(data.notes); setStatus(''); }
    }).catch((e: Error) => { if (!controller.signal.aborted) { setError(e.message); setStatus(''); } });
    return () => controller.abort();
  }, []);
  if (!app) return null;
  const add = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!secure || !value.trim() || busy) return;
    setError(''); setBusy(true);
    try {
      const response = await consoleFetch('/api/memory', { method: 'POST', body: JSON.stringify({ text: value.trim() }) });
      const saved = await response.json() as Note;
      setNotes((rows) => [saved, ...rows.filter((note) => note.id !== saved.id)]);
      setValue(''); setStatus('Saved on Umbrel.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save the note.'); }
    finally { setBusy(false); }
  };
  const forget = async (note: Note) => {
    setBusy(true); setError('');
    try {
      await consoleFetch(`/api/memory/${note.id}`, { method: 'DELETE' });
      setNotes((rows) => rows.filter((row) => row.id !== note.id));
      setConfirm(null); setStatus('Note forgotten.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not forget the note.'); }
    finally { setBusy(false); }
  };
  return (
    <Page title="Memory" subtitle="See and manage what OpenJarvis remembers">
      <Section title="Recall">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={app.recall} onChange={(event) => app.setRecall(event.target.checked)} /> Recall saved notes during this session</label>
        <p className="mt-2 text-xs" style={descriptionColor}>When on, relevant notes may be sent to Groq with your chat. Forget removes a note on Umbrel, not context already sent to Groq.</p>
      </Section>
      <Section title="Saved notes">
        <form onSubmit={add}>
          <label className="block text-xs mb-1.5" htmlFor="memory-note">Note to remember</label>
          <textarea id="memory-note" rows={2} maxLength={500} value={value} disabled={!secure || busy} onChange={(event) => setValue(event.target.value)} className="w-full resize-y rounded-lg px-3 py-2 text-sm" style={fieldStyle} placeholder="A preference or detail OpenJarvis should recall" />
          <button className={`${buttonClass} mt-2`} style={fieldStyle} disabled={!secure || busy || !value.trim()} type="submit">Save note</button>
        </form>
        {!secure && <p role="alert" className="mt-2 text-xs" style={{ color: 'var(--color-error)' }}>Open over trusted HTTPS to edit memory.</p>}
        <ul className="mt-3" aria-label="Stored memory notes">
          {notes.map((note) => <li key={note.id} className="py-3 flex flex-wrap justify-between items-start gap-2" style={{ borderTop: '1px solid var(--color-border)' }}>
            <p className="text-sm break-words min-w-0 max-w-full" dir="auto">{note.text}</p>
            {confirm === note.id ? <div className="flex gap-2">
              <button className={buttonClass} style={{ ...fieldStyle, color: 'var(--color-error)' }} type="button" disabled={busy} onClick={() => void forget(note)}>Confirm forget</button>
              <button className={buttonClass} style={fieldStyle} type="button" onClick={() => setConfirm(null)}>Cancel</button>
            </div> : <button className={buttonClass} style={fieldStyle} type="button" disabled={!secure || busy} onClick={() => setConfirm(note.id)}>Forget</button>}
          </li>)}
        </ul>
        {!notes.length && !status.startsWith('Loading') && <p className="text-xs" style={descriptionColor}>No notes yet.</p>}
        {status && <p role="status" className="mt-2 text-xs" style={descriptionColor}>{status}</p>}
        {error && <p role="alert" className="mt-2 text-xs" style={{ color: 'var(--color-error)' }}>{error}</p>}
      </Section>
    </Page>
  );
}
