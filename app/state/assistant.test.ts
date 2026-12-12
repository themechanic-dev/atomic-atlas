// What comes back for a question asked before the conversation was cleared (New conversation,
// or Remove while the model is loading) is not shown in the new conversation (second review, 12/12).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
}

let pending: Pending[] = [];
let deltas: ((text: string) => void)[] = [];

const fakeShell = {
  status: () => Promise.resolve({ installed: true }),
  install: () => Promise.resolve({}),
  remove: () => Promise.resolve({ installed: false }),
  start: () => Promise.resolve({}),
  chat: () =>
    new Promise((resolve, reject) => {
      pending.push({ resolve, reject });
    }),
  onProgress: () => () => undefined,
  onDelta: (listener: (text: string) => void) => {
    deltas.push(listener);
    return () => {
      deltas = deltas.filter((l) => l !== listener);
    };
  },
};

const answer = (text: string) => ({ choices: [{ message: { role: 'assistant', content: text } }] });

/** Lets the awaits inside ask() run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  pending = [];
  deltas = [];
  vi.resetModules();
  vi.stubGlobal('window', { atomicAtlasShell: { kind: 'desktop', assistant: fakeShell } });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('a cleared conversation', () => {
  it('shows the answer to a question of the conversation on screen', async () => {
    const a = await import('./assistant');
    const asking = a.ask('What does 1 kt mean?');
    await settle();
    pending[0]?.resolve(answer('A thousand tonnes of TNT.'));
    await asking;
    expect(a.conversation.value.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(a.conversation.value[1]?.text).toBe('A thousand tonnes of TNT.');
    expect(a.thinking.value).toBe(false);
  });

  it('does not show an answer that arrives after New conversation', async () => {
    const a = await import('./assistant');
    const asking = a.ask('What does 1 kt mean?');
    await settle();
    deltas[0]?.('A thous');
    expect(a.partialAnswer.value).toBe('A thous');
    a.clearConversation();
    expect(a.partialAnswer.value).toBe('');
    deltas[0]?.('and tonnes');
    expect(a.partialAnswer.value).toBe('');
    pending[0]?.resolve(answer('A thousand tonnes of TNT.'));
    await asking;
    expect(a.conversation.value).toEqual([]);
    expect(a.thinking.value).toBe(false);

    // The next question is a conversation of its own.
    const next = a.ask('And 1 Mt?');
    await settle();
    pending[1]?.resolve(answer('A million tonnes of TNT.'));
    await next;
    expect(a.conversation.value.map((m) => m.text)).toEqual(['And 1 Mt?', 'A million tonnes of TNT.']);
  });

  it('does not show the error of a question cut short by Remove', async () => {
    const a = await import('./assistant');
    const asking = a.ask('What does 1 kt mean?');
    await settle();
    await a.removeAssistant();
    pending[0]?.reject(new Error('not running'));
    await asking;
    expect(a.conversation.value).toEqual([]);
    expect(a.thinking.value).toBe(false);
  });

  it('drops a question from a result still waiting, on New conversation and on Remove', async () => {
    const a = await import('./assistant');
    const ui = await import('./ui');
    ui.assistantQuestion.value = 'Ask about the blast wave';
    a.clearConversation();
    expect(ui.assistantQuestion.value).toBeNull();

    ui.assistantQuestion.value = 'Ask about the blast wave';
    await a.removeAssistant();
    expect(ui.assistantQuestion.value).toBeNull();
  });

  it('drops a waiting question as soon as Remove starts, before it is done', async () => {
    const a = await import('./assistant');
    const ui = await import('./ui');
    const original = fakeShell.remove;
    let finish: (status: { installed: boolean }) => void = () => undefined;
    fakeShell.remove = () =>
      new Promise<{ installed: boolean }>((resolve) => {
        finish = resolve;
      });
    try {
      ui.assistantQuestion.value = 'Ask about the blast wave';
      const removing = a.removeAssistant();
      expect(ui.assistantQuestion.value).toBeNull();
      finish({ installed: false });
      await removing;
    } finally {
      fakeShell.remove = original;
    }
  });

  it('still shows the error of a question in the conversation on screen', async () => {
    const a = await import('./assistant');
    const asking = a.ask('What does 1 kt mean?');
    await settle();
    pending[0]?.reject(new Error('not running'));
    await asking;
    expect(a.conversation.value.map((m) => m.role)).toEqual(['user', 'error']);
  });
});
