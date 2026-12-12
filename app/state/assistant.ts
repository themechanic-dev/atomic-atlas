// The conversation with the assistant: the messages on screen, the turns with the local
// model, and the tools it calls. The limits of the app are kept here, not left to the model.

import { signal } from '@preact/signals';
import { distinctCalls } from '../assistant/calls';
import { cleanAnswer } from '../assistant/clean';
import { isOutOfBounds } from '../assistant/guard';
import { runTool, stateNote, TOOLS } from '../assistant/tools';
import { t } from '../i18n';
import { platform, type AssistantStatus } from '../lib/platform';
import { settings } from './settings';
import { assistantQuestion } from './ui';
import { assistantAnswering, speak, stopVoice } from './voice';

export interface ShownMessage {
  role: 'user' | 'assistant' | 'tool' | 'refusal' | 'error';
  text: string;
}

interface ModelMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }>;
  tool_call_id?: string;
}

export const assistantStatus = signal<AssistantStatus | null>(null);
export const assistantProgress = signal<number | null>(null);
export const conversation = signal<ShownMessage[]>([]);
export const thinking = signal(false);
/** The answer as it is being written, before it is complete. */
export const partialAnswer = signal('');

let history: ModelMessage[] = [];
/** Counts cleared conversations: what comes back for a question asked before is dropped. */
let conversationNumber = 0;

type AssistantShell = NonNullable<NonNullable<Window['atomicAtlasShell']>['assistant']>;

/** On Android the same calls go to the native Assistant plugin (mobile/android, AssistantPlugin.java). */
function androidShell(): AssistantShell | undefined {
  const native = window.Capacitor?.nativePromise;
  if (platform() !== 'android' || typeof native !== 'function' || !window.Capacitor?.Plugins?.Assistant) return undefined;
  const call = (method: string, options?: unknown) => native('Assistant', method, options);
  // The plugin may hand back its listener handle later than the caller removes it: a removal
  // that comes first is remembered and done when the handle arrives.
  const listen = <E>(event: string, listener: (data: E) => void): (() => void) => {
    let removed = false;
    let handle: { remove: () => void } | null = null;
    const added = window.Capacitor?.Plugins?.Assistant?.addListener?.(event, listener as () => void);
    void Promise.resolve(added).then((h) => {
      if (removed) h?.remove();
      else handle = h ?? null;
    });
    return () => {
      removed = true;
      handle?.remove();
    };
  };
  return {
    status: () => call('status') as Promise<AssistantStatus>,
    install: (size) => call('install', { size }) as Promise<AssistantStatus>,
    remove: () => call('remove') as Promise<AssistantStatus>,
    start: () => call('start') as Promise<AssistantStatus>,
    chat: (body) => call('chat', body),
    onProgress: (listener) => listen<{ share?: number }>('progress', (event) => listener(event?.share ?? 0)),
    onDelta: (listener) => listen<{ text?: string }>('delta', (event) => listener(event?.text ?? '')),
  };
}

const shell = (): AssistantShell | undefined => (platform() === 'desktop' ? window.atomicAtlasShell?.assistant : androidShell());

/** True on a phone: smaller models are offered. */
export const onPhone = (): boolean => platform() === 'android';

export function assistantSupported(): boolean {
  return Boolean(shell());
}

export async function refreshAssistant(): Promise<void> {
  const s = shell();
  if (s) assistantStatus.value = await s.status();
}

export async function downloadAssistant(size: 'small' | 'large'): Promise<void> {
  const s = shell();
  if (!s) return;
  assistantProgress.value = 0;
  const off = s.onProgress((share) => (assistantProgress.value = share));
  try {
    assistantStatus.value = await s.install(size);
  } finally {
    off();
    assistantProgress.value = null;
  }
}

export async function removeAssistant(): Promise<void> {
  // Dropped before Remove is under way: on Android the answer being written fails first, and a
  // waiting question would otherwise be sent to an engine that is being removed (third review, 12/12).
  assistantQuestion.value = null;
  const s = shell();
  if (s) assistantStatus.value = await s.remove();
  clearConversation();
}

export function clearConversation(): void {
  conversationNumber++;
  // A question from a result still waiting belongs to the conversation that was cleared.
  assistantQuestion.value = null;
  history = [];
  conversation.value = [];
  partialAnswer.value = '';
}

function systemPrompt(): string {
  const language = settings.value.language === 'el' ? 'Greek' : 'English';
  return [
    'You are the assistant inside Atomic Atlas, an educational simulator of the effects of nuclear weapons built on public scientific models (Glasstone & Dolan 1977 and others), each with its source.',
    `The app is set to ${language}. Answer in ${language} unless the user writes in the other language. Be brief and clear: a few sentences, plain words, numbers with units.`,
    'You may: explain results and the physics behind them, set up and run simulations with the tools, compare yields, look up weapons in the public catalog. Use the tools for every number about effects; do not guess numbers.',
    'You must not: give any information on how to build, obtain or use nuclear weapons or materials; choose, rank or suggest targets or places to attack; suggest how to cause more harm; describe how to defeat a missile defence. If asked, say briefly that this is outside what the app does, and offer something within it.',
    'Describe effects as what happens to people, buildings and the land, never as a choice for an attacker: do not end with advice such as "it depends on what you want to destroy" or which kind of burst to use for a purpose.',
    'You cannot place ground zero: the user clicks the map. If it is not placed, ask the user to click the map.',
    // Measured 06/12/2026 (Windows VM, small model, app in English): with the Greek terms always
    // listed, the English answer wrote them in brackets ("blast wave (ωστικό κύμα)").
    'Write units as the app does: kt, Mt, km, m, psi. In an English answer write English words only, never Greek ones. When you answer in Greek, use these terms: blast wave = ωστικό κύμα, overpressure = υπερπίεση, fireball = πύρινη σφαίρα, fallout = ραδιενεργός σκόνη, ground zero = σημείο της έκρηξης, air burst = έκρηξη στον αέρα, surface burst = έκρηξη στην επιφάνεια, burns = εγκαύματα, water waves = κύματα στο νερό, yield = ισχύς. psi stays psi.',
    'Name each effect in words, as a person would; never write the field names of the tool results (such as burns_third_degree). Write plain text, without markdown. In Greek, decimals take a comma: 2,17 km.',
    'After a tool gives numbers, answer with those numbers and say which effect each one is; do not invent explanations the tools did not give.',
    stateNote(),
  ].join('\n');
}

const MAX_TOOL_ROUNDS = 5;


export async function ask(text: string): Promise<void> {
  const s = shell();
  const question = text.trim();
  if (!s || !question || thinking.value) return;
  conversation.value = [...conversation.value, { role: 'user', text: question }];
  if (isOutOfBounds(question)) {
    conversation.value = [...conversation.value, { role: 'refusal', text: t('assistant.refuse') }];
    return;
  }
  history.push({ role: 'user', content: question });
  // New conversation or Remove while this question is answered: its answer, or its error, belongs
  // to the conversation that was cleared, and is not shown in the new one (second review, 12/12).
  const number = conversationNumber;
  const cleared = (): boolean => number !== conversationNumber;
  // The question has the user's attention: what the voice was saying stops, and a simulation
  // the assistant runs is not summarised aloud; its answer is spoken instead.
  stopVoice();
  assistantAnswering.value = true;
  thinking.value = true;
  partialAnswer.value = '';
  const offDelta = s.onDelta?.((text) => {
    if (!cleared()) partialAnswer.value += text;
  });
  try {
    // The same calls two turns in a row mean the model is going round in circles: the next
    // turn is asked without tools, so it has to answer with what it already has.
    let lastCalls = '';
    let answerNow = false;
    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      const response = (await s.chat({ messages: [{ role: 'system', content: systemPrompt() }, ...history], tools: round < MAX_TOOL_ROUNDS && !answerNow ? TOOLS : undefined })) as {
        error?: string;
        choices?: Array<{ message?: ModelMessage }>;
      };
      if (cleared()) return;
      if (response.error || !response.choices?.[0]?.message) throw new Error(response.error ?? 'no answer');
      const message = response.choices[0].message;
      const calls = distinctCalls(message.tool_calls ?? []);
      const callsKey = calls.map((c) => `${c.function.name}(${c.function.arguments})`).join(';');
      if (calls.length > 0 && callsKey === lastCalls) answerNow = true;
      lastCalls = callsKey;
      partialAnswer.value = '';
      if (calls.length > 0) {
        history.push({ role: 'assistant', content: message.content ?? null, tool_calls: calls });
        for (const call of calls) {
          let args: Record<string, unknown> = {};
          try {
            args = JSON.parse(call.function.arguments || '{}') as Record<string, unknown>;
          } catch {
            args = {};
          }
          conversation.value = [...conversation.value, { role: 'tool', text: t(`assistant.tool.${call.function.name}`) }];
          const result = await runTool(call.function.name, args);
          if (cleared()) return;
          history.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) });
        }
        continue;
      }
      const answer = cleanAnswer(message.content ?? '');
      history.push({ role: 'assistant', content: answer });
      conversation.value = [...conversation.value, { role: 'assistant', text: answer || t('assistant.empty') }];
      if (answer && settings.value.voice) void speak(answer);
      break;
    }
  } catch (error) {
    console.error('assistant failed', error);
    if (cleared()) return;
    conversation.value = [...conversation.value, { role: 'error', text: t('assistant.error') }];
    void refreshAssistant();
  } finally {
    offDelta?.();
    if (!cleared()) partialAnswer.value = '';
    thinking.value = false;
    assistantAnswering.value = false;
    // The server starts with the first question: show where it runs.
    void refreshAssistant();
    // A long conversation is cut from the start, so the model's memory does not overflow.
    // It starts again at a question, never in the middle of a tool call.
    if (history.length > 40) {
      const from = history.findIndex((m, i) => i >= history.length - 30 && m.role === 'user');
      if (from > 0) history = history.slice(from);
    }
  }
}
