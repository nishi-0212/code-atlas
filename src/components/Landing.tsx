import { useEffect, useRef, useState } from 'react';
import { ArrowDown, FileArchive, FolderOpen, Play, Trash2 } from 'lucide-react';
import { JOBS, many } from '../engine/insights';
import type { Recent } from '../lib/db';
import { useActiveStep } from '../lib/hooks';
import { MetroMap, type Stage } from './MetroMap';
import { JobIcon, Logo, ThemeButton } from './ui';

export interface OpenActions { folder: (files: File[]) => void; handle: (dir: FileSystemDirectoryHandle) => void; zip: (file: File) => void; sample: () => void; recent: (id: string) => void; forget: (id: string) => void }

const TOUR: { stage: Stage; title: string; text: string; facts: string }[] = [
  { stage: 'jobs', title: 'Every part gets a colour for its job', text: 'Blue is what people see. Orange takes requests in. Green-blue makes the decisions. Yellow looks after the data. The same colours are used on every page, so you only learn them once.', facts: 'Here: 18 files on 6 coloured lines' },
  { stage: 'reach', title: 'See what a change would touch', text: 'Pick any file and everything that relies on it lights up, however many steps away. It answers the question people ask before every change: what else could break?', facts: 'Here: a change to db.ts could affect 6 other files' },
  { stage: 'loops', title: 'Find files that are stuck in a loop', text: 'Sometimes files need each other in a circle, so none of them can be changed alone. Code Atlas finds each circle, names the lines that cause it and suggests where to cut.', facts: 'Here: 3 files in one loop' },
  { stage: 'hard', title: 'Spot the parts that are hard to change', text: 'Each function is scored by how many decisions it makes. High scores mean mistakes are easier to make, so you know where to budget extra time and testing.', facts: 'Here: the pricing rule scores 16, and over 10 counts as hard' },
  { stage: 'document', title: 'Take the whole picture with you', text: 'Download a written guide to the project, with its map, its main parts and its trouble spots. Give it to a new team member, a client or the next developer.', facts: 'Saved as a web page, Markdown or data file' },
];
const QUESTIONS: [string, string][] = [
  ['Do I need to know how to code?', 'No. The colours, the map and the summaries are written for anyone. File names and code are there when a developer wants them, and words such as "function" or "loop" explain themselves when you point at them.'],
  ['Where does my code go?', 'Nowhere. Your browser does all the work on your own computer, and the app is built so that the browser blocks it from sending anything to another website. Recent projects are remembered in this browser only, and you can remove them at any time.'],
  ['What does it cost?', 'Nothing. There is no account, no key and no paid plan.'],
  ['How do I open a project from GitHub?', 'On the project page choose Code, then Download ZIP. Drop that ZIP here without unpacking it.'],
  ['Which languages does it understand?', 'It reads JavaScript, TypeScript, JSX, Vue and Svelte in full. Python, Java, Kotlin, C#, Go, Rust, PHP, Ruby, Swift, C and C++ are scanned for their files, functions and links. HTML and CSS are followed for links only.'],
  ['Can it be wrong?', 'Yes, in places. It reads code without running it, so links made while a program runs can be missed, and the job of each file is guessed from its name and the packages it uses. Likely matches are marked as likely.'],
];

export function OpenButtons({ actions, big }: { actions: OpenActions; big?: boolean }) {
  const folder = useRef<HTMLInputElement>(null), zip = useRef<HTMLInputElement>(null);
  const pick = async () => { // the newer picker can skip node_modules; browsers without it use the classic one
    const picker = (window as { showDirectoryPicker?: (o: object) => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker;
    if (!picker) return folder.current!.click();
    try { actions.handle(await picker.call(window, { id: 'project', mode: 'read' })); } catch (e) { if ((e as Error).name !== 'AbortError') folder.current!.click(); }
  };
  return <div className={'openers' + (big ? ' big' : '')}>
    <button type="button" className="btn main" data-act="folder" onClick={() => void pick()}><FolderOpen size={20} aria-hidden />Choose a folder</button>
    <button type="button" className="btn" onClick={() => zip.current!.click()}><FileArchive size={20} aria-hidden />Choose a ZIP</button>
    <button type="button" className="btn" onClick={actions.sample} data-act="sample"><Play size={20} aria-hidden />Explore an example</button>
    <input ref={folder} type="file" hidden multiple aria-label="Project folder" data-in="folder" {...{ webkitdirectory: '' }} onChange={e => { const l = [...(e.target.files ?? [])]; e.target.value = ''; if (l.length) actions.folder(l); }} />
    <input ref={zip} type="file" hidden accept=".zip" aria-label="Project ZIP" data-in="zip" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) actions.zip(f); }} />
  </div>;
}

export function Landing({ actions, error, recent }: { actions: OpenActions; error: string; recent: Recent[] }) {
  const tour = useActiveStep(TOUR.length), [scrolled, setScrolled] = useState(false), errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => { const f = () => setScrolled(scrollY > 500); f(); addEventListener('scroll', f, { passive: true }); return () => removeEventListener('scroll', f); }, []);
  useEffect(() => { if (error) errorRef.current?.scrollIntoView({ block: 'center' }); }, [error]);
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  return <div className="landing">
    <header className="signbar">
      <span className="brand"><Logo />Code Atlas</span>
      <nav aria-label="On this page">{[['tour', 'What it shows'], ['colours', 'Colour guide'], ['steps', 'How it works'], ['questions', 'Questions']].map(([id, t]) => <button type="button" key={id} onClick={() => jump(id!)}>{t}</button>)}</nav>
      <ThemeButton /><button type="button" className={'barbtn solid' + (scrolled ? '' : ' gone')} onClick={() => jump('open')} tabIndex={scrolled ? 0 : -1}>Open a project</button>
    </header>
    <main>
      <section className="hero">
        <div className="herotext">
          <h1>A map of your software that anyone can read</h1>
          <p>Open a project folder and see what each part does, what depends on what, and where the trouble spots are.</p>
          <OpenButtons actions={actions} />
          <p className="small">Free. No account. Your code stays on your computer.</p>
          {error && <p className="error" role="alert" ref={errorRef}>{error}</p>}
          {recent.length > 0 && <div className="recent"><h2>Recent projects</h2><ul>{recent.map(r => <li key={r.id}><button type="button" className="link" onClick={() => actions.recent(r.id)}>{r.name}</button><span>{many(r.files, 'file')}</span><button type="button" className="iconbtn" aria-label={`Forget ${r.name}`} title="Remove from this browser" onClick={() => actions.forget(r.id)}><Trash2 size={17} aria-hidden /></button></li>)}</ul></div>}
        </div>
        <div className="heromap"><MetroMap stage="map" /></div>
        <button type="button" className="down" onClick={() => jump('tour')}><ArrowDown size={18} aria-hidden />See what it can show you</button>
      </section>

      <section className="tour" id="tour" aria-label="What it shows">
        <div className="stagebox"><div className="stage"><MetroMap stage={TOUR[tour.active]!.stage} /><div className={'paper' + (TOUR[tour.active]!.stage === 'document' ? ' on' : '')} aria-hidden><b>Sample shop architecture</b><p>A small project written mostly in TypeScript. Most of its code is for rules and requests.</p><ul>{JOBS.slice(0, 5).map(j => <li key={j.id}><i className={`dot j-${j.id}`} />{j.name}<span>{j.plain}</span></li>)}</ul><p className="sub">1 loop to untangle. 1 hard-to-change spot.</p></div></div></div>
        <div className="steps">{TOUR.map((t, i) => <article key={t.stage} ref={tour.ref(i)} className={i === tour.active ? 'on' : ''}><h2>{t.title}</h2><p>{t.text}</p><p className="fact">{t.facts}</p></article>)}</div>
      </section>

      <section className="colours" id="colours" aria-label="Colour guide">
        <h2>Eight colours, eight jobs</h2>
        <div className="swatches">{JOBS.map(j => <div key={j.id} className={`swatch j-${j.id}`}><JobIcon id={j.id} size={30} /><h3>{j.name}</h3><p>{j.plain}</p></div>)}</div>
      </section>

      <section className="how" id="steps">
        <h2>From folder to map in three steps</h2>
        <ol><li><b>Drop in a project</b><p>A folder or a ZIP file. Downloaded parts and build leftovers are skipped for you.</p></li><li><b>Wait a moment</b><p>Your browser reads the files. Small projects take about a second, and very large ones can take a minute.</p></li><li><b>Look around</b><p>Start with the plain summary, then follow the colours into the map. Select anything to see what it does and what relies on it.</p></li></ol>
      </section>

      <section className="private"><h2>Your code never leaves your computer</h2><p>There is no server behind this app. The browser is told to block it from contacting any other website, and once it has loaded it works with the internet switched off.</p></section>

      <section className="questions" id="questions"><h2>Questions</h2><div>{QUESTIONS.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div></section>

      <section className="final" id="open"><h2>Drop a project anywhere on this page</h2><p>Or pick one here. The example is a good first look.</p><OpenButtons actions={actions} big /></section>
    </main>
    <footer className="foot"><span className="brand"><Logo />Code Atlas</span><p>The maps on this page show the example project, which you can open and explore.</p></footer>
  </div>;
}
