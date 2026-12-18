import { useEffect, useState, type FormEvent } from 'react';
import { AudioLines } from 'lucide-react';
import { useUmbrelContext } from '../lib/umbrel-app-context';
import { consoleFetch } from '../lib/umbrel-voice';
import { Section } from './SettingsPage';

const field = { background: 'var(--color-bg-secondary)', color: 'var(--color-text)', border: '1px solid var(--color-border)' };
const button = 'rounded-lg px-3 py-1.5 text-xs cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed';

export function UmbrelFishSettings() {
  const app = useUmbrelContext();
  const [key, setKey] = useState('');
  const [voice, setVoice] = useState('');
  const [savedVoice, setSavedVoice] = useState('');
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const secure = location.protocol === 'https:';
  useEffect(() => {
    const controller = new AbortController();
    void consoleFetch('/api/voice/fish', { signal: controller.signal }).then(async (response) => {
      const data = await response.json() as { voice_id: string };
      if (!controller.signal.aborted) { setVoice(data.voice_id); setSavedVoice(data.voice_id); }
    }).catch(() => {});
    return () => controller.abort();
  }, []);
  if (!app) return null;
  const id = voice.trim().toLowerCase();
  const validVoice = !id || /^[0-9a-f]{32}$/.test(id);
  const canSave = secure && !pending && validVoice && (!!key.trim() || (app.fishEnabled && id !== savedVoice));

  async function update(method: 'PUT' | 'DELETE') {
    if (!secure || pending || (method === 'PUT' && !canSave)) return;
    setPending(true); setNotice(''); setError('');
    try {
      const response = await consoleFetch('/api/voice/fish', { method, ...(method === 'PUT' ? { body: JSON.stringify({ key: key.trim(), voice_id: id }) } : {}) });
      const data = await response.json() as { enabled: boolean; voice_id: string };
      app?.setFishEnabled(data.enabled); setKey(''); setVoice(data.voice_id); setSavedVoice(data.voice_id);
      setNotice(data.enabled ? 'Fish Audio free output saved. The first playback checks key and voice access.' : 'Fish Audio key removed from Umbrel.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not update Fish Audio.'); }
    finally { setPending(false); }
  }

  return <Section title="Fish Audio (free spoken replies)">
    <p className="mb-2 text-xs" style={{ color: 'var(--color-text-secondary)' }}>Optional English output with Fish Audio's free <strong>s3-pro-free</strong> model. No paid Fish model or transcription. An owner-provided Fish Audio key is needed. Free output has fair-use limits. The reply text is sent to Fish Audio to make AI-generated speech.</p>
    <p className="mb-2 flex items-center gap-1.5 text-xs"><AudioLines size={13} />{app.fishEnabled ? 'Fish Audio free output enabled' : 'No Fish Audio key saved'}</p>
    <form onSubmit={(event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void update('PUT'); }}>
      <label className="block text-xs mb-1.5" htmlFor="fish-key">Fish Audio API key</label>
      <input id="fish-key" className="rounded-lg w-full px-3 py-2 text-xs mb-2" style={field} type="password" autoComplete="off" placeholder={app.fishEnabled ? 'Leave blank to keep the saved key' : 'sk-fish-…'} maxLength={2048} value={key} disabled={!secure || pending} onChange={(event) => setKey(event.target.value)} />
      <label className="block text-xs mb-1.5" htmlFor="fish-voice">Fish Audio voice ID (optional)</label>
      <input id="fish-voice" className="rounded-lg w-full px-3 py-2 text-xs mb-2" style={field} type="text" autoComplete="off" spellCheck={false} maxLength={32} placeholder="Leave blank for Fish Audio’s default voice" value={voice} disabled={!secure || pending} aria-invalid={!validVoice} onChange={(event) => setVoice(event.target.value)} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={button} style={field} disabled={!canSave}>Save Fish Audio settings</button>
        {app.fishEnabled && <button className={button} type="button" style={field} disabled={!secure || pending} onClick={() => void update('DELETE')}>Remove Fish Audio key</button>}
      </div>
    </form>
    <p className="mt-2 text-xs" style={{ color: 'var(--color-text-secondary)' }}>Fish Audio speaks typed replies with the speaker button. For live calls, the selected AI provider must also support microphone transcription.</p>
    {notice && <p role="status" className="mt-2 text-xs" style={{ color: 'var(--color-success)' }}>{notice}</p>}
    {error && <p role="alert" className="mt-2 text-xs" style={{ color: 'var(--color-error)' }}>{error}</p>}
  </Section>;
}
