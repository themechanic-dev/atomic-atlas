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
import { existsSync, readFileSync, readlinkSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { basename, sep } from 'node:path';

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

/**
 * Whether a program file is this app's engine: a llama-server inside the app's own engine
 * folder, so that a llama-server the user runs for something else is never taken for it.
 */
export function programIsEngine(program: string, engineRoot?: string): boolean {
  if (!basename(program).startsWith('llama-server')) return false;
  if (!engineRoot) return true;
  const root = engineRoot.endsWith(sep) ? engineRoot : engineRoot + sep;
  return program.startsWith(root);
}

/**
 * Whether the process with this id is our llama-server (a process id can be reused by another
 * program). On Linux the program's path must lie in `engineRoot`; Windows' process list gives
 * only the name.
 */
export function isEngine(pid: number, platform: NodeJS.Platform = process.platform, engineRoot?: string): boolean {
  if (!(Number.isInteger(pid) && pid > 1)) return false;
  try {
    if (platform === 'linux') {
      let root = engineRoot;
      if (root) {
        try {
          root = realpathSync(root);
        } catch {
          // The folder is gone: compare with the path as given.
        }
      }
      return programIsEngine(readlinkSync(`/proc/${pid}/exe`), root);
    }
    if (platform === 'win32') {
      const result = spawnSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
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
export function stopLeftoverEngine(pidFile: string, platform: NodeJS.Platform = process.platform, engineRoot?: string): boolean {
  let pid = 0;
  try {
    pid = Number(readFileSync(pidFile, 'utf8').trim());
  } catch {
    return false;
  }
  forgetEngine(pidFile);
  if (!isEngine(pid, platform, engineRoot)) return false;
  try {
    process.kill(pid);
    return true;
  } catch {
    return false;
  }
}
