import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';

const onHash = (f: () => void) => { addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); };
export const useHash = () => useSyncExternalStore(onHash, () => location.hash.replace(/^#\/?/, ''));

export type Theme = 'light' | 'dark';
const readTheme = (): Theme => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
export function useTheme() {
  const theme = useSyncExternalStore(f => { const o = new MutationObserver(f); o.observe(document.documentElement, { attributeFilter: ['data-theme'] }); return () => o.disconnect(); }, readTheme);
  const toggle = useCallback(() => {
    const next: Theme = readTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch { /* storage is blocked: the choice lasts until the page closes */ }
  }, []);
  return { theme, toggle };
}
export function useStored(key: string, initial: boolean) {
  const [v, set] = useState(() => { try { return JSON.parse(localStorage.getItem(key) ?? String(initial)) === true; } catch { return initial; } });
  useEffect(() => { try { localStorage.setItem(key, String(v)); } catch { /* storage is blocked */ } }, [key, v]);
  return [v, set] as const;
}
/* Which of several blocks is nearest the middle of the window. Drives the scrolling tour. */
export function useActiveStep(count: number) {
  const [els] = useState<(HTMLElement | null)[]>(() => Array(count).fill(null)), [active, setActive] = useState(0);
  useEffect(() => {
    const o = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) setActive(els.indexOf(e.target as HTMLElement)); }, { rootMargin: '-50% 0px -50% 0px' });
    for (const e of els) if (e) o.observe(e);
    return () => o.disconnect();
  }, [els]);
  return { active, ref: (i: number) => (e: HTMLElement | null) => { els[i] = e; } };
}
