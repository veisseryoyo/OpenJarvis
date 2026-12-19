import { useState, type FormEvent } from 'react';
import { Section } from './SettingsPage';
import { loginFirebase, logoutFirebase, retryFirebase, updateFirebase, useChatMemory } from '../lib/umbrel-chat-memory';

const field = { background: 'var(--color-bg-secondary)', color: 'var(--color-text)', border: '1px solid var(--color-border)' };
export const chatMemoryField = 'rounded-lg min-w-0 px-3 py-2 text-sm w-full';
export const chatMemoryButton = 'rounded-lg px-3 py-1.5 text-xs cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed';
export const chatMemoryMuted = { color: 'var(--color-text-secondary)' };
export const chatMemoryStyle = field;

export function UmbrelChatStorageSettings() {
  const { ready, config, cloud, loadError, restoring, firebaseIssue } = useChatMemory();
  const [projectId, setProjectId] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [appId, setAppId] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [approved, setApproved] = useState(false);
  const [editing, setEditing] = useState(false);
  const [remove, setRemove] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const secure = location.protocol === 'https:';
  const perform = async (event: FormEvent | null, action: () => Promise<void>) => {
    event?.preventDefault();
    if (!secure || busy) return;
    setBusy(true); setError('');
    try { await action(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not update chat storage.'); }
    finally { setBusy(false); setPassword(''); }
  };
  return <Section title="Chat memory storage">
    <p className="text-sm" role="status">{loadError ? 'Chat storage unavailable' : !ready ? 'Checking chat storage…' : config ? (restoring ? 'Restoring Firebase sign-in…' : cloud ? 'Firebase connected on this browser' : firebaseIssue?.signedIn ? 'Firebase signed in, chat storage unavailable' : 'Firebase selected, sign in to use saved chats') : 'Saved chats stay on this Umbrel'}</p>
    <p className="text-xs mt-1 mb-3" style={chatMemoryMuted}>New chat history saves here automatically unless you pause it. Audio never saves. The storage choice applies to this Umbrel app. Global notes, AI keys, Fish Audio and Home Assistant are separate.</p>
    {config && !editing && <p className="text-xs mb-2" style={chatMemoryMuted}>Project: {config.projectId}. No files are copied between Umbrel and Firebase when you switch. This browser remembers your Firebase sign-in. Use a trusted device, and sign out when finished on a shared one.</p>}
    {ready && config && !editing && !restoring && !cloud && !firebaseIssue?.signedIn && <form className="grid gap-2" onSubmit={(event) => void perform(event, () => loginFirebase(config, email.trim(), password))}>
      <label className="text-xs" htmlFor="firebase-email">Firebase account email</label>
      <input className={chatMemoryField} id="firebase-email" style={field} type="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} maxLength={254} required />
      <label className="text-xs" htmlFor="firebase-password">Firebase account password</label>
      <input className={chatMemoryField} id="firebase-password" style={field} type="password" autoComplete="off" value={password} onChange={(event) => setPassword(event.target.value)} maxLength={256} required />
      <button className={chatMemoryButton} style={field} disabled={busy || !secure} type="submit">Sign in to Firebase</button>
    </form>}
    {config && !editing && !restoring && (cloud || firebaseIssue?.signedIn) && <div className="flex flex-wrap gap-2">
      {firebaseIssue?.signedIn && <button type="button" className={chatMemoryButton} style={field} disabled={busy || !secure} onClick={() => void perform(null, () => retryFirebase(config))}>Retry database connection</button>}
      <button type="button" className={chatMemoryButton} style={field} disabled={busy} onClick={() => void perform(null, () => logoutFirebase())}>Sign out of Firebase</button>
    </div>}
    {ready && editing ? <form className="grid gap-2 mt-3" onSubmit={(event) => void perform(event, () => updateFirebase({ projectId: projectId.trim(), apiKey: apiKey.trim(), appId: appId.trim() }))}>
      <p className="text-xs" style={chatMemoryMuted}>Use the values from your Firebase Web app config. Do not paste a Google service account key or password here. Set up a Firestore database, enable email/password sign-in and restrict the rules to your owner UID first.</p>
      <label className="text-xs" htmlFor="firebase-project">Firebase project ID</label>
      <input className={chatMemoryField} style={field} id="firebase-project" value={projectId} onChange={(event) => setProjectId(event.target.value)} maxLength={30} required />
      <label className="text-xs" htmlFor="firebase-api">Firebase Web API key</label>
      <input className={chatMemoryField} style={field} id="firebase-api" value={apiKey} onChange={(event) => setApiKey(event.target.value)} maxLength={39} required />
      <label className="text-xs" htmlFor="firebase-app">Firebase Web app ID</label>
      <input className={chatMemoryField} style={field} id="firebase-app" value={appId} onChange={(event) => setAppId(event.target.value)} maxLength={100} required />
      <label className="text-xs flex gap-2 items-start"><input type="checkbox" checked={approved} onChange={(event) => setApproved(event.target.checked)} /> Use this Firebase project for new chat saves. Saved data will be stored by Google. Existing archives will not be copied. This reloads the app, so finish any unsaved chat first.</label>
      <div className="flex gap-2"><button className={chatMemoryButton} style={field} disabled={busy || !secure || !approved} type="submit">Use Firebase for saved chats</button><button className={chatMemoryButton} style={field} type="button" onClick={() => setEditing(false)}>Cancel</button></div>
    </form> : ready && <div className="flex gap-2 flex-wrap mt-3">
      <button className={chatMemoryButton} style={field} type="button" disabled={busy || !secure} onClick={() => { setEditing(true); setApproved(false); if (config) { setProjectId(config.projectId); setApiKey(config.apiKey); setAppId(config.appId); } }}> {config ? 'Change Firebase project' : 'Set up optional Firebase'}</button>
      {config && !remove && <button className={chatMemoryButton} style={field} type="button" disabled={busy || !secure} onClick={() => setRemove(true)}>Use Umbrel storage instead</button>}
    </div>}
    {remove && config && <div className="mt-2 text-xs"><p>Reload and use Umbrel again? This does not delete anything from Firebase. Sign in and delete any cloud chats before switching if you want them removed.</p><button className={`${chatMemoryButton} mt-1`} style={field} disabled={busy} type="button" onClick={() => void perform(null, () => updateFirebase(null))}>Confirm switch to Umbrel</button> <button className={chatMemoryButton} style={field} type="button" onClick={() => setRemove(false)}>Cancel</button></div>}
    {firebaseIssue && !error && !editing && <div className="text-xs mt-3 rounded-lg p-3 space-y-1" role="alert" style={field}>
      <p className="text-sm font-medium" style={{ color: 'var(--color-error)' }}>{firebaseIssue.heading}</p>
      <p>{firebaseIssue.advice}</p>
      {firebaseIssue.signedIn && <p style={chatMemoryMuted}>No need to re-enter your password. Once fixed, choose Retry database connection.</p>}
      <p style={chatMemoryMuted}>Error label: {firebaseIssue.label}</p>
    </div>}
    {loadError && <p role="alert" className="text-xs mt-2">{loadError} Try reloading this HTTPS page.</p>}
    {error && <p className="text-xs mt-2" role="alert" style={{ color: 'var(--color-error)' }}>{error}</p>}
  </Section>;
}
