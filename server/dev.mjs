import { spawn } from 'node:child_process';

const children = [];

function start(name, cmd, args) {
  const proc = spawn(cmd, args, {
    stdio: 'inherit',
    env: process.env,
  });
  proc.on('exit', (code) => {
    console.log(`[${name}] exited with code ${code}`);
    shutdown(code ?? 0);
  });
  children.push(proc);
}

let stopping = false;
function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (!child.killed) {
      child.kill('SIGTERM');
    }
  }
  setTimeout(() => process.exit(code), 300);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

start('server', process.execPath, ['--watch', 'server/index.mjs']);
start('vite', process.execPath, ['./node_modules/vite/bin/vite.js']);
