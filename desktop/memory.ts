// Whether the computer has enough memory for the assistant's model, besides the app itself.

import { totalmem } from 'node:os';

/**
 * Memory the app and the system need besides the model. Measured 05/12/2026 (VM 301, 5.3 GB,
 * no graphics card): with the small model (2.7 GB) and a dense 3D city open, memory ran out,
 * the assistant gave no answer in 8 minutes and Ubuntu showed "Not Responding".
 */
export const MEMORY_BESIDES_MODEL = 3.2e9;

/** The computer's memory, in bytes, when it is little for a model of this size; otherwise null. */
export function lowMemoryFor(modelBytes: number, total: number = totalmem()): number | null {
  return total < modelBytes + MEMORY_BESIDES_MODEL ? total : null;
}
