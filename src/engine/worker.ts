import { analyze, type InputFile } from './analyzer.js';
import { flatten } from './wire';

self.onmessage = async (e: MessageEvent<{ files: InputFile[]; name: string | null; skipped: Record<string, number> }>) => {
  const { files, name, skipped } = e.data;
  try {
    const project = await analyze(files, { name, skipped, onProgress: (done, total, file) => self.postMessage({ type: 'progress', done, total, file }) });
    self.postMessage({ type: 'done', wire: flatten(project) });
  } catch (err) {
    self.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
