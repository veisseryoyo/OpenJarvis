import { useEffect, useState, type FormEvent } from 'react';
import { Key, Volume2 } from 'lucide-react';
import { useUmbrelContext } from '../lib/umbrel-app-context';
import { consoleFetch } from '../lib/umbrel-voice';
import { providers, type Provider, type ProviderSettings } from '../lib/umbrel-providers';
import { Section } from './SettingsPage';

const field = { background: 'var(--color-bg-secondary)', color: 'var(--color-text)', border: '1px solid var(--color-border)' };
const label = { color: 'var(--color-text-secondary)' };
const fieldClass = 'w-full min-w-0 rounded-lg px-3 py-2 text-xs';
const button = 'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed';

function fields(kind: Provider) {
  const value = providers[kind];
  return { configured: false, provider: kind, base_url: value.base, model: value.model, stt: value.stt, tts: value.tts, voice: value.voice };
}

export function UmbrelProviderSettings() {
  const app = useUmbrelContext();
  const active = app?.provider;
  const [form, setForm] = useState<ProviderSettings>(() => fields('groq'));
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [auditing, setAuditing] = useState(false);
  const [billing, setBilling] = useState(false);
  const [trusted, setTrusted] = useState(false);
  const [catalog, setCatalog] = useState<string[]>([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const secure = location.protocol === 'https:';
  useEffect(() => {
    if (!active) return;
    setForm(active.configured ? { ...active, model: active.model || providers[active.provider].model } : fields(active.provider));
  }, [active]);
  if (!app || !active) return null;
  const chosen = providers[form.provider];
  const isRouter = form.provider === 'openrouter';
  const same = active.configured && active.provider === form.provider && active.base_url.replace(/\/+$/, '') === form.base_url.trim().replace(/\/+$/, '');
  const canSave = secure && !busy && !!form.model.trim() && (!!key.trim() || same)
    && (isRouter || billing) && (form.provider !== 'custom' || (trusted && !!form.base_url.trim()));

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await consoleFetch('/api/ai/settings', { method: 'PUT', body: JSON.stringify({
        ...form, key: key.trim(), trusted, allow_provider_usage: billing,
      }) });
      const next = await response.json() as ProviderSettings;
      setKey('');
      await app?.refresh(next);
      setNotice('Model found and settings saved. The first request checks key access.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save the provider settings.'); }
    finally { setBusy(false); }
  }

  async function remove() {
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await consoleFetch('/api/ai/settings', { method: 'DELETE' });
      await app?.refresh(await response.json() as ProviderSettings);
      setKey(''); setNotice('Provider credentials removed from Umbrel.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not remove the provider.'); }
    finally { setBusy(false); }
  }

  async function loadFree() {
    setAuditing(true); setError('');
    try {
      const response = await consoleFetch('/api/ai/openrouter-free');
      const data = await response.json() as { data: string[] };
      setCatalog(data.data);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load free models.'); }
    finally { setAuditing(false); }
  }

  return <Section title="AI provider">
    <p className="mb-3 text-xs" style={label}>Use your own key. You choose which provider receives chats and, when enabled, voice audio. The key is stored on Umbrel. Switching providers starts a new session so previous chats do not go to the new provider.</p>
    <p className="flex items-center gap-1.5 my-2 text-xs" style={label}><Key size={13} />{active.configured ? `Saved: ${providers[active.provider].name}` : 'No API key saved'}</p>
    <form onSubmit={(event) => void save(event)} className="flex flex-col gap-2.5">
      <label htmlFor="provider-choice" className="text-xs">Provider</label>
      <select id="provider-choice" className={fieldClass} style={field} value={form.provider} onChange={(event) => {
        const choice = event.target.value as Provider;
        setForm(choice === active.provider && active.configured ? { ...active, model: active.model || providers[choice].model } : fields(choice));
        setBilling(false); setTrusted(false); setNotice(''); setError(''); setKey('');
      }}>
        {Object.entries(providers).map(([id, item]) => <option key={id} value={id}>{item.name}</option>)}
      </select>
      <label htmlFor="provider-base" className="text-xs">OpenAI-compatible base URL</label>
      <input id="provider-base" className={fieldClass} style={field} type="url" maxLength={240} placeholder="https://provider.example/v1/" value={form.base_url}
        readOnly={form.provider !== 'custom'} onChange={(event) => { setForm({ ...form, base_url: event.target.value }); setTrusted(false); }} />
      {form.provider === 'custom' && <label className="flex gap-2 text-xs items-start" style={label}>
        <input className="mt-0.5" type="checkbox" checked={trusted} onChange={(event) => setTrusted(event.target.checked)} /> I trust this HTTPS provider to receive this key and my prompts.
      </label>}
      <label htmlFor="provider-key" className="text-xs">Provider API key</label>
      <input id="provider-key" className={fieldClass} style={field} type="password" autoComplete="off" maxLength={2048} disabled={!secure} value={key}
        placeholder={same ? 'Leave blank to keep the saved key' : 'Paste the provider account owner’s key'} onChange={(event) => setKey(event.target.value)} />
      <label htmlFor="provider-chat-model" className="text-xs">Chat model ID</label>
      <div className="flex flex-wrap gap-2">
        {isRouter ? <select className={`${fieldClass} flex-1`} id="provider-chat-model" style={field} value={form.model} onChange={(event) => setForm({ ...form, model: event.target.value })}>
          {[...new Set(['openrouter/free', ...(form.model.endsWith(':free') ? [form.model] : []), ...catalog])].map((id) => <option key={id} value={id}>{id}</option>)}
        </select> : <input id="provider-chat-model" className={`${fieldClass} flex-1`} style={field} value={form.model} maxLength={160} placeholder="Exact model ID from your provider" onChange={(event) => setForm({ ...form, model: event.target.value })} />}
        {isRouter && <button className={button} type="button" style={field} disabled={auditing} onClick={() => void loadFree()}>{auditing ? 'Loading…' : 'Load free models'}</button>}
      </div>
      <div className="rounded-lg p-3 flex flex-col gap-2" style={field}>
        <p className="flex items-center gap-1.5 text-xs font-medium"><Volume2 size={14} /> Voice in English</p>
        {isRouter ? <p className="text-xs" style={label}>Free chat only. No paid model fallback. No verified free cloud transcription route, so calls are off for this preset.</p>
          : !chosen.audio ? <p className="text-xs" style={label}>Chat only. This Gemini compatibility path does not provide the voice endpoints this app uses.</p>
          : <>
            <label className="text-xs" htmlFor="provider-stt">Speech-to-text model</label>
            <input id="provider-stt" className={fieldClass} style={field} value={form.stt} maxLength={160} placeholder="Leave blank for typing only" onChange={(event) => setForm({ ...form, stt: event.target.value })} />
            <label className="text-xs" htmlFor="provider-tts">Text-to-speech model</label>
            <input id="provider-tts" className={fieldClass} style={field} value={form.tts} maxLength={160} placeholder="Leave blank for a local device voice or text" onChange={(event) => setForm({ ...form, tts: event.target.value, voice: event.target.value ? form.voice : '' })} />
            {form.tts && <><label className="text-xs" htmlFor="provider-voice">Voice ID, if required</label>
              <input id="provider-voice" className={fieldClass} style={field} value={form.voice} maxLength={160} onChange={(event) => setForm({ ...form, voice: event.target.value })} /></>}
            <p className="text-xs" style={label}>{form.stt ? 'Cloud mic input configured when saved.' : 'Mic calls off until you choose a compatible transcription model.'} {form.tts ? 'AI-generated cloud speech requires the provider to support the chosen model.' : 'Replies use an installed offline English voice if available, otherwise text.'}</p>
            {form.provider === 'openai' && <p className="text-xs" style={label}>OpenAI's legacy Speech models are scheduled to retire January 6, 2027. Realtime voice is not part of this compatible endpoint.</p>}
          </>}
      </div>
      {!isRouter && <label className="flex gap-2 text-xs items-start" style={label}>
        <input className="mt-0.5" type="checkbox" checked={billing} onChange={(event) => setBilling(event.target.checked)} /> I want to use this provider and understand requests may be billed to its account.
      </label>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={button} style={field} disabled={!canSave}>{busy ? 'Working…' : 'Check model & save'}</button>
        {active.configured && <button type="button" className={button} style={field} disabled={!secure || busy} onClick={() => void remove()}>Remove saved key</button>}
      </div>
    </form>
    {!secure && <p role="alert" className="mt-2 text-xs" style={{ color: 'var(--color-error)' }}>Use trusted Umbrel HTTPS to save a key.</p>}
    {notice && <p role="status" className="mt-2 text-xs" style={{ color: 'var(--color-success)' }}>{notice}</p>}
    {error && <p role="alert" className="mt-2 text-xs" style={{ color: 'var(--color-error)' }}>{error}</p>}
  </Section>;
}
