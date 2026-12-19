import { useChatMemory } from "../../lib/umbrel-chat-memory";
import { AudioLines, Phone, PhoneOff, Settings2 } from 'lucide-react';
import { useNavigate } from 'react-router';
import { useUmbrelContext } from '../../lib/umbrel-app-context';
import { useAppStore } from '../../lib/store';

const labels = {
  connecting: 'Opening microphone…', listening: 'Listening',
  transcribing: 'Transcribing…', thinking: 'Thinking…', speaking: 'Speaking', muted: 'Muted', standby: 'Voice call',
};

const buttonStyle = {
  border: '1px solid var(--color-border)', background: 'var(--color-bg-secondary)', color: 'var(--color-text)',
};
const buttonClass = 'inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed';

export function GroqCallControls() {
  const navigate = useNavigate();
  const context = useUmbrelContext();
  const selected = useAppStore((s) => s.selectedModel);
  const isStreaming = useAppStore((s) => s.streamState.isStreaming);
  const savingHistory = useChatMemory((s) => Object.values(s.saving).some(Boolean));
  if (!context) return null;
  const { call, checking, configured, error } = context;
  const detail = call.active ? labels[call.phase] : checking ? 'Checking connection…' : configured ? (context.provider.stt ? 'Voice call' : 'Microphone unavailable with this provider') : 'Set up a provider to use voice';
  return (
    <div className="mb-2 rounded-xl px-3 py-2" style={buttonStyle}>
      <div className="flex flex-wrap items-center gap-2">
        <AudioLines size={16} style={{ color: 'var(--color-accent)', opacity: call.active ? 0.55 + call.level * 0.45 : 0.8 }} aria-hidden="true" />
        <span className="mr-auto text-xs" role="status">{detail}</span>
        {call.active ? <>
          {call.phase === 'listening' && <button type="button" className={buttonClass} style={buttonStyle} onClick={call.finish}>Finish turn</button>}
          {call.phase === 'speaking' && <button type="button" className={buttonClass} style={buttonStyle} onClick={call.interrupt}>Interrupt</button>}
          <button type="button" className={buttonClass} style={{ ...buttonStyle, color: 'var(--color-error)' }} onClick={call.end}><PhoneOff size={14} /> End call</button>
        </> : !configured && !checking ? (
          <button type="button" className={buttonClass} style={buttonStyle} onClick={() => navigate('/settings')}><Settings2 size={14} /> Set up AI provider</button>
        ) : (
          <button type="button" className={buttonClass} style={{ ...buttonStyle, color: 'var(--color-accent)' }} disabled={!selected || checking || isStreaming || savingHistory || !context.provider.stt || !!context.home.proposal} onClick={() => void call.start()}><Phone size={14} /> Start call</button>
        )}
      </div>
      {call.phase === 'listening' && <p className="mt-1 text-xs" style={{ color: 'var(--color-text-tertiary)' }}>Speak, then pause to send your turn.</p>}
      {(call.error || error) && <p role="alert" className="mt-1 text-xs" style={{ color: 'var(--color-error)' }}>{call.error || error}</p>}
    </div>
  );
}
