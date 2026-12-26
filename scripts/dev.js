import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';

function run(name, args, color) {
  const child = spawn(npmCmd, args, {
    cwd: root,
    stdio: ['inherit', 'pipe', 'pipe'],
    shell: isWin
  });

  const prefix = `\x1b[${color}m[${name}]\x1b[0m `;
  child.stdout.on('data', (chunk) => {
    const lines = chunk.toString().split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (i === lines.length - 1 && lines[i] === '') continue;
      process.stdout.write(prefix + lines[i] + '\n');
    }
  });
  child.stderr.on('data', (chunk) => {
    const lines = chunk.toString().split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (i === lines.length - 1 && lines[i] === '') continue;
      process.stderr.write(prefix + lines[i] + '\n');
    }
  });
  child.on('exit', (code) => {
    if (code && code !== 0) {
      process.stderr.write(`${prefix}exited with code ${code}\n`);
    }
  });
  return child;
}

const server = run('server', ['run', 'dev', '--prefix', 'server'], '36');
const client = run('client', ['run', 'dev', '--prefix', 'client'], '35');

function shutdown() {
  server.kill('SIGTERM');
  client.kill('SIGTERM');
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
