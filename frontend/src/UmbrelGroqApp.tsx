import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { KeyRound, MessageSquare, Plus, Settings2 } from 'lucide-react';
import { Link, Navigate, Route, Routes } from 'react-router';
import { Toaster } from './components/ui/sonner';
import { ChatPage } from './pages/ChatPage';
import { fetchModels } from './lib/api';
import { useAppStore } from './lib/store';
import './umbrel-groq.css';

const setupPath = '/api/groq/settings';

async function getStatus(init?: RequestInit): Promise<{ configured: boolean }> {
  const response = await fetch(setupPath, { cache: 'no-store', credentials: 'same-origin', ...init });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error?.message || 'Open the app through your Umbrel dashboard and sign in.');
  }
  const data = await response.json();
  if (typeof data?.configured !== 'boolean') throw new Error('Could not read the Groq settings.');
  return data;
}

function GroqSettings({ configured, onChange }: {
  configured: boolean;
  onChange: (configured: boolean) => Promise<void>;
}) {
  const [pending, setPending] = useState(false);
  const [key, setKey] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const secure = window.location.protocol === 'https:';

  async function update(method: 'PUT' | 'DELETE', value?: string) {
    setError('');
    setNotice('');
    setPending(true);
    try {
      const data = await getStatus({
        method,
        headers: { 'Content-Type': 'application/json', 'X-OpenJarvis-Settings': '1' },
        ...(value ? { body: JSON.stringify({ key: value }) } : {}),
      });
      setKey('');
      await onChange(data.configured);
      setNotice(data.configured ? 'Key verified and saved. Chat is ready.' : 'Key removed.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update Groq settings.');
    } finally {
      setPending(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (secure && key.trim() && !pending) void update('PUT', key.trim());
  }

  return (
    <section className="oj-groq-card" aria-labelledby="groq-heading">
      <div className="oj-groq-kicker"><KeyRound size={16} /> CONNECTION</div>
      <h1 id="groq-heading">Groq settings</h1>
      <p>Use your own Groq key. OpenJarvis runs on Umbrel; when you send a message, Groq gets the message and its conversation context to generate a reply.</p>
      <div className="oj-groq-label"><span className={configured ? 'ready' : ''} />{configured ? 'Key saved' : 'No key saved'}</div>
      {!secure && <p role="alert">Open this app over trusted HTTPS from the Umbrel dashboard before entering a key.</p>}
      <form onSubmit={save}>
        <label htmlFor="groq-key">{configured ? 'Replace API key' : 'Groq API key'}</label>
        <input id="groq-key" type="password" placeholder="gsk_…" autoComplete="off" spellCheck={false}
          maxLength={254} value={key} disabled={pending || !secure} onChange={(e) => setKey(e.target.value)} />
        <div className="oj-groq-actions">
          <button type="submit" className="oj-groq-primary" disabled={pending || !secure || !key.trim()}>{pending ? 'Working…' : 'Verify & save'}</button>
          {configured && <button type="button" disabled={pending || !secure} onClick={() => void update('DELETE')}>Remove key</button>}
          {configured && <Link to="/">Back to chat</Link>}
        </div>
      </form>
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      <small>The key is saved on Umbrel, not in this browser, and is never shown after saving.</small>
    </section>
  );
}

export default function UmbrelGroqApp() {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  const models = useAppStore((s) => s.models);
  const selected = useAppStore((s) => s.selectedModel);
  const setSelected = useAppStore((s) => s.setSelectedModel);
  const isStreaming = useAppStore((s) => s.streamState.isStreaming);
  const conversations = useAppStore((s) => s.conversations);
  const activeId = useAppStore((s) => s.activeId);
  const selectConversation = useAppStore((s) => s.selectConversation);
  const update = useCallback(async (status: boolean) => {
    setConfigured(status);
    setError('');
    const store = useAppStore.getState();
    store.setModels([]);
    if (status) {
      try {
        const list = await fetchModels();
        store.setModels(list);
        if (!list.length) setError('No supported chat model is available on this account.');
      } catch {
        setError('Could not load the Groq models. Check the key in Settings.');
      }
    }
  }, []);

  useEffect(() => {
    void getStatus().then((data) => update(data.configured)).catch((e: Error) => setError(e.message));
  }, [update]);

  function newChat() {
    const store = useAppStore.getState();
    if (store.messages.length && selected) store.createConversation(selected);
  }

  return (
    <div className="oj-groq-shell">
      <header className="oj-groq-header">
        <Link className="oj-groq-brand" to="/" aria-label="OpenJarvis home"><MessageSquare size={18} /> OpenJarvis <span>GROQ</span></Link>
        <nav aria-label="App">
          {configured && models.length > 0 && <select aria-label="Chat model" value={selected} disabled={isStreaming} onChange={(e) => setSelected(e.target.value)}>
            {models.map((model) => <option key={model.id} value={model.id}>{model.id.replace(/^openai\//, '')}</option>)}
          </select>}
          {configured && conversations.length > 1 && <select aria-label="Conversation" value={activeId || ''} disabled={isStreaming} onChange={(e) => selectConversation(e.target.value)}>
            {conversations.map((conversation) => <option key={conversation.id} value={conversation.id}>{conversation.title || 'New chat'}</option>)}
          </select>}
          {configured && models.length > 0 && <Link to="/" onClick={newChat}><Plus size={16} /><span>New chat</span></Link>}
          <Link to="/settings"><Settings2 size={16} /><span>Settings</span></Link>
        </nav>
      </header>
      <main className="oj-groq-main">
        <Routes>
          <Route path="/settings" element={<GroqSettings configured={configured === true} onChange={update} />} />
          <Route path="/" element={error ? <section className="oj-groq-card"><h1>Chat unavailable</h1><p role="alert">{error}</p><Link to="/settings">Open Settings</Link></section>
            : configured === null || (configured && !models.length) ? <p className="oj-groq-loading" role="status">Loading…</p>
            : configured ? <ChatPage /> : <Navigate to="/settings" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <Toaster position="bottom-right" />
    </div>
  );
}
