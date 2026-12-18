import { useCallback, useEffect, useState } from 'react';
import { consoleFetch } from './umbrel-voice';

export type Light = { id: string; name: string };
export type HomeStatus = { connected: boolean; url: string; approved: Light[] };
export type LightProposal = { id: string; name: string; direction: 'on' | 'off' };
const disconnected: HomeStatus = { connected: false, url: '', approved: [] };

export function useHomeAssistant() {
  const [status, setStatus] = useState<HomeStatus>(disconnected);
  const [proposal, setProposal] = useState<LightProposal | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void consoleFetch('/api/home/settings', { signal: controller.signal }).then(async (response) => {
      if (!controller.signal.aborted) setStatus(await response.json());
    }).catch(() => {});
    return () => controller.abort();
  }, []);

  const prepare = useCallback(async (text: string, signal?: AbortSignal) => {
    const response = await consoleFetch('/api/home/prepare', { method: 'POST', body: JSON.stringify({ text }), signal });
    const result = await response.json() as { matched: boolean; proposal?: LightProposal; error?: string };
    if (!result.matched) return false;
    setProposal(result.proposal ?? null);
    setMessage(result.error ?? '');
    return true;
  }, []);

  const confirm = useCallback(async () => {
    if (!proposal || busy) return;
    setBusy(true); setMessage('');
    try {
      const response = await consoleFetch('/api/home/confirm', {
        method: 'POST', body: JSON.stringify({ id: proposal.id }),
      });
      const result = await response.json() as { message: string };
      setMessage(result.message);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Could not verify the light change.');
    } finally { setProposal(null); setBusy(false); }
  }, [proposal, busy]);

  const cancel = useCallback(() => { setProposal(null); setMessage(''); }, []);
  return { status, setStatus, proposal, prepare, confirm, busy, message, cancel };
}
