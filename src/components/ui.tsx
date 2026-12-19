import { useEffect, useRef, type ReactNode } from 'react';
import { Beaker, CircleHelp, Database, Inbox, Moon, MonitorSmartphone, Scale, SlidersHorizontal, Sun, Wrench, type LucideIcon } from 'lucide-react';
import { jobById, type Job, type JobId } from '../engine/insights';
import { useStored, useTheme } from '../lib/hooks';

export const JOB_ICONS: Record<JobId, LucideIcon> = { screens: MonitorSmartphone, requests: Inbox, rules: Scale, data: Database, helpers: Wrench, checks: Beaker, setup: SlidersHorizontal, other: CircleHelp };
export function JobIcon({ id, size = 18 }: { id: JobId; size?: number }) { const I = JOB_ICONS[id]; return <span className={`jobicon j-${id}`}><I size={size} strokeWidth={2.2} aria-hidden /></span>; }
export const JobTag = ({ job }: { job: Job }) => <span className="jobtag"><i className={`dot j-${job.id}`} />{job.name}</span>;

export const Logo = () => <svg className="logo" viewBox="0 0 64 40" aria-hidden><path d="M2 10h24l16 16h20" fill="none" stroke="var(--job-screens)" strokeWidth="8" /><path d="M2 32h60" fill="none" stroke="var(--job-data)" strokeWidth="8" /><circle cx="42" cy="28" r="7" fill="#fff" stroke="#111214" strokeWidth="4" /></svg>;
export function ThemeButton() {
  const { theme, toggle } = useTheme(), next = theme === 'dark' ? 'Light mode' : 'Dark mode', I = theme === 'dark' ? Sun : Moon;
  return <button type="button" className="barbtn" onClick={toggle} aria-label={'Switch to ' + next.toLowerCase()}><I size={18} aria-hidden /><span className="wide">{next}</span></button>;
}

/* Words that need explaining, in one place. */
const WORDS = {
  loop: 'A circle of files that all need each other. Developers call it a circular dependency.',
  function: 'A named set of instructions that does one task, like a recipe inside a file.',
  complexity: 'The number of separate paths through a function. Every "if" and every repeat adds one. Developers call it cyclomatic complexity.',
  package: 'Ready-made code written by someone else that this project uses.',
  import: 'A line at the top of a file that says "I need this other file to work".',
} as const;
export function Term({ k, children }: { k: keyof typeof WORDS; children: ReactNode }) {
  return <span className="term" tabIndex={0}>{children}<span role="tooltip">{WORDS[k]}</span></span>;
}
/* A short "how to read this" note above each view. People can close it, and the choice is remembered. */
export function HowTo({ id, children }: { id: string; children: ReactNode }) {
  const [open, setOpen] = useStored('help-' + id, innerWidth > 820);
  return <details className="howto" open={open} onToggle={e => setOpen(e.currentTarget.open)}><summary><CircleHelp size={18} aria-hidden />How to read this</summary><div>{children}</div></details>;
}
export function ViewHead({ title, children }: { title: string; children?: ReactNode }) { return <header className="viewhead"><h1>{title}</h1>{children && <p>{children}</p>}</header>; }
export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => <div className="empty"><h2>{title}</h2><p>{children}</p></div>;
export function Bars({ rows }: { rows: { key: string; label: ReactNode; n: number; tone?: string }[] }) {
  const top = Math.max(1, ...rows.map(r => r.n));
  return <div className="bars">{rows.map(r => <div key={r.key}><span>{r.label}</span><div className="track">{r.n > 0 && <i className={r.tone ?? 'plain'} style={{ width: `${(r.n / top) * 84}%` }} />}<b>{r.n.toLocaleString('en-US')}</b></div></div>)}</div>;
}
export function Dialog({ label, className = '', onClose, children }: { label: string; className?: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return <dialog ref={ref} aria-label={label} className={className} onCancel={e => { e.preventDefault(); onClose(); }} onClick={e => { if (e.target === ref.current) onClose(); }}>{children}</dialog>;
}
export const jobName = (id: JobId) => jobById(id).name;
