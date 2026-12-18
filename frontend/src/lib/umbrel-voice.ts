import { useCallback, useEffect, useRef, useState } from 'react';

export type Language = 'auto' | 'en' | 'he' | 'ar';
export type Phase = 'standby' | 'connecting' | 'listening' | 'transcribing' | 'thinking' | 'speaking' | 'muted';
export type Note = { id: number; text: string; added: number };

export async function consoleFetch(path: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  headers.set('X-OpenJarvis-Settings', '1');
  if (typeof init?.body === 'string') headers.set('Content-Type', 'application/json');
  const response = await fetch(path, { ...init, headers, cache: 'no-store', credentials: 'same-origin' });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error?.message || 'Could not reach Jarvis. Open the app from Umbrel and try again.');
  }
  return response;
}

export function audioChunks(value: string, limit = 4): string[] {
  const cleaned = value.replace(/```[\s\S]*?```/g, ' ').replace(/https?:\/\/\S+/g, ' ')
    .replace(/[*_`#<>\[\]]/g, '').replace(/\s+/g, ' ').trim();
  const parts: string[] = [];
  let remaining = Array.from(cleaned);
  while (remaining.length && parts.length < limit) {
    let end = Math.min(185, remaining.length);
    if (end < remaining.length) {
      const blank = remaining.slice(0, end).lastIndexOf(' ');
      if (blank >= 60) end = blank;
    }
    parts.push(remaining.slice(0, end).join('').trim());
    remaining = remaining.slice(end);
  }
  return parts.filter(Boolean);
}

export function spokenLanguage(mode: Language, text: string): Exclude<Language, 'auto'> {
  if (/[\u0590-\u05ff]{2}/.test(text)) return 'he';
  if (/[\u0600-\u06ff]{2}/.test(text)) return 'ar';
  return mode === 'auto' ? 'en' : mode;
}

function offlineVoice(language: string): SpeechSynthesisVoice | undefined {
  return window.speechSynthesis?.getVoices().find((voice) =>
    voice.localService && voice.lang.toLowerCase().split('-')[0] === language);
}

function browserSpeak(text: string, voice: SpeechSynthesisVoice, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    const finish = () => { signal.removeEventListener('abort', abort); resolve(); };
    const abort = () => { window.speechSynthesis.cancel(); finish(); };
    utterance.onend = finish;
    utterance.onerror = () => { signal.removeEventListener('abort', abort); reject(new Error('This device could not speak the reply.')); };
    if (signal.aborted) return finish();
    signal.addEventListener('abort', abort, { once: true });
    window.speechSynthesis.speak(utterance);
  });
}

async function playAudio(context: AudioContext, bytes: ArrayBuffer, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return;
  await context.resume();
  const data = await context.decodeAudioData(bytes);
  if (signal.aborted) return;
  return new Promise((resolve, reject) => {
    const source = context.createBufferSource();
    source.buffer = data;
    source.connect(context.destination);
    const finish = () => {
      signal.removeEventListener('abort', abort);
      source.disconnect();
      resolve();
    };
    const abort = () => { try { source.stop(); } catch {} finish(); };
    signal.addEventListener('abort', abort, { once: true });
    source.onended = finish;
    try { source.start(); } catch (error) { finish(); reject(error); }
  });
}

export async function speakProvider(context: AudioContext, reply: string, signal: AbortSignal, limit = 4) {
  for (const text of audioChunks(reply, limit)) {
    if (signal.aborted) return;
    const response = await consoleFetch('/api/voice/speak', {
      method: 'POST', body: JSON.stringify({ text, language: 'en' }), signal,
    });
    await playAudio(context, await response.arrayBuffer(), signal);
  }
}

const FORMATS = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm'];
const MIN_VOICED_MS = 300;
const END_SILENCE_MS = 850;
const FAST_END_SILENCE_MS = 625;

// Wait for punctuation and the following space to avoid reading out a partial token.
export function firstSpeakableSentence(text: string): string {
  const match = text.match(/^\s*([^\n]{18,165}?[.!?])\s+\S/);
  const value = match?.[1]?.trim() ?? '';
  if (/https?:|`|<|\b(?:Mr|Mrs|Dr|Ms|vs|etc)\.$/i.test(value)) return '';
  return audioChunks(value, 1)[0] === value ? value : '';
}

const MAX_RECORD_MS = 18_000;
const IDLE_CALL_MS = 120_000;

export function useJarvisCall(
  enabled: boolean,
  mode: Language,
  respond: (text: string, signal: AbortSignal, earlySpeech?: (chunk: string) => void) => Promise<string>,
  cloudSpeech = true,
  fast = false,
) {
  const [phase, setPhase] = useState<Phase>('standby');
  const [active, setActive] = useState(false);
  const [error, setError] = useState('');
  const [level, setLevel] = useState(0);
  const stream = useRef<MediaStream | null>(null);
  const context = useRef<AudioContext | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const interval = useRef(0);
  const callId = useRef(0);
  const callOn = useRef(false);
  const abort = useRef<AbortController | null>(null);
  const voicedAt = useRef(0);
  const modeRef = useRef(mode);
  const cloudSpeechRef = useRef(cloudSpeech);
  cloudSpeechRef.current = cloudSpeech;
  const onPrompt = useRef(respond);
  const fastRef = useRef(fast);
  fastRef.current = fast;
  const listenRef = useRef<(id: number) => void>(() => {});
  modeRef.current = mode;
  onPrompt.current = respond;

  const end = useCallback(() => {
    callOn.current = false;
    callId.current += 1;
    window.clearInterval(interval.current);
    abort.current?.abort();
    abort.current = null;
    if (recorder.current?.state === 'recording') recorder.current.stop();
    recorder.current = null;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    if (context.current && context.current.state !== 'closed') void context.current.close().catch(() => {});
    context.current = null;
    setLevel(0);
    setActive(false);
    setPhase('standby');
  }, []);

  useEffect(() => () => end(), [end]);
  useEffect(() => { if (!enabled) end(); }, [enabled, end]);
  useEffect(() => {
    const hide = () => { if (document.hidden && callOn.current) end(); };
    document.addEventListener('visibilitychange', hide);
    return () => document.removeEventListener('visibilitychange', hide);
  }, [end]);

  const say = useCallback(async (reply: string, controller: AbortController, limit = 4) => {
    if (!context.current) return;
    const signal = controller.signal;
    const clips = audioChunks(reply, limit);
    if (!clips.length) return;
    setPhase('speaking');
    if (cloudSpeechRef.current) {
      await speakProvider(context.current, reply, signal, limit);
      return;
    }
    const voice = offlineVoice('en');
    if (!voice) throw new Error('Reply is on screen. No offline English voice is installed on this device.');
    await browserSpeak(clips.join(' '), voice, signal);
  }, []);

  const handleClip = useCallback(async (id: number, blob: Blob) => {
    if (callId.current !== id || !callOn.current) return;
    const controller = new AbortController();
    abort.current = controller;
    const signal = controller.signal;
    const tracks = stream.current?.getAudioTracks() || [];
    tracks.forEach((track) => { track.enabled = false; });
    setError('');
    setPhase('transcribing');
    let firstPlayback: Promise<void> | undefined;
    let spoken = '';
    let playbackError: unknown;
    try {
      const response = await consoleFetch('/api/voice/transcribe', {
        method: 'POST', body: blob, signal,
        headers: { 'Content-Type': blob.type.split(';')[0], 'X-Jarvis-Language': modeRef.current },
      });
      const { text } = await response.json() as { text: string };
      if (!text?.trim() || signal.aborted) return;
      setPhase('thinking');
      const earlySpeech = fastRef.current && cloudSpeechRef.current ? (chunk: string) => {
        if (signal.aborted || callId.current !== id || firstPlayback) return;
        spoken = chunk;
        firstPlayback = say(chunk, controller, 1).catch((error) => { playbackError = error; });
      } : undefined;
      const reply = await onPrompt.current(text, signal, earlySpeech);
      await firstPlayback;
      if (playbackError) throw playbackError;
      if (!signal.aborted && callId.current === id) {
        const remainder = spoken && reply.startsWith(spoken) ? reply.slice(spoken.length).trim() : reply;
        await say(remainder, controller, spoken ? 3 : 4);
      }
    } catch (error) {
      if (!signal.aborted && callId.current === id) setError(error instanceof Error ? error.message : 'Voice turn failed.');
      controller.abort();
      await firstPlayback;
    } finally {
      if (callId.current === id && callOn.current) {
        abort.current = null;
        tracks.forEach((track) => { track.enabled = true; });
        listenRef.current(id);
      }
    }
  }, [say]);

  const listen = useCallback((id: number) => {
    if (!context.current || !stream.current || id !== callId.current || !callOn.current) return;
    window.clearInterval(interval.current);
    let local: MediaRecorder;
    let source: MediaStreamAudioSourceNode;
    const startType = FORMATS.find((mime) => MediaRecorder.isTypeSupported(mime));
    try {
      if (!startType) throw new Error('This browser does not offer a supported microphone recording format.');
      local = new MediaRecorder(stream.current, { mimeType: startType, audioBitsPerSecond: 42_000 });
      source = context.current.createMediaStreamSource(stream.current);
    } catch (error) {
      end();
      setError(error instanceof Error ? error.message : 'Could not start recording.');
      return;
    }
    const analyser = context.current.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    const chunks: Blob[] = [];
    recorder.current = local;
    voicedAt.current = 0;
    let lastVoice = 0;
    let accumulatedVoice = 0;
    let initialLevel = 0.005;
    const started = performance.now();
    setPhase('listening');
    local.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
    local.onerror = () => {
      if (id !== callId.current) return;
      end();
      setError('Recording stopped unexpectedly. Start the call again.');
    };
    local.onstop = () => {
      source.disconnect();
      if (id !== callId.current || !callOn.current || recorder.current !== local) return;
      window.clearInterval(interval.current);
      recorder.current = null;
      setLevel(0);
      const blob = new Blob(chunks, { type: local.mimeType || startType });
      if (accumulatedVoice >= MIN_VOICED_MS && blob.size > 128) void handleClip(id, blob);
      else listenRef.current(id);
    };
    local.start();
    interval.current = window.setInterval(() => {
      if (id !== callId.current || local.state !== 'recording') return;
      const now = performance.now();
      analyser.getFloatTimeDomainData(samples);
      let squares = 0;
      for (const sample of samples) squares += sample * sample;
      const rms = Math.sqrt(squares / samples.length);
      const voice = rms > Math.max(0.013, initialLevel * 2.8);
      if (!voicedAt.current && !voice) initialLevel = 0.93 * initialLevel + 0.07 * rms;
      setLevel(Math.min(1, rms * 7));
      if (voice) {
        if (!voicedAt.current) voicedAt.current = now;
        accumulatedVoice += 75;
        lastVoice = now;
      }
      if (now - started >= MAX_RECORD_MS || (lastVoice && now - lastVoice >= (fastRef.current ? FAST_END_SILENCE_MS : END_SILENCE_MS))) local.stop();
    }, 75);
  }, [end, handleClip]);
  listenRef.current = listen;

  const start = useCallback(async () => {
    if (callOn.current || !enabled) return;
    setError('');
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder || !window.AudioContext) {
      setError('Open Jarvis over trusted Umbrel HTTPS in a browser that supports microphone recording.');
      return;
    }
    const id = ++callId.current;
    callOn.current = true;
    setActive(true);
    setPhase('connecting');
    try {
      context.current = new AudioContext();
      await context.current.resume();
      const mic = await navigator.mediaDevices.getUserMedia({ audio: {
        channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true,
      } });
      if (id !== callId.current || !callOn.current) {
        mic.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = mic;
      mic.getAudioTracks().forEach((track) => track.addEventListener('ended', end, { once: true }));
      listenRef.current(id);
      window.setTimeout(() => {
        if (id === callId.current && callOn.current) {
          const check = () => {
            if (id !== callId.current || !callOn.current) return;
            if (!voicedAt.current && !abort.current) end();
            else window.setTimeout(check, IDLE_CALL_MS);
          };
          check();
        }
      }, IDLE_CALL_MS);
    } catch (error) {
      if (id === callId.current) {
        end();
        setError(error instanceof Error && error.name === 'NotAllowedError'
          ? 'Microphone permission was denied. Allow it for this Umbrel site, then try again.'
          : 'Jarvis could not open the microphone. Check your browser or microphone selection.');
      }
    }
  }, [enabled, end]);

  const finish = useCallback(() => {
    if (recorder.current?.state === 'recording') recorder.current.stop();
  }, []);
  const interrupt = useCallback(() => abort.current?.abort(), []);
  return { phase, active, error, level, start, end, finish, interrupt };
}
