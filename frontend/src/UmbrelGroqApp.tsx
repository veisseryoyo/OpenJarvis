import { streamChat } from "./lib/sse";
import { toast } from "sonner";
import { beginHistoryTurn, clearChatMemoryConsent, loadChatMemoryConfig, pinnedContext, saveHistoryTurns, snapshotMessages, useChatMemory, type PendingTurn } from "./lib/umbrel-chat-memory";
import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { Layout } from './components/Layout';
import { Toaster } from './components/ui/sonner';
import { ChatPage } from './pages/ChatPage';
import { UmbrelSettings, UmbrelMemory } from './pages/UmbrelSections';
import { generateId, useAppStore } from './lib/store';
import { UmbrelContext } from './lib/umbrel-app-context';
import { useHomeAssistant } from './lib/umbrel-home';
import { consoleFetch, firstSpeakableSentence, useJarvisCall } from './lib/umbrel-voice';
import { defaults, type ProviderSettings } from './lib/umbrel-providers';
import type { ChatMessage, ModelInfo } from './types';

export default function UmbrelGroqApp() {
  const [provider, setProvider] = useState(defaults);
  const previousProvider = useRef<ProviderSettings | null>(null);
  const [fishEnabled, setFishEnabled] = useState(false);
  const configured = provider.configured;
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState('');
  const [recall, setRecall] = useState(false);
  const [fastCalls, setFastCalls] = useState(false);
  const model = useAppStore((state) => state.selectedModel);
  const theme = useAppStore((state) => state.settings.theme);
  const isStreaming = useAppStore((state) => state.streamState.isStreaming);
  const activeId = useAppStore((state) => state.activeId);
  const historyBusy = useChatMemory((state) => Object.values(state.saving).some(Boolean));
  const callConversation = useRef<string | null>(null);
  const completedCallTurns = useRef<PendingTurn[]>([]);
  const location = useLocation();
  const home = useHomeAssistant();
  const prepareHome = home.prepare;
  const cancelHome = home.cancel;
  useEffect(() => { if (location.pathname !== '/') cancelHome(); }, [location.pathname, cancelHome]);

  const refresh = useCallback(async (ready: ProviderSettings) => {
    const store = useAppStore.getState();
    const previous = previousProvider.current;
    if (previous?.configured && (previous.provider !== ready.provider || previous.base_url !== ready.base_url || previous.session !== ready.session || !ready.configured)) {
      for (const item of store.conversations) store.deleteConversation(item.id);
      store.clearLogs(); setRecall(false);
    }
    if (previous) clearChatMemoryConsent();
    previousProvider.current = ready;
    setProvider(ready); setError('');
    if (!ready.configured) { store.setModels([]); return; }
    try {
      const response = await consoleFetch('/v1/models');
      const data = await response.json() as { data: ModelInfo[] };
      store.setModels(data.data);
      if (!data.data.length) setError('No supported chat model is available on this account.');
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
    void loadChatMemoryConfig(controller.signal).catch((e: Error) => { if (!controller.signal.aborted) toast.error(e.message); });
    void consoleFetch('/api/ai/settings', { signal: controller.signal }).then(async (response) => {
      const data = await response.json() as ProviderSettings;
      if (!controller.signal.aborted) await refresh(data);
    }).catch((e: Error) => { if (!controller.signal.aborted) setError(e.message); })
      .finally(() => { if (!controller.signal.aborted) setChecking(false); });
    void consoleFetch('/api/voice/fish', { signal: controller.signal }).then(async (response) => {
      if (!controller.signal.aborted) setFishEnabled((await response.json()).enabled);
    }).catch(() => {});
    return () => controller.abort();
  }, [refresh]);

  const reply = useCallback(async (prompt: string, signal: AbortSignal, earlySpeech?: (chunk: string) => void) => {
    if (await prepareHome(prompt, signal)) return '';
    const store = useAppStore.getState();
    if (!model) throw new Error('No chat model is selected.');
    const conversation = store.activeId || store.createConversation(model);
    callConversation.current = conversation;
    const history = useAppStore.getState().messages.filter((line) => line.content.trim()).slice(-18)
      .map(({ role, content }) => ({ role, content }));
    const stamp = beginHistoryTurn(conversation);
    const userMessage: ChatMessage = { id: generateId(), role: 'user', content: prompt, timestamp: Date.now() };
    store.addMessage(conversation, userMessage);
    const request = {
      model,
      messages: [{ role: 'system', content: 'You are Jarvis, a calm and practical voice assistant. Always respond in English. Use short sentences, no markdown.' }, ...pinnedContext(conversation), ...history, { role: 'user', content: prompt }],
      temperature: 0.55, max_tokens: 512, use_memory: recall, provider_session: provider.session,
    };
    let answer: unknown;
    if (earlySpeech) {
      let text = '';
      const assistantId = generateId();
      let started = false;
      let spoken = false;
      for await (const event of streamChat({ ...request, stream: true }, signal)) {
        const delta = JSON.parse(event.data)?.choices?.[0]?.delta?.content;
        if (typeof delta !== 'string' || signal.aborted) continue;
        text += delta;
        if (!started) {
          store.addMessage(conversation, { id: assistantId, role: 'assistant', content: text, timestamp: Date.now() });
          started = true;
        } else store.updateLastAssistant(conversation, text);
        if (!spoken) {
          const first = firstSpeakableSentence(text);
          if (first) { spoken = true; earlySpeech(first); }
        }
      }
      answer = text;
    } else {
      const response = await consoleFetch('/v1/chat/completions', {
        method: 'POST', signal, body: JSON.stringify({ ...request, stream: false }),
      });
      answer = (await response.json())?.choices?.[0]?.message?.content;
    }
    if (typeof answer !== 'string' || !answer.trim()) throw new Error('The AI provider did not return a reply.');
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    const assistant: ChatMessage = { id: generateId(), role: 'assistant', content: answer.trim(), timestamp: Date.now() };
    if (earlySpeech) store.updateLastAssistant(conversation, assistant.content);
    else store.addMessage(conversation, assistant);
    if (stamp) completedCallTurns.current.push({ stamp, messages: snapshotMessages([userMessage, assistant]) });
    return answer.trim();
  }, [model, recall, prepareHome, provider.session]);

  const canCall = configured && !!model && !!provider.stt && !isStreaming && !historyBusy && !home.proposal && location.pathname === '/';
  const call = useJarvisCall(canCall, 'en', reply, !!provider.tts || fishEnabled, fastCalls);
  const { active, end } = call;
  useEffect(() => {
    if (active || !completedCallTurns.current.length) return;
    const turns = completedCallTurns.current;
    completedCallTurns.current = [];
    void saveHistoryTurns(turns);
  }, [active]);
  useEffect(() => {
    if (active && callConversation.current && activeId && callConversation.current !== activeId) end();
  }, [active, activeId, end]);
  const start = useCallback(async () => {
    callConversation.current = useAppStore.getState().activeId;
    await call.start();
  }, [call.start]);

  return (
    <UmbrelContext value={{ configured, checking, recall, setRecall, fastCalls, setFastCalls, provider, fishEnabled, setFishEnabled, refresh, error, home, call: { ...call, start } }}>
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
