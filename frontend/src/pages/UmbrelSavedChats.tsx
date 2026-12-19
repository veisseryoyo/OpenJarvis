import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useAppStore } from '../lib/store';
import { deleteSavedChat, listSavedChats, readSavedChat, resumeSavedChat, useChatMemory, type Snapshot, type Summary } from '../lib/umbrel-chat-memory';
import { Section } from './SettingsPage';
import { chatMemoryButton as button, chatMemoryMuted as muted, chatMemoryStyle as field } from './UmbrelChatStorageSettings';

export function UmbrelSavedChats() {
  const { ready, config, cloud, restoring, firebaseIssue } = useChatMemory();
  const streaming = useAppStore((s) => s.streamState.isStreaming);
  const [chats, setChats] = useState<Summary[]>([]);
  const [view, setView] = useState<Snapshot | null>(null);
  const [remove, setRemove] = useState<Summary | null>(null);
  const [continueChat, setContinueChat] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const canRead = ready && (!config || !!cloud) && location.protocol === 'https:';
  const destination = config ? 'Firebase' : 'Umbrel';
  useEffect(() => {
    setView(null); setChats([]); setRemove(null); setContinueChat(false);
    if (!canRead) return;
    let live = true;
    void listSavedChats().then((data) => { if (live) setChats(data); }).catch((e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [canRead, config, cloud]);
  const open = async (id: string) => {
    setBusy(true); setError(''); setView(null); setContinueChat(false); setRemove(null);
    try { setView(await readSavedChat(id)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not open chat.'); }
    finally { setBusy(false); }
  };
  const forget = async (item: Summary) => {
    setBusy(true); setError('');
    try { await deleteSavedChat(item.id, item.revision); setChats((rows) => rows.filter(({ id }) => id !== item.id)); if (view?.id === item.id) setView(null); setRemove(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not delete chat.'); }
    finally { setBusy(false); }
  };
  return <Section title="Saved chats">
    <p className="text-xs" style={muted}>Saved in {destination}. New chats save completed turns automatically unless paused. Opening a chat here never sends its contents to an AI provider.</p>
    {ready && config && !cloud && !restoring && <p className="mt-2 text-sm">{firebaseIssue?.signedIn ? 'Firebase is signed in, but the database is unavailable. Retry from ' : 'Sign in to Firebase in '}<Link className="underline" to="/settings">Settings</Link>{firebaseIssue?.signedIn ? '.' : ' to see your saved chats.'}</p>}
    {canRead && !chats.length && <p className="mt-2 text-sm">No saved chats yet.</p>}
    {canRead && <ul aria-label="Saved chat list" className="mt-2 space-y-2">{chats.map((item) => <li key={item.id} className="flex flex-wrap items-center gap-2 py-1">
      <span className="text-sm min-w-0 break-words">{item.title}</span><span className="text-xs" style={muted}>{item.pin_count} pinned {item.pin_count === 1 ? 'note' : 'notes'}{item.saved_history ? `, ${item.message_count} messages` : ', no transcript'}</span>
      <button className={button} style={field} disabled={busy} type="button" onClick={() => void open(item.id)}>View chat</button>
      <button className={button} style={field} disabled={busy || streaming} type="button" onClick={() => setRemove(item)}>Delete saved chat</button>
    </li>)}</ul>}
    {canRead && remove && <div className="rounded p-2 text-sm" style={field}><p>Delete "{remove.title}" from {destination}, including its saved notes and transcript?</p><button type="button" className={button} style={field} disabled={busy || streaming} onClick={() => void forget(remove)}>Confirm delete saved chat</button> <button type="button" className={button} style={field} onClick={() => setRemove(null)}>Cancel</button></div>}
    {canRead && view && <div className="mt-3 p-3 rounded-lg space-y-2" style={field} aria-label="Saved chat preview">
      <h3 className="font-medium text-sm break-words">{view.title}</h3>
      {!!view.pins.length && <><p className="text-xs font-medium">Pinned notes</p><ul className="list-disc ml-5 space-y-1 text-sm break-words">{view.pins.map((note, index) => <li key={index}>{note}</li>)}</ul></>}
      {view.messages?.length ? <ul className="space-y-2 max-h-72 overflow-y-auto" aria-label="Saved chat transcript">{view.messages.map((message, index) => <li key={index} className="text-sm whitespace-pre-wrap break-words"><strong>{message.role === 'user' ? 'You' : 'Jarvis'}: </strong>{message.content}</li>)}</ul> : <p className="text-xs" style={muted}>No transcript to show.</p>}
      {!continueChat ? <button type="button" className={button} style={field} disabled={streaming} onClick={() => { if (view.messages?.length) setContinueChat(true); else { resumeSavedChat(view); navigate('/'); } }}>Resume in Chat</button> : <div className="text-xs space-y-2"><p>Resume with this history? Recent saved messages will go to your currently selected AI provider when you send a new turn. Pinned notes won't be added unless you turn them on in Chat memory. Saving is paused for this reopened chat. Resume saving future turns from Chat memory if you want.</p><button type="button" className={button} disabled={streaming} style={field} onClick={() => { resumeSavedChat(view); navigate('/'); }}>Continue with saved history</button> <button type="button" className={button} style={field} onClick={() => setContinueChat(false)}>Keep viewing only</button></div>}
    </div>}
    {error && <p role="alert" className="mt-2 text-xs" style={{ color: 'var(--color-error)' }}>{error}</p>}
  </Section>;
}
