import { useMemo, useState } from 'react';
import { Copy, Download } from 'lucide-react';
import { build, toHtml, toJson, toMarkdown, toPage } from '../engine/docs';
import { autoOpen, grouped } from '../engine/insights';
import { useWork } from '../lib/workspace';

function download(name: string, text: string, type: string) {
  const a = document.createElement('a'), url = URL.createObjectURL(new Blob([text], { type }));
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export function Guide() {
  const { p, say } = useWork(), [reference, setReference] = useState(p.files.length <= 60);
  const blocks = useMemo(() => build(p, grouped(p, autoOpen(p)), { reference }), [p, reference]), html = useMemo(() => toHtml(blocks), [blocks]); // toHtml escapes every name that comes from the project
  const file = p.name.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'project';
  const copy = async () => { try { await navigator.clipboard.writeText(toMarkdown(blocks)); say('Copied'); } catch { say('The browser blocked copying. Download the Markdown file instead.'); } };
  return <div className="guidepage"><div className="tools sticky">
    <button type="button" className="btn small main" data-act="html" onClick={() => download(file + '-guide.html', toPage(p.name, blocks), 'text/html')}><Download size={17} aria-hidden />Web page</button><button type="button" className="btn small" data-act="md" onClick={() => download(file + '-guide.md', toMarkdown(blocks), 'text/markdown')}><Download size={17} aria-hidden />Markdown</button><button type="button" className="btn small" data-act="json" onClick={() => download(file + '-data.json', toJson(p), 'application/json')}><Download size={17} aria-hidden />Data (JSON)</button><button type="button" className="btn small" onClick={() => void copy()}><Copy size={17} aria-hidden />Copy</button>
    <label className="check"><input type="checkbox" id="reference" checked={reference} onChange={e => setReference(e.target.checked)} />Include every file</label></div>
    <article className="doc" dangerouslySetInnerHTML={{ __html: html }} /></div>;
}
