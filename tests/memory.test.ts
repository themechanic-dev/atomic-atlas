import { describe, expect, it } from 'vitest';
import { lowMemoryFor } from '../desktop/memory';

const SMALL = 2_740_937_888;
const LARGE = 5_680_522_464;
const GIB = 2 ** 30;

describe('memory for the assistant', () => {
  it('warns on the 5.3 GB test machine where the small assistant stopped answering', () => {
    expect(lowMemoryFor(SMALL, 5.3 * GIB)).toBe(5.3 * GIB);
  });

  it('stays quiet for the small assistant on an 8 GB computer, warns for the large one there', () => {
    expect(lowMemoryFor(SMALL, 7.6 * GIB)).toBeNull();
    expect(lowMemoryFor(LARGE, 7.6 * GIB)).toBe(7.6 * GIB);
  });

  it('stays quiet for either on 16 GB', () => {
    expect(lowMemoryFor(SMALL, 15.5 * GIB)).toBeNull();
    expect(lowMemoryFor(LARGE, 15.5 * GIB)).toBeNull();
  });
});
