// Proceso aparte para leer la biblioteca sin trabar la ventana (Electron utilityProcess).
import { scanFiles } from './reader.js';

process.parentPort.on('message', async (e) => {
  const job = e.data;
  if (job?.type !== 'scan') return;
  const post = (m) => process.parentPort.postMessage(m);
  try {
    const ctx = { covers: job.covers, coverRev: job.coverRev, coverDir: job.coverDir };
    const res = await scanFiles({
      roots: job.roots,
      known: new Map(job.known.map(([p, mtime, size, id, coverId]) => [p, { mtime, size, id, coverId }])),
      prevIds: new Map(job.prevIds),
      ctx,
      onBatch: async (b) => post({ type: 'batch', ...b }),
      onProgress: (p) => post({ type: 'progress', ...p })
    });
    post({ type: 'done', files: res.files, errors: res.errors, changed: res.changed });
  } catch (err) {
    post({ type: 'error', error: String(err?.stack || err) });
  }
});
