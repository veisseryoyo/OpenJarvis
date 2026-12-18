import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { Layout } from './components/Layout';
import { Toaster } from './components/ui/sonner';
import { ChatPage } from './pages/ChatPage';
import { UmbrelSettings, UmbrelMemory } from './pages/UmbrelSections';
import { generateId, useAppStore } from './lib/store';
import { UmbrelContext } from './lib/umbrel-app-context';
import { useHomeAssistant } from './lib/umbrel-home';
import { consoleFetch, useJarvisCall, type Language } from './lib/umbrel-voice';
import type { ModelInfo } from './types';

export default function UmbrelGroqApp() {
  const [configured, setConfigured] = useState(false);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState('');
  const [language, setLanguage] = useState<Language>('auto');
  const [recall, setRecall] = useState(false);
  const model = useAppStore((state) => state.selectedModel);
  const theme = useAppStore((state) => state.settings.theme);
  const isStreaming = useAppStore((state) => state.streamState.isStreaming);
  const activeId = useAppStore((state) => state.activeId);
  const callConversation = useRef<string | null>(null);
  const location = useLocation();
  const home = useHomeAssistant();
  const prepareHome = home.prepare;
  const cancelHome = home.cancel;
  useEffect(() => { if (location.pathname !== '/') cancelHome(); }, [location.pathname, cancelHome]);

  const refresh = useCallback(async (ready: boolean) => {
    const store = useAppStore.getState();
    setConfigured(ready); setError('');
    if (!ready) { store.setModels([]); return; }
    try {
      const response = await consoleFetch('/v1/models');
      const data = await response.json() as { data: ModelInfo[] };
      store.setModels(data.data);
      if (!data.data.length) setError('No supported chat model is available on this Groq account.');
    } catch (e) {
      store.setModels([]);
      setError(e instanceof Error ? e.message : 'Could not read available models.');
    }
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('dark', 'light');
    if (theme !== 'system') root.classList.add(theme);
  }, [theme]);

  useEffect(() => {
    if (window.matchMedia('(max-width: 767px)').matches) useAppStore.getState().setSidebarOpen(false);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void consoleFetch('/api/groq/settings', { signal: controller.signal }).then(async (response) => {
      const data = await response.json() as { configured: boolean };
      if (!controller.signal.aborted) await refresh(data.configured);
    }).catch((e: Error) => { if (!controller.signal.aborted) setError(e.message); })
      .finally(() => { if (!controller.signal.aborted) setChecking(false); });
    return () => controller.abort();
  }, [refresh]);

  const reply = useCallback(async (prompt: string, signal: AbortSignal) => {
    if (await prepareHome(prompt, signal)) return '';
    const store = useAppStore.getState();
    if (!model) throw new Error('No Groq model is selected.');
    const conversation = store.activeId || store.createConversation(model);
    callConversation.current = conversation;
    const history = useAppStore.getState().messages.filter((line) => line.content.trim()).slice(-18)
      .map(({ role, content }) => ({ role, content }));
    store.addMessage(conversation, { id: generateId(), role: 'user', content: prompt, timestamp: Date.now() });
    const response = await consoleFetch('/v1/chat/completions', {
      method: 'POST', signal, body: JSON.stringify({
        model,
        messages: [{ role: 'system', content: 'You are Jarvis, a calm and practical voice assistant. Respond in the user’s language. Use short sentences, no markdown.' }, ...history, { role: 'user', content: prompt }],
        stream: false, temperature: 0.55, max_tokens: 512, use_memory: recall,
      }),
    });
    const data = await response.json();
    const answer = data?.choices?.[0]?.message?.content;
    if (typeof answer !== 'string' || !answer.trim()) throw new Error('Groq did not return a reply.');
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    store.addMessage(conversation, { id: generateId(), role: 'assistant', content: answer.trim(), timestamp: Date.now() });
    return answer.trim();
  }, [model, recall, prepareHome]);

  const canCall = configured && !!model && !isStreaming && !home.proposal && location.pathname === '/';
  const call = useJarvisCall(canCall, language, reply);
  const { active, end } = call;
  useEffect(() => {
    if (active && callConversation.current && activeId && callConversation.current !== activeId) end();
  }, [active, activeId, end]);
  const start = useCallback(async () => {
    callConversation.current = useAppStore.getState().activeId;
    await call.start();
  }, [call.start]);

  return (
    <UmbrelContext value={{ configured, checking, recall, setRecall, language, setLanguage, refresh, error, home, call: { ...call, start } }}>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<ChatPage />} />
          <Route path="settings" element={<UmbrelSettings />} />
          <Route path="memory" element={<UmbrelMemory />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
      <Toaster position="bottom-right" />
    </UmbrelContext>
  );
}
