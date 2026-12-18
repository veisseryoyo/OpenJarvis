import { useEffect, useState, type FormEvent } from 'react';
import { Home, RefreshCw } from 'lucide-react';
import { Section } from './SettingsPage';
import { useUmbrelContext } from '../lib/umbrel-app-context';
import { consoleFetch } from '../lib/umbrel-voice';
import type { HomeStatus, Light } from '../lib/umbrel-home';

const field = { background: 'var(--color-bg-secondary)', color: 'var(--color-text)', border: '1px solid var(--color-border)' };
const fieldClass = 'rounded-lg px-3 py-2 text-xs';
const buttonClass = 'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed';
const description = { color: 'var(--color-text-secondary)' };

export function UmbrelHomeSettings() {
  const app = useUmbrelContext();
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [lights, setLights] = useState<Light[] | null>(null);
  const [selected, setSelected] = useState(new Set<string>());
  const [acceptHttp, setAcceptHttp] = useState(false);
  const [working, setWorking] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const connected = app?.home.status.connected ?? false;
  const savedUrl = app?.home.status.url ?? '';
  useEffect(() => { if (savedUrl) setUrl(savedUrl); }, [savedUrl]);
  if (!app) return null;
  const { home } = app;
  const secure = location.protocol === 'https:';
  const cleartext = url.trim().toLowerCase().startsWith('http:');
  const allowed = secure && !!url.trim() && !!token.trim() && (!cleartext || acceptHttp) && !working;

  async function work(run: () => Promise<void>) {
    setError(''); setStatus(''); setWorking(true);
    try { await run(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not update Home Assistant.'); }
    finally { setWorking(false); }
  }

  function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!allowed) return;
    void work(async () => {
      const response = await consoleFetch('/api/home/settings', { method: 'PUT', body: JSON.stringify({ url: url.trim(), token: token.trim(), accept_http: acceptHttp }) });
      const result = await response.json() as HomeStatus & { lights: Light[] };
      setToken(''); home.cancel(); home.setStatus(result); setLights(result.lights); setSelected(new Set());
      setStatus('Connected. Select the lights you want OpenJarvis to control.');
    });
  }

  function list() {
    void work(async () => {
      const response = await consoleFetch('/api/home/entities');
      const data = await response.json() as { lights: Light[] };
      setLights(data.lights); setSelected(new Set(home.status.approved.map((light) => light.id)));
    });
  }

  function save() {
    if (!secure || working || selected.size > 24) return;
    void work(async () => {
      const response = await consoleFetch('/api/home/allowlist', { method: 'PUT', body: JSON.stringify({ ids: [...selected] }) });
      home.cancel(); home.setStatus(await response.json()); setStatus('Approved lights updated. No lights were changed.');
    });
  }

  function disconnect() {
    if (!secure || working) return;
    void work(async () => {
      const response = await consoleFetch('/api/home/settings', { method: 'DELETE' });
      home.cancel(); home.setStatus(await response.json()); setLights(null); setSelected(new Set()); setToken('');
      setStatus('Home Assistant disconnected. Revoke the token in Home Assistant if it is no longer used.');
    });
  }

  return (
    <Section title="Home Assistant">
      <p className="mb-2 text-xs" style={description}>Ask the Home Assistant owner to create a dedicated, local-only non-admin user. Its token is <strong>not limited to these lights</strong> by Home Assistant, so keep it on Umbrel and never share it. OpenJarvis only turns selected individual lights on or off, after confirmation by someone signed in to this Umbrel app.</p>
      <p className="mb-3 text-xs" style={description}>Voice commands and spoken device names go to the selected AI provider for transcription. Ordinary chat also goes to that provider. Light matching and control stay local; the HA token and full device list are never sent to an AI provider.</p>
      <form className="flex flex-col gap-2" onSubmit={connect}>
        <label className="text-xs" htmlFor="ha-url">Local Home Assistant URL</label>
        <input className={fieldClass} style={field} id="ha-url" type="url" autoComplete="url" placeholder="http://homeassistant.local:8123" maxLength={200} value={url} disabled={working || !secure} onChange={(event) => { setUrl(event.target.value); setAcceptHttp(false); }} />
        <label className="text-xs" htmlFor="ha-token">{connected ? 'Replace Home Assistant token' : 'Home Assistant access token'}</label>
        <input className={fieldClass} style={field} id="ha-token" type="password" autoComplete="off" maxLength={2300} value={token} disabled={working || !secure} onChange={(event) => setToken(event.target.value)} />
        {cleartext && <label className="flex items-start gap-2 text-xs" style={description}>
          <input className="mt-0.5" type="checkbox" checked={acceptHttp} onChange={(event) => setAcceptHttp(event.target.checked)} />
          I understand HTTP does not encrypt the Home Assistant token on my local network.
        </label>}
        <div className="flex flex-wrap items-center gap-2">
          <button className={buttonClass} style={field} type="submit" disabled={!allowed}><Home size={13} /> Connect and find lights</button>
          {connected && <>
            <button className={buttonClass} style={field} type="button" disabled={working} onClick={list}><RefreshCw size={13} /> Load lights</button>
            <button className={buttonClass} style={{ ...field, color: 'var(--color-error)' }} type="button" onClick={disconnect} disabled={!secure || working}>Disconnect</button>
          </>}
        </div>
      </form>
      <p className="mt-3 text-xs" style={description}>{connected ? `${home.status.approved.length} approved ${home.status.approved.length === 1 ? 'light' : 'lights'}. Try “turn on kitchen lamp” using an approved light's exact name.` : 'Home Assistant is not connected. Enter its local .local address or private IPv4 address.'}</p>
      {lights !== null && <fieldset className="mt-3 rounded-lg px-3 py-2" style={field}>
        <legend className="px-1 text-xs">Approve lights</legend>
        <div className="max-h-44 overflow-auto">
          {lights.length === 0 && <p className="text-xs" style={description}>No readable lights found.</p>}
          {lights.map((light) => <label key={light.id} className="flex items-start gap-2 py-1 text-xs cursor-pointer">
            <input className="mt-0.5" type="checkbox" checked={selected.has(light.id)} disabled={working || !secure} onChange={(event) => {
              const next = new Set(selected);
              if (event.target.checked) next.add(light.id); else next.delete(light.id);
              setSelected(next);
            }} />
            <span>{light.name} <small style={description}>({light.id})</small></span>
          </label>)}
        </div>
        <button className={`${buttonClass} mt-2`} style={field} type="button" onClick={save} disabled={!secure || working || selected.size > 24}>Save approved lights ({selected.size}/24)</button>
      </fieldset>}
      {!secure && <p role="alert" className="mt-2 text-xs" style={{ color: 'var(--color-error)' }}>Open OpenJarvis over trusted HTTPS to set up Home Assistant.</p>}
      {status && <p role="status" className="mt-2 text-xs" style={{ color: 'var(--color-success)' }}>{status}</p>}
      {error && <p role="alert" className="mt-2 text-xs" style={{ color: 'var(--color-error)' }}>{error}</p>}
    </Section>
  );
}
