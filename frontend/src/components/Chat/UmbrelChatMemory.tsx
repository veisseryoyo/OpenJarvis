import { useState } from 'react';
import { Archive, Pin } from 'lucide-react';
import { useAppStore } from '../../lib/store';
import { deleteSavedChat, setAutosave, snapshotMessages, storeChat, useChatMemory, type Snapshot } from '../../lib/umbrel-chat-memory';
import { useUmbrelContext } from '../../lib/umbrel-app-context';
import { chatMemoryButton as button, chatMemoryField as input, chatMemoryMuted as muted, chatMemoryStyle as field } from '../../pages/UmbrelChatStorageSettings';

export function UmbrelChatMemory() {
  const active = useAppStore((s) => s.activeId);
  const live = useAppStore((s) => s.streamState.isStreaming);
  const app = useUmbrelContext();
  const [open, setOpen] = useState(false);
  if (!app) return null;
  return <div className="w-full max-w-[var(--chat-max-width)] mx-auto px-4 flex flex-col items-end shrink-0 mb-1">
    <button type="button" className={`${button} inline-flex items-center gap-1.5`} style={muted} onClick={() => setOpen((was) => !was)} aria-expanded={open}><Archive size={13} /> Chat memory</button>
    {open && <ArchiveControls key={active || 'new'} active={active} locked={live || app.call.active} />}
  </div>;
}
function ArchiveControls({ active, locked }: { active: string | null; locked: boolean }) {
  const { ready, config, cloud, usePins, autosave, rows } = useChatMemory();
  const row = (active && rows[active]) || null;
  const messages = useAppStore((s) => s.messages);
  const [pin, setPin] = useState('');
  const [title, setTitle] = useState('');
  const [confirm, setConfirm] = useState<'save' | 'delete' | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const destination = config ? 'Firebase' : 'Umbrel';
  const missing = !ready || (!!config && !cloud);
  const disabled = busy || locked || missing || location.protocol !== 'https:';

  async function write(change: Partial<Snapshot>, auto?: boolean) {
    if (disabled) return;
    setBusy(true); setError(''); setNotice('');
    const app = useAppStore.getState();
    const id = active ?? app.createConversation();
    try {
      await storeChat({ ...(row || { id, title: title.trim() || 'Saved chat', pins: [], messages: null, revision: 0 }), ...change });
      if (auto !== undefined) setAutosave(id, auto);
      setPin(''); setConfirm(null); setNotice(`Saved in ${destination}.`);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save this chat.'); }
    finally { setBusy(false); }
  }
  async function clearTranscript() {
    if (!row || disabled) return;
    if (row.pins.length) { await write({ messages: null }, false); return; }
    setBusy(true); setError('');
    try { await deleteSavedChat(row.id, row.revision, false); setConfirm(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not delete this chat.'); }
    finally { setBusy(false); }
  }
  return <section aria-label="Chat memory controls" style={field} className="mt-1 p-3 rounded-lg w-full overflow-y-auto max-h-[36vh] text-xs space-y-2">
    <p style={muted}>Save to {destination}. Pins and transcript are separate. {missing && config ? 'Sign in to Firebase in Settings first.' : ''}</p>
    {!row && <><label className="block" htmlFor="chat-memory-title">Saved chat title (optional)</label><input id="chat-memory-title" className={input} style={field} disabled={disabled} maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Saved chat" /></>}
    {!!row?.pins.length && <ul aria-label="Pinned notes for this chat">{row.pins.map((note, index) => <li key={`${index}:${note}`} className="flex items-center justify-between gap-2 py-1"><span className="break-words min-w-0">{note}</span><button type="button" className={button} style={field} disabled={disabled} aria-label={`Remove pinned note ${index + 1}`} onClick={() => { const pins = row.pins.filter((_, i) => i !== index); if (!pins.length && row.messages === null) { setBusy(true); void deleteSavedChat(row.id, row.revision, false).catch((e: Error) => setError(e.message)).finally(() => setBusy(false)); } else void write({ pins }); }}>Remove</button></li>)}</ul>}
    <form className="flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); if (pin.trim()) void write({ pins: [...(row?.pins ?? []), pin.trim()] }); }}>
      <label className="w-full" htmlFor="pin-chat-note">Note for this chat</label><input id="pin-chat-note" className={`${input} flex-1`} style={field} maxLength={500} value={pin} onChange={(e) => setPin(e.target.value)} disabled={disabled || (row?.pins.length ?? 0) >= 10} placeholder="A detail to keep with this chat" />
      <button className={`${button} flex gap-1.5 items-center`} style={field} disabled={disabled || !pin.trim() || (row?.pins.length ?? 0) >= 10} type="submit"><Pin size={12} /> Pin note</button>
    </form>
    {!!row?.pins.length && <label className="flex gap-2 items-start"><input type="checkbox" disabled={disabled} checked={active === usePins} onChange={(event) => useChatMemory.setState({ usePins: event.target.checked ? active : null })} /> Include this chat's pinned notes with prompts sent to the selected AI provider for this session.</label>}
    <div className="flex gap-2 flex-wrap items-center">
      {row?.messages == null ? <button type="button" style={field} className={button} disabled={disabled} onClick={() => setConfirm('save')}>Save chat history</button> : <>
        <span style={muted}>{row.messages.length} messages saved.</span>
        <button type="button" style={field} className={button} disabled={disabled} onClick={() => { if (!active) return; if (autosave[active]) setAutosave(active, false); else setConfirm('save'); }}>{active && autosave[active] ? 'Pause history saving' : 'Save new turns'}</button>
        <button type="button" style={field} className={button} disabled={disabled} onClick={() => setConfirm('delete')}>Delete saved history</button>
      </>}
    </div>
    {confirm && <div role="group" aria-label="Confirm chat history" className="space-y-1">
      <p>{confirm === 'save' ? `Save ${snapshotMessages(messages).length} current text messages and future turns in ${destination} for this chat? No recordings are saved.` : `Remove the saved transcript from ${destination}? Pinned notes will stay.`}</p>
      <div className="flex gap-2"><button type="button" className={button} style={field} disabled={disabled} onClick={() => confirm === 'save' ? void write({ messages: snapshotMessages(messages) }, true) : void clearTranscript()}>{confirm === 'save' ? 'Confirm save history' : 'Confirm delete history'}</button><button type="button" className={button} style={field} onClick={() => setConfirm(null)}>Cancel</button></div>
    </div>}
    {notice && <p role="status" style={muted}>{notice}</p>}
    {error && <p role="alert" style={{ color: 'var(--color-error)' }}>{error}</p>}
  </section>;
}
