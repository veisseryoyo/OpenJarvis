import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { AudioLines, Database, KeyRound, Keyboard, Mic, PhoneOff, Radio, Settings2, Waves } from 'lucide-react';
import { consoleFetch, useJarvisCall, type Language, type Note, type Phase } from './lib/umbrel-voice';
import './umbrel-groq.css';

type Screen = 'console' | 'memory' | 'settings';
type Message = { role: 'user' | 'assistant'; content: string };
type Model = { id: string };
const labels: Record<Phase, string> = {
  standby: 'Standby', connecting: 'Opening microphone', listening: 'Listening',
  transcribing: 'Transcribing', thinking: 'Thinking', speaking: 'Speaking', muted: 'Muted',
};
const languageNames: Record<Language, string> = { auto: 'Auto', en: 'English', he: 'עברית', ar: 'العربية' };

function StatusDot({ ready }: { ready: boolean }) {
  return <span className={ready ? 'jc-dot jc-dot-on' : 'jc-dot'} aria-hidden="true" />;
}

function VoiceCore({ phase, level }: { phase: Phase; level: number }) {
  const isIdle = phase === 'standby';
  return (
    <div className="jc-core" data-phase={phase} style={{ '--signal': level } as CSSProperties} aria-hidden="true">
      <svg className="jc-circuit" viewBox="0 0 384 384" fill="none">
        <circle cx="192" cy="192" r="165" stroke="currentColor" strokeOpacity=".23" strokeDasharray="1.5 6.9" strokeWidth="3" />
        <circle cx="192" cy="192" r="149" stroke="currentColor" strokeOpacity=".16" />
        <circle className="jc-orbit-a" cx="192" cy="192" r="149" stroke="currentColor" strokeOpacity=".8" strokeDasharray="90 56 14 222 65 260 99 132" strokeWidth="2" />
        <circle className="jc-orbit-b" cx="192" cy="192" r="123" stroke="currentColor" strokeOpacity=".56" strokeDasharray="69 21 18 245 69 21 18 311" strokeWidth="5" />
        <circle cx="192" cy="192" r="105" stroke="currentColor" strokeOpacity=".24" />
        <path d="M192 7v13m0 344v13M7 192h13m344 0h13" stroke="currentColor" strokeWidth="2" opacity=".65" />
        <path d="M61 103H35l-12-12H0m323 190h26l12 12h23M103 323v26l-12 12v23M281 61V35l12-12V0" stroke="currentColor" opacity=".24" />
      </svg>
      <div className="jc-heart"><span>{isIdle ? <svg width="53" height="53" viewBox="0 0 54 54" fill="none"><path d="M27 5 47 16v22L27 49 7 38V16L27 5Z" stroke="currentColor" strokeWidth="1.4" /><circle cx="27" cy="27" r="11" stroke="currentColor" strokeWidth="1.4" /><circle cx="27" cy="27" r="3" fill="currentColor" /></svg> : <AudioLines size={54} strokeWidth={1.35} />}</span></div>
      <div className="jc-meter">{[.18, .36, .25, .67, .5, .88, 1, .65, .39, .76, .44, .24, .36].map((height, index) => <i key={index} style={{ '--bar': height, '--index': index } as CSSProperties} />)}</div>
    </div>
  );
}

function ConnectionSettings({ ready, onConfigured, language, setLanguage }: {
  ready: boolean; onConfigured: (state: boolean) => Promise<void>;
  language: Language; setLanguage: (language: Language) => void;
}) {
  const [key, setKey] = useState('');
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const secure = location.protocol === 'https:';
  const save = async (method: 'PUT' | 'DELETE') => {
    setWorking(true); setError(''); setNotice('');
    try {
      const response = await consoleFetch('/api/groq/settings', {
        method, ...(method === 'PUT' ? { body: JSON.stringify({ key: key.trim() }) } : {}),
      });
      const data = await response.json() as { configured: boolean };
      setKey('');
      await onConfigured(data.configured);
      setNotice(data.configured ? 'Key verified. Jarvis is ready to connect.' : 'Key removed from Umbrel.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update the connection.');
    } finally { setWorking(false); }
  };
  return (
    <section className="jc-panel" aria-labelledby="connections">
      <p className="jc-label"><KeyRound size={16} /> CONNECTION</p>
      <h1 id="connections">Groq access</h1>
      <p>The Groq account owner enters their key here. Umbrel saves it locally. While you talk, audio goes to Groq for transcription and chat goes to Groq for inference. Groq can also speak English or Arabic replies.</p>
      <div className="jc-settings-status"><StatusDot ready={ready} />{ready ? 'Key saved' : 'No key saved'}</div>
      <form onSubmit={(event) => { event.preventDefault(); if (secure && key.trim() && !working) void save('PUT'); }}>
        <label htmlFor="groq-key">{ready ? 'Replace Groq API key' : 'Groq API key'}</label>
        <input id="groq-key" type="password" placeholder="gsk_…" autoComplete="off" spellCheck={false} maxLength={254} value={key}
          disabled={!secure || working} onChange={(event) => setKey(event.target.value)} />
        <div className="jc-actions">
          <button className="jc-button jc-primary" disabled={!secure || !key.trim() || working} type="submit">{working ? 'Working…' : 'Verify & save'}</button>
          {ready && <button className="jc-button" disabled={!secure || working} type="button" onClick={() => void save('DELETE')}>Remove key</button>}
        </div>
      </form>
      {!secure && <p role="alert" className="jc-error">Open the app through Umbrel over trusted HTTPS before entering a key.</p>}
      {notice && <p role="status" className="jc-notice">{notice}</p>}
      {error && <p role="alert" className="jc-error">{error}</p>}
      <div className="jc-divider" />
      <label htmlFor="voice-language">Speech language</label>
      <select id="voice-language" value={language} onChange={(event) => setLanguage(event.target.value as Language)}>
        {Object.entries(languageNames).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
      <p className="jc-small">Hebrew replies use an installed offline voice if your device has one. If not, Hebrew replies appear as text. Quotas and billing remain with the Groq account.</p>
    </section>
  );
}

function MemoryScreen({ enabled, onEnabled }: { enabled: boolean; onEnabled: (enabled: boolean) => void }) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [status, setStatus] = useState('Loading saved notes…');
  const [value, setValue] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [pendingRemoval, setPendingRemoval] = useState<number | null>(null);
  const secure = location.protocol === 'https:';
  useEffect(() => {
    const controller = new AbortController();
    void consoleFetch('/api/memory', { signal: controller.signal }).then(async (response) => {
      const data = await response.json() as { notes: Note[] };
      if (!controller.signal.aborted) { setNotes(data.notes); setStatus(''); }
    }).catch((e: Error) => { if (!controller.signal.aborted) { setError(e.message); setStatus(''); } });
    return () => controller.abort();
  }, []);
  const add = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!secure || !value.trim() || working) return;
    setError(''); setWorking(true);
    try {
      const response = await consoleFetch('/api/memory', { method: 'POST', body: JSON.stringify({ text: value.trim() }) });
      const saved = await response.json() as Note;
      setNotes((rows) => [saved, ...rows.filter((note) => note.id !== saved.id)]);
      setValue('');
      setStatus('Saved on Umbrel.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save the note.'); }
    finally { setWorking(false); }
  };
  const forget = async (note: Note) => {
    setWorking(true); setError('');
    try {
      await consoleFetch(`/api/memory/${note.id}`, { method: 'DELETE' });
      setNotes((rows) => rows.filter((row) => row.id !== note.id));
      setPendingRemoval(null); setStatus('Note forgotten.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not forget the note.'); }
    finally { setWorking(false); }
  };
  return (
    <section className="jc-panel" aria-labelledby="memory-heading">
      <p className="jc-label"><Database size={16} /> UMBREL STORAGE</p>
      <h1 id="memory-heading">Memory</h1>
      <p>Save what you want Jarvis to remember. Notes stay here after a restart. With Recall on, Jarvis can send matching notes to Groq as context. The call transcript is temporary and is not saved. Forget removes the local note, not any context already sent to Groq.</p>
      <label className="jc-toggle"><input type="checkbox" checked={enabled} onChange={(event) => onEnabled(event.target.checked)} /> Recall saved notes during this session</label>
      <form onSubmit={add}>
        <label htmlFor="memory-note">Note to remember</label>
        <textarea id="memory-note" rows={2} maxLength={500} value={value} disabled={!secure || working} onChange={(event) => setValue(event.target.value)} placeholder="A preference or detail you want Jarvis to recall" />
        <button className="jc-button jc-primary" type="submit" disabled={!secure || !value.trim() || working}>Save note</button>
      </form>
      {!secure && <p role="alert" className="jc-error">Open over trusted HTTPS to edit memory.</p>}
      <div className="jc-divider" />
      <div className="jc-memory-heading"><h2>Saved notes</h2><span>{notes.length} / 200</span></div>
      {!notes.length && <p>No notes yet.</p>}
      <ul className="jc-notes">
        {notes.map((note) => <li key={note.id}>
          <p dir="auto">{note.text}</p>
          {pendingRemoval === note.id ? <div className="jc-actions">
            <button type="button" className="jc-button jc-danger" disabled={working} onClick={() => void forget(note)}>Confirm forget</button>
            <button type="button" className="jc-button" onClick={() => setPendingRemoval(null)}>Cancel</button>
          </div> : <button type="button" className="jc-button" disabled={!secure || working} onClick={() => setPendingRemoval(note.id)}>Forget</button>}
        </li>)}
      </ul>
      {status && <p className="jc-notice" role="status">{status}</p>}
      {error && <p className="jc-error" role="alert">{error}</p>}
    </section>
  );
}

export default function UmbrelGroqApp() {
  const [screen, setScreen] = useState<Screen>('console');
  const [configured, setConfigured] = useState(false);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState('');
  const [models, setModels] = useState<Model[]>([]);
  const [model, setModel] = useState('');
  const [language, setLanguage] = useState<Language>('auto');
  const [recall, setRecall] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const history = useRef<Message[]>([]);
  const [typed, setTyped] = useState(false);
  const [text, setText] = useState('');
  const [typing, setTyping] = useState(false);
  const typedRequest = useRef<AbortController | null>(null);
  const transcript = useRef<HTMLDivElement | null>(null);

  const onConfigured = useCallback(async (state: boolean) => {
    setConfigured(state); setError('');
    if (!state) { setModels([]); setModel(''); return; }
    try {
      const response = await consoleFetch('/v1/models');
      const data = await response.json() as { data: Model[] };
      setModels(data.data);
      setModel((old) => data.data.some((item) => item.id === old) ? old : (data.data[0]?.id ?? ''));
      if (!data.data.length) setError('No supported chat model is available on this Groq account.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not read available models.'); }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void consoleFetch('/api/groq/settings', { signal: controller.signal }).then(async (response) => {
      const data = await response.json() as { configured: boolean };
      if (!controller.signal.aborted) await onConfigured(data.configured);
    }).catch((e: Error) => { if (!controller.signal.aborted) setError(e.message); })
      .finally(() => { if (!controller.signal.aborted) setChecking(false); });
    return () => { controller.abort(); typedRequest.current?.abort(); };
  }, [onConfigured]);

  const reply = useCallback(async (prompt: string, signal: AbortSignal, voice: boolean) => {
    if (!model) throw new Error('No Groq model is selected.');
    const turn: Message = { role: 'user', content: prompt.trim() };
    const previous = history.current.filter((line) => line.content.trim()).slice(-18);
    setMessages([...previous, turn]);
    const response = await consoleFetch('/v1/chat/completions', {
      method: 'POST', signal, body: JSON.stringify({
        model,
        messages: [{ role: 'system', content: voice
          ? 'You are Jarvis, a calm and practical voice assistant. Respond in the user’s language. Speak naturally, no markdown, and keep each reply short, typically one or two sentences.'
          : 'You are Jarvis, a calm and practical assistant. Respond in the user’s language.' }, ...previous, turn],
        stream: false, temperature: 0.55, max_tokens: voice ? 512 : 1200, use_memory: recall,
      }),
    });
    const data = await response.json();
    const answer = data?.choices?.[0]?.message?.content?.trim();
    if (!answer || typeof answer !== 'string') throw new Error('Groq did not return a reply.');
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    history.current = [...previous, turn, { role: 'assistant', content: answer }];
    setMessages(history.current);
    return answer;
  }, [model, recall]);
  const canCall = configured && !!model && !typing && screen === 'console';
  const call = useJarvisCall(canCall, language, reply);
  const phase = typing ? 'thinking' : call.phase;
  useEffect(() => { transcript.current?.scrollTo({ top: transcript.current.scrollHeight }); }, [messages]);

  function go(next: Screen) {
    if (next !== 'console') { call.end(); typedRequest.current?.abort(); }
    setScreen(next);
  }

  async function sendText(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!text.trim() || call.active || typing || !model) return;
    setTyping(true); setError('');
    const controller = new AbortController();
    typedRequest.current = controller;
    try { await reply(text, controller.signal, false); setText(''); }
    catch (e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Message failed.'); }
    finally { typedRequest.current = null; setTyping(false); }
  }

  const showSetup = !configured && !checking;
  const signal = call.active ? labels[phase] : configured && model ? 'Groq connected' : configured ? 'Key saved · Check connection' : checking ? 'Checking connection' : 'Groq not connected';
  const last = messages.slice(-10);
  return (
    <div className="jc-shell">
      <header className="jc-header">
        <button type="button" onClick={() => go('console')} className="jc-brand" aria-label="Jarvis console">
          <span className="jc-logo"><Radio size={20} /></span><span><strong>JARVIS</strong><small>UMBREL&nbsp; / &nbsp;VOICE</small></span>
        </button>
        <nav aria-label="Jarvis sections">
          <button type="button" className="jc-nav" aria-pressed={screen === 'console'} onClick={() => go('console')}><Waves size={16} /> Console</button>
          <button type="button" className="jc-nav" aria-pressed={screen === 'memory'} onClick={() => go('memory')}><Database size={16} /> Memory</button>
          <button type="button" className="jc-nav" aria-pressed={screen === 'settings'} onClick={() => go('settings')}><Settings2 size={16} /> Settings</button>
        </nav>
        <span className="jc-header-status"><StatusDot ready={configured} />{signal}</span>
      </header>
      <main className="jc-main">
        {screen === 'settings' ? <ConnectionSettings ready={configured} onConfigured={onConfigured} language={language} setLanguage={setLanguage} />
          : screen === 'memory' ? <MemoryScreen enabled={recall} onEnabled={setRecall} /> : (
            <section className="jc-stage" aria-labelledby="voice-heading">
              <aside className="jc-detail jc-detail-l" aria-label="Connection details">
                <span className="jc-label">01 / LINK</span><strong>Groq</strong><small>{model ? 'Ready for voice' : configured ? 'Check settings' : 'Key required'}</small>
              </aside>
              <aside className="jc-detail jc-detail-r" aria-label="Memory status">
                <span className="jc-label">02 / MEMORY</span><strong>On Umbrel</strong><small>{recall ? 'Recall enabled' : 'Recall off'}</small>
              </aside>
              <VoiceCore phase={phase} level={call.level} />
              <div className="jc-center">
                <span className="jc-label">VOICE CONSOLE</span>
                <h1 id="voice-heading">{call.active || typing ? labels[phase] : 'Jarvis on standby'}</h1>
                <p>{showSetup ? 'Connect a Groq key to start a voice call.'
                  : phase === 'listening' ? 'Speak naturally. A short pause sends your turn.'
                  : call.active ? 'Your microphone pauses while Jarvis replies.'
                  : 'Start a call, ask a question, and hear Jarvis reply.'}</p>
                <div className="jc-controls">
                  {showSetup ? <button type="button" className="jc-button jc-primary" onClick={() => go('settings')}><KeyRound size={17} /> Set up Groq</button>
                    : call.active ? <>
                      <button type="button" className="jc-button jc-danger" onClick={call.end}><PhoneOff size={17} /> End call</button>
                      {phase === 'listening' && <button type="button" className="jc-button" onClick={call.finish}>Finish turn</button>}
                      {phase === 'speaking' && <button type="button" className="jc-button" onClick={call.interrupt}>Interrupt</button>}
                    </> : <button type="button" className="jc-button jc-primary" disabled={!canCall || checking} onClick={() => void call.start()}><Mic size={17} /> Start call</button>}
                </div>
                {(call.error || error) && <p className="jc-error" role="alert">{call.error || error}</p>}
              </div>
              <section className="jc-transcript" aria-label="Conversation transcript">
                <div className="jc-transcript-bar">
                  <span className="jc-label">SESSION TRANSCRIPT</span>
                  {model && <select aria-label="Chat model" value={model} disabled={call.active || typing} onChange={(event) => setModel(event.target.value)}>
                    {models.map(({ id }) => <option key={id} value={id}>{id.replace(/^openai\//, '')}</option>)}
                  </select>}
                  <button type="button" className="jc-icon" onClick={() => setTyped((old) => !old)} disabled={call.active || !configured} aria-label={typed ? 'Hide text input' : 'Type instead'} title="Type instead"><Keyboard size={18} /></button>
                </div>
                <div className="jc-lines" aria-live="polite" ref={transcript}>
                  {last.length ? last.map((line, index) => <p key={index}><span>{line.role === 'user' ? 'YOU' : 'JARVIS'}</span><span dir="auto">{line.content}</span></p>) : <p className="jc-empty">No conversation yet. Audio is not saved by this app.</p>}
                </div>
                {typed && !call.active && model && <form className="jc-type" onSubmit={(event) => void sendText(event)}>
                  <input aria-label="Message Jarvis" value={text} maxLength={3500} onChange={(event) => setText(event.target.value)} placeholder="Message Jarvis" />
                  <button className="jc-button" type="submit" disabled={!text.trim() || typing}>Send</button>
                </form>}
                <button className="jc-clear" type="button" disabled={!last.length || call.active || typing} onClick={() => { history.current = []; setMessages([]); }}>Clear transcript</button>
              </section>
            </section>
          )}
      </main>
      <footer className="jc-footer"><span>OPENJARVIS / UMBREL EDITION</span><span>GROQ INFERENCE · MIC OFF BETWEEN CALLS</span></footer>
    </div>
  );
}
