import { useState } from 'react';
import { Archive, Pin } from 'lucide-react';
import { useAppStore } from '../../lib/store';
import { deleteSavedChat, setAutosave, storeChat, useChatMemory, type Snapshot } from '../../lib/umbrel-chat-memory';
import { useUmbrelContext } from '../../lib/umbrel-app-context';
import { chatMemoryButton as button, chatMemoryField as input, chatMemoryMuted as muted, chatMemoryStyle as field } from '../../pages/UmbrelChatStorageSettings';

export function UmbrelChatMemory() {
  const active = useAppStore((s) => s.activeId);
  const live = useAppStore((s) => s.streamState.isStreaming);
  const app = useUmbrelContext();
  const [open, setOpen] = useState(false);
  const { ready, config, cloud, loadError, restoring, firebaseIssue, autosave, saving, saveErrors } = useChatMemory();
  if (!app) return null;
  const destination = config ? 'Firebase' : 'Umbrel';
  const paused = !!active && autosave[active] === false;
  const pending = !!active && saving[active];
  const secure = location.protocol === 'https:';
  const status = active && saveErrors[active] ? 'Could not save history'
    : paused ? 'History paused'
    : !secure ? 'History off: HTTPS required'
    : loadError ? 'Chat storage unavailable'
    : !ready ? 'Checking chat storage…'
    : restoring ? 'Restoring Firebase sign-in…'
    : config && !cloud ? firebaseIssue?.signedIn ? 'History off: Firebase database unavailable' : 'History off: sign in to Firebase'
    : pending ? `Saving to ${destination}…`
    : `History saves to ${destination}`;
  return <div className="w-full max-w-[var(--chat-max-width)] mx-auto px-4 flex flex-col items-end shrink-0 mb-1">
    <div className="flex flex-wrap justify-end items-center gap-x-2 text-xs">
      <span role="status" style={muted}>{status}</span>
      <button type="button" className={`${button} inline-flex items-center gap-1.5`} style={muted} onClick={() => setOpen((was) => !was)} aria-expanded={open}><Archive size={13} /> Chat memory</button>
    </div>
    {open && <ArchiveControls key={active || 'new'} active={active} locked={live || app.call.active || pending} callActive={app.call.active} secure={secure} />}
  </div>;
}
function ArchiveControls({ active, locked, callActive, secure }: { active: string | null; locked: boolean; callActive: boolean; secure: boolean }) {
  const { ready, config, cloud, usePins, autosave, rows, loadError, saveErrors, firebaseIssue } = useChatMemory();
  const row = (active && rows[active]) || null;
  const [pin, setPin] = useState('');
  const [title, setTitle] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const destination = config ? 'Firebase' : 'Umbrel';
  const missing = !ready || (!!config && !cloud);
  const disabled = busy || locked || missing || !secure;
  const paused = !!active && autosave[active] === false;
  const saveError = active && saveErrors[active];

  async function write(change: Partial<Snapshot>) {
    if (disabled) return;
    setBusy(true); setError(''); setNotice('');
    const app = useAppStore.getState();
    const id = active ?? app.createConversation();
    try {
      await storeChat({ ...(row || { id, title: title.trim() || 'Saved chat', pins: [], messages: null, revision: 0 }), ...change });
      setPin(''); setConfirm(false); setNotice(`Saved in ${destination}.`);
    } catch (e) {
      const detail = e instanceof Error ? e.message : 'Could not save this chat.';
      useChatMemory.setState(({ saveErrors }) => ({ saveErrors: { ...saveErrors, [id]: detail } }));
      setError(detail);
    }
    finally { setBusy(false); }
  }
  async function clearTranscript() {
    if (!row || disabled) return;
    setAutosave(row.id, false);
    if (row.pins.length) { await write({ messages: null }); return; }
    setBusy(true); setError('');
    try { await deleteSavedChat(row.id, row.revision, false); setConfirm(false); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not delete this chat.'); }
    finally { setBusy(false); }
  }
  return <section aria-label="Chat memory controls" style={field} className="mt-1 p-3 rounded-lg w-full overflow-y-auto max-h-[36vh] text-xs space-y-2">
    <p style={muted}>New chats save completed text turns to {destination} automatically. Voice transcripts save after the call ends; no recordings are saved.</p>
    {callActive && <p style={muted}>No history is written while the call is active.</p>}
    {!secure && <p role="alert">Open this app over trusted HTTPS to save chat history.</p>}
    {!!loadError && <p role="alert">Chat storage could not load: {loadError}</p>}
    {missing && config && <p style={muted}>{firebaseIssue?.signedIn ? 'Firebase is signed in but its database is unavailable. Check Settings.' : 'Sign in to Firebase in Settings.'} This chat is not saved locally.</p>}
    <div className="flex flex-wrap gap-2 items-center">
      <button type="button" className={button} style={field} disabled={locked || busy} onClick={() => {
        const app = useAppStore.getState();
        const id = active ?? app.createConversation();
        setAutosave(id, paused);
      }}>{paused ? 'Resume saving future turns' : 'Pause history saving'}</button>
      {paused && <span style={muted}>Paused or signed-out turns are never saved later.</span>}
    </div>
    {!row && <><label className="block" htmlFor="chat-memory-title">Saved chat title (optional)</label><input id="chat-memory-title" className={input} style={field} disabled={disabled} maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Saved chat" /></>}
    {!!row?.pins.length && <ul aria-label="Pinned notes for this chat">{row.pins.map((note, index) => <li key={`${index}:${note}`} className="flex items-center justify-between gap-2 py-1"><span className="break-words min-w-0">{note}</span><button type="button" className={button} style={field} disabled={disabled} aria-label={`Remove pinned note ${index + 1}`} onClick={() => { const pins = row.pins.filter((_, i) => i !== index); if (!pins.length && row.messages === null) { setBusy(true); void deleteSavedChat(row.id, row.revision, false).catch((e: Error) => setError(e.message)).finally(() => setBusy(false)); } else void write({ pins }); }}>Remove</button></li>)}</ul>}
    <form className="flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); if (pin.trim()) void write({ pins: [...(row?.pins ?? []), pin.trim()] }); }}>
      <label className="w-full" htmlFor="pin-chat-note">Note for this chat</label><input id="pin-chat-note" className={`${input} flex-1`} style={field} maxLength={500} value={pin} onChange={(e) => setPin(e.target.value)} disabled={disabled || (row?.pins.length ?? 0) >= 10} placeholder="A detail to keep with this chat" />
      <button className={`${button} flex gap-1.5 items-center`} style={field} disabled={disabled || !pin.trim() || (row?.pins.length ?? 0) >= 10} type="submit"><Pin size={12} /> Pin note</button>
    </form>
    {!!row?.pins.length && <label className="flex gap-2 items-start"><input type="checkbox" disabled={disabled} checked={active === usePins} onChange={(event) => useChatMemory.setState({ usePins: event.target.checked ? active : null })} /> Include this chat's pinned notes with prompts sent to the selected AI provider for this session.</label>}
    {row?.messages != null && <div className="flex gap-2 flex-wrap items-center">
      <span style={muted}>{row.messages.length} messages saved.</span>
      <button type="button" style={field} className={button} disabled={disabled} onClick={() => setConfirm(true)}>Delete saved history</button>
    </div>}
    {confirm && <div role="group" aria-label="Confirm delete chat history" className="space-y-1">
      <p>Remove the saved transcript from {destination} and pause future saves? Pinned notes will stay.</p>
      <div className="flex gap-2"><button type="button" className={button} style={field} disabled={disabled} onClick={() => void clearTranscript()}>Confirm delete history</button><button type="button" className={button} style={field} onClick={() => setConfirm(false)}>Cancel</button></div>
    </div>}
    {notice && <p role="status" style={muted}>{notice}</p>}
    {(error || saveError) && <p role="alert" style={{ color: 'var(--color-error)' }}>{error || saveError}</p>}
  </section>;
}
