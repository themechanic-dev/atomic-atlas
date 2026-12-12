import { describe, expect, it } from 'vitest';
import { helpersStoppedFromOutside } from '../desktop/sessionEnd';

describe('ending the app when the session stops its helpers first', () => {
  it('ends on Linux when the GPU helper cannot be started (logout, VM 301, 12/12)', () => {
    expect(helpersStoppedFromOutside('linux', { type: 'GPU', reason: 'launch-failed' })).toBe(true);
  });

  it('keeps going when the GPU helper dies: Chromium starts it again', () => {
    for (const reason of ['killed', 'crashed', 'abnormal-exit', 'oom', 'clean-exit']) {
      expect(helpersStoppedFromOutside('linux', { type: 'GPU', reason })).toBe(false);
    }
  });

  it('keeps going when another helper is lost, even one that cannot start', () => {
    expect(helpersStoppedFromOutside('linux', { type: 'Utility', reason: 'killed' })).toBe(false);
    expect(helpersStoppedFromOutside('linux', { type: 'Utility', reason: 'launch-failed' })).toBe(false);
  });

  it('leaves Windows and macOS alone: their GPU helper does not start through a zygote', () => {
    expect(helpersStoppedFromOutside('win32', { type: 'GPU', reason: 'launch-failed' })).toBe(false);
    expect(helpersStoppedFromOutside('darwin', { type: 'GPU', reason: 'launch-failed' })).toBe(false);
  });
});
