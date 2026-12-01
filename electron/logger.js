import fs from 'node:fs';
import path from 'node:path';

const MAX = 1024 * 1024; // 1 MB por archivo; se guarda también el anterior

// Registro de errores en %APPDATA%\Surco\logs\surco.log, para poder diagnosticar fallos.
export class Logger {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'surco.log');
    fs.mkdirSync(dir, { recursive: true });
  }
  write(level, ...parts) {
    const msg = parts.map((p) => (p instanceof Error ? p.stack || p.message : typeof p === 'string' ? p : JSON.stringify(p))).join(' ');
    const line = `${new Date().toISOString()} [${level}] ${msg}\n`;
    try {
      if (fs.existsSync(this.file) && fs.statSync(this.file).size > MAX) fs.renameSync(this.file, path.join(this.dir, 'surco.old.log'));
      fs.appendFileSync(this.file, line);
    } catch {}
    if (level === 'error') console.error(line.trim());
  }
  info(...p) {
    this.write('info', ...p);
  }
  warn(...p) {
    this.write('warn', ...p);
  }
  error(...p) {
    this.write('error', ...p);
  }
}
