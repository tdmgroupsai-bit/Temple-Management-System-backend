import slugifyLib from 'slugify';

export function toSlug(text: string): string {
  const slug = slugifyLib(text, { lower: true, strict: true, trim: true });
  return slug || 'item';
}

/**
 * Unique slug within a scope (§11.11): "shikhar", "shikhar-2", "shikhar-3"…
 * `exists` answers whether a slug is already taken in the scope.
 */
export async function uniqueSlug(text: string, exists: (slug: string) => Promise<boolean>): Promise<string> {
  const base = toSlug(text);
  let slug = base;
  for (let n = 2; await exists(slug); n++) slug = `${base}-${n}`;
  return slug;
}
