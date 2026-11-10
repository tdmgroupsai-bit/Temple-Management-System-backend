import { toSlug, uniqueSlug } from '../../src/common/utils/slug';

describe('slugs', () => {
  it('lower-cases and strips punctuation', () => {
    expect(toSlug('Shri Parshwanath Jain Mandir')).toBe('shri-parshwanath-jain-mandir');
    expect(toSlug("Rahul's birthday for Jeev Daya!")).toBe('rahuls-birthday-for-jeev-daya');
  });

  it('falls back when nothing usable remains', () => {
    expect(toSlug('!!!')).toBe('item');
  });

  it('adds numeric suffixes until the slug is free within its scope', async () => {
    const taken = new Set(['jirnoddhar', 'jirnoddhar-2']);
    await expect(uniqueSlug('Jirnoddhar', async (s) => taken.has(s))).resolves.toBe('jirnoddhar-3');
    await expect(uniqueSlug('Paryushan', async (s) => taken.has(s))).resolves.toBe('paryushan');
  });
});
