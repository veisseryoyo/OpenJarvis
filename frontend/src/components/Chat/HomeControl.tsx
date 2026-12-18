import { Lightbulb } from 'lucide-react';
import { useUmbrelContext } from '../../lib/umbrel-app-context';

const style = { background: 'var(--color-bg-secondary)', color: 'var(--color-text)', border: '1px solid var(--color-border)' };
const button = 'rounded-lg px-2.5 py-1.5 text-xs cursor-pointer disabled:opacity-40';

export function HomeControl() {
  const app = useUmbrelContext();
  if (!app || (!app.home.proposal && !app.home.message)) return null;
  const { proposal, message, busy, confirm, cancel } = app.home;
  return <div className="mb-2 rounded-xl px-3 py-2 flex flex-wrap items-center gap-2" style={style}>
    <Lightbulb size={15} style={{ color: 'var(--color-accent)' }} aria-hidden="true" />
    {proposal ? <>
      <span className="mr-auto text-xs">Turn <strong>{proposal.direction}</strong> <strong dir="auto">{proposal.name}</strong>?</span>
      <button className={button} style={style} type="button" onClick={cancel} disabled={busy}>Cancel</button>
      <button className={button} style={{ ...style, color: 'var(--color-accent)' }} type="button" onClick={() => void confirm()} disabled={busy}>Confirm light change</button>
    </> : <>
      <span role="status" className="mr-auto text-xs">{message}</span>
      <button className={button} style={style} type="button" onClick={cancel}>Dismiss</button>
    </>}
  </div>;
}
