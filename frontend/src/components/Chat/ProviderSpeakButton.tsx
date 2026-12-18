import { useEffect, useRef, useState } from 'react';
import { Volume2, Square } from 'lucide-react';
import { toast } from 'sonner';
import { useUmbrelContext } from '../../lib/umbrel-app-context';
import { audioChunks, speakProvider } from '../../lib/umbrel-voice';

let activePlayback: AbortController | null = null;

export function ProviderSpeakButton({ content }: { content: string }) {
  const app = useUmbrelContext();
  const [playing, setPlaying] = useState(false);
  const own = useRef<AbortController | null>(null);
  useEffect(() => () => own.current?.abort(), []);
  if (!app || !app.provider.configured || !(app.fishEnabled || app.provider.tts) || !audioChunks(content).length) return null;
  return <button type="button" className="px-1 py-0.5 rounded cursor-pointer" style={{ color: 'var(--color-text-secondary)' }}
    aria-label={playing ? 'Stop speaking' : 'Read reply aloud'} title={playing ? 'Stop speaking' : 'Read reply aloud'} onClick={() => {
      if (playing) { own.current?.abort(); return; }
      activePlayback?.abort();
      const controller = new AbortController(); own.current = controller; activePlayback = controller;
      const audio = new AudioContext();
      setPlaying(true);
      void audio.resume().then(() => speakProvider(audio, content, controller.signal)).catch((e: Error) => {
        if (!controller.signal.aborted) toast.error(e.message);
      }).finally(() => { if (activePlayback === controller) activePlayback = null; void audio.close().catch(() => {}); setPlaying(false); });
    }} disabled={app.call.active}>{playing ? <Square size={14} /> : <Volume2 size={14} />}</button>;
}
