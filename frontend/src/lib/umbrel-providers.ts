export type Provider = 'groq' | 'openai' | 'gemini' | 'openrouter' | 'custom';
export type ProviderSettings = {
  configured: boolean; provider: Provider; base_url: string; model: string;
  stt: string; tts: string; voice: string; session?: string;
};

export const providers: Record<Provider, {
  name: string; base: string; model: string; stt: string; tts: string; voice: string; audio: boolean;
}> = {
  groq: { name: 'Groq', base: 'https://api.groq.com/openai/v1/', model: 'openai/gpt-oss-20b', stt: 'whisper-large-v3-turbo', tts: 'canopylabs/orpheus-v1-english', voice: 'troy', audio: true },
  openai: { name: 'OpenAI', base: 'https://api.openai.com/v1/', model: '', stt: 'gpt-4o-mini-transcribe', tts: '', voice: '', audio: true },
  gemini: { name: 'Gemini', base: 'https://generativelanguage.googleapis.com/v1beta/openai/', model: '', stt: '', tts: '', voice: '', audio: false },
  openrouter: { name: 'OpenRouter (free only)', base: 'https://openrouter.ai/api/v1/', model: 'openrouter/free', stt: '', tts: '', voice: '', audio: false },
  custom: { name: 'Custom OpenAI-compatible', base: '', model: '', stt: '', tts: '', voice: '', audio: true },
};

export const defaults: ProviderSettings = {
  configured: false, provider: 'groq', base_url: providers.groq.base, model: providers.groq.model,
  stt: providers.groq.stt, tts: providers.groq.tts, voice: providers.groq.voice,
};
