import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';

const rootDir = process.cwd();
const serverPort = Number(process.env.PORT || 3000);
const serverUrl = `http://127.0.0.1:${serverPort}`;
const isWindows = process.platform === 'win32';

function runStep(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: rootDir,
      stdio: 'inherit',
      shell: isWindows,
    });
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} ${args.join(' ')} exited with code ${code}`));
    });
  });
}

function waitForServer(url, timeoutMs = 30000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const ping = () => {
      const req = http.get(`${url}/api/public-config`, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode < 500) {
          resolve();
        } else if (Date.now() - started > timeoutMs) {
          reject(new Error('Timed out waiting for local Kadam Cloud server.'));
        } else {
          setTimeout(ping, 400);
        }
      });
      req.on('error', () => {
        if (Date.now() - started > timeoutMs) {
          reject(new Error('Timed out waiting for local Kadam Cloud server.'));
        } else {
          setTimeout(ping, 400);
        }
      });
    };
    ping();
  });
}

async function main() {
  await runStep('node', [path.join('scripts', 'build-electron.mjs')]);

  const npxCmd = isWindows ? 'npx.cmd' : 'npx';
  const serverProc = spawn(npxCmd, ['tsx', 'server.ts'], {
    cwd: rootDir,
    stdio: 'inherit',
    shell: isWindows,
    env: {
      ...process.env,
      PORT: String(serverPort),
    },
  });

  const cleanup = () => {
    if (!serverProc.killed) {
      serverProc.kill('SIGTERM');
    }
  };
  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
  process.on('exit', cleanup);

  await waitForServer(serverUrl);

  const electronBin = path.join(
    rootDir,
    'node_modules',
    '.bin',
    isWindows ? 'electron.cmd' : 'electron'
  );

  const electronProc = spawn(electronBin, ['.'], {
    cwd: rootDir,
    stdio: 'inherit',
    shell: isWindows,
    env: {
      ...process.env,
      ELECTRON_START_URL: serverUrl,
    },
  });

  electronProc.on('exit', (code) => {
    cleanup();
    process.exit(code ?? 0);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
