// Arranca Vite y abre Electron apuntando al servidor de desarrollo.
import { createServer } from 'vite';
import { spawn } from 'node:child_process';
import electron from 'electron';

const server = await createServer();
await server.listen();
const url = server.resolvedUrls.local[0];
const child = spawn(electron, ['.'], { stdio: 'inherit', env: { ...process.env, SURCO_DEV_URL: url } });
child.on('close', () => {
  server.close();
  process.exit();
});
