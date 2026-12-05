// Keeps the assistant's engine (llama-server, several GB of memory) from outliving the app.
//
// Measured 05/12/2026 (VM 301, snap 1.8.5): when the app was force-quit while the assistant
// was answering, llama-server went on running on its own and held 2.6 GB. A normal quit
// already stops it. Two guards:
//  - Linux: the engine starts through util-linux `setpriv --pdeathsig KILL`, so the kernel
//    stops it the moment the app's process dies, however it dies.
//  - Every system (Windows has no such signal): the engine's process id is written down; the
//    next start stops an engine left from before, after checking it really is llama-server.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';

const SETPRIV = '/usr/bin/setpriv';

export function setprivAvailable(): boolean {
  return existsSync(SETPRIV);
}

/** The program and arguments that start the engine. */
export function engineCommand(exe: string, args: string[], platform: NodeJS.Platform, hasSetpriv: boolean): { command: string; args: string[] } {
  if (platform === 'linux' && hasSetpriv) return { command: SETPRIV, args: ['--pdeathsig', 'KILL', '--', exe, ...args] };
  return { command: exe, args };
}

/** Whether `tasklist /FO CSV /NH` output names the engine. */
export function tasklistShowsEngine(output: string): boolean {
  return /^"llama-server\.exe"/im.test(output.trim());
}

/** Whether the process with this id is a llama-server (a process id can be reused by another program). */
export function isEngine(pid: number, platform: NodeJS.Platform = process.platform): boolean {
  if (!(Number.isInteger(pid) && pid > 1)) return false;
  try {
    if (platform === 'linux') return basename(readlinkSync(`/proc/${pid}/exe`)).startsWith('llama-server');
    if (platform === 'win32') {
      const result = spawnSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true });
      return tasklistShowsEngine(result.stdout ?? '');
    }
  } catch {
    // Not running, or not ours to read.
  }
  return false;
}

export function rememberEngine(pidFile: string, pid: number | undefined): void {
  if (!pid) return;
  try {
    writeFileSync(pidFile, String(pid));
  } catch {
    // Without the note only the guard of the next start is lost.
  }
}

export function forgetEngine(pidFile: string): void {
  rmSync(pidFile, { force: true });
}

/** Stops an engine an earlier run left behind (a crash, a force quit). True when one was stopped. */
export function stopLeftoverEngine(pidFile: string, platform: NodeJS.Platform = process.platform): boolean {
  let pid = 0;
  try {
    pid = Number(readFileSync(pidFile, 'utf8').trim());
  } catch {
    return false;
  }
  forgetEngine(pidFile);
  if (!isEngine(pid, platform)) return false;
  try {
    process.kill(pid);
    return true;
  } catch {
    return false;
  }
}
