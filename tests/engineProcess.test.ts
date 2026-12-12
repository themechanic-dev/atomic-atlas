import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { engineCommand, forgetEngine, isEngine, programIsEngine, rememberEngine, stopLeftoverEngine, tasklistShowsEngine } from '../desktop/engineProcess';

describe("the assistant's engine never outlives the app", () => {
  it('on Linux starts the engine through setpriv with a parent-death signal', () => {
    const c = engineCommand('/data/llama-server', ['-m', 'model.gguf'], 'linux', true);
    expect(c.command).toBe('/usr/bin/setpriv');
    expect(c.args).toEqual(['--pdeathsig', 'KILL', '--', '/data/llama-server', '-m', 'model.gguf']);
  });

  it('starts it as it is where setpriv is missing, and on Windows', () => {
    expect(engineCommand('/data/llama-server', ['-x'], 'linux', false)).toEqual({ command: '/data/llama-server', args: ['-x'] });
    expect(engineCommand('C:\\a\\llama-server.exe', ['-x'], 'win32', true)).toEqual({ command: 'C:\\a\\llama-server.exe', args: ['-x'] });
  });

  it('reads the Windows process list', () => {
    expect(tasklistShowsEngine('"llama-server.exe","4242","Console","1","2,701,224 K"\r\n')).toBe(true);
    expect(tasklistShowsEngine('INFO: No tasks are running which match the specified criteria.')).toBe(false);
    expect(tasklistShowsEngine('"notepad.exe","4242","Console","1","12,000 K"')).toBe(false);
  });

  it('never takes an unrelated process for the engine', () => {
    expect(isEngine(process.pid)).toBe(false);
    expect(isEngine(0)).toBe(false);
    expect(isEngine(1)).toBe(false);
    expect(isEngine(Number.NaN)).toBe(false);
  });

  it('keeps and forgets the note of the engine, and leaves alone a note that is not an engine', () => {
    const dir = mkdtempSync(join(tmpdir(), 'aa-engine-'));
    const file = join(dir, 'engine.pid');
    rememberEngine(file, 4242);
    expect(readFileSync(file, 'utf8')).toBe('4242');
    forgetEngine(file);
    expect(existsSync(file)).toBe(false);
    // This test's own process is not a llama-server: it must not be stopped, and the note goes.
    writeFileSync(file, String(process.pid));
    expect(stopLeftoverEngine(file)).toBe(false);
    expect(existsSync(file)).toBe(false);
    expect(stopLeftoverEngine(join(dir, 'missing.pid'))).toBe(false);
  });

  it("takes only a llama-server inside the app's own engine folder for the engine", () => {
    const root = '/home/u/snap/atomic-atlas/common/profile/assistant/engine';
    expect(programIsEngine(`${root}/cpu/llama-b12308/llama-server`, root)).toBe(true);
    expect(programIsEngine(`${root}/`.replace(/\/$/, '') + '/vulkan/llama-server', `${root}/`)).toBe(true);
    // The user's own llama.cpp, or another app's: never stopped.
    expect(programIsEngine('/usr/local/bin/llama-server', root)).toBe(false);
    expect(programIsEngine('/home/u/llama.cpp/build/bin/llama-server', root)).toBe(false);
    expect(programIsEngine(`${root}-other/cpu/llama-server`, root)).toBe(false);
    expect(programIsEngine(`${root}/cpu/python3`, root)).toBe(false);
  });

  it('on Windows compares the path without regard to case, with backslashes', () => {
    const root = 'C:\\Users\\u\\AppData\\Roaming\\Atomic Atlas\\assistant\\engine';
    expect(programIsEngine(`${root}\\cpu\\llama-b12308\\llama-server.exe`, root, 'win32')).toBe(true);
    expect(programIsEngine('c:\\users\\U\\appdata\\roaming\\atomic atlas\\assistant\\engine\\cpu\\LLAMA-SERVER.EXE', root, 'win32')).toBe(true);
    // Another program's llama-server, or the same name outside the folder: never stopped.
    expect(programIsEngine('C:\\tools\\llama.cpp\\llama-server.exe', root, 'win32')).toBe(false);
    expect(programIsEngine(`${root}-old\\cpu\\llama-server.exe`, root, 'win32')).toBe(false);
    expect(programIsEngine(`${root}\\cpu\\notepad.exe`, root, 'win32')).toBe(false);
  });
});
