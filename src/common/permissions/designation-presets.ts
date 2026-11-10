import { Prisma } from '@prisma/client';
import { toSlug } from '../utils/slug';
import { DESIGNATION_PRESETS } from './permission-catalog';

/**
 * Creates the starter designations (§6.5) for an organisation: `isSystem = true`, fully editable
 * afterwards. Presets that already exist (same slug) are left untouched, so it is safe to repeat.
 * Returns designation ids by preset name.
 */
export async function createPresetDesignations(
  client: Prisma.TransactionClient,
  organizationId: string,
): Promise<Map<string, string>> {
  const permissions = await client.permission.findMany({ select: { id: true, key: true } });
  const idByKey = new Map(permissions.map((p) => [p.key, p.id]));
  const ids = new Map<string, string>();
  for (const [index, preset] of DESIGNATION_PRESETS.entries()) {
    const slug = toSlug(preset.name);
    const existing = await client.designation.findUnique({
      where: { organizationId_slug: { organizationId, slug } },
      select: { id: true },
    });
    const row =
      existing ??
      (await client.designation.create({
        data: {
          organizationId,
          name: preset.name,
          slug,
          description: preset.description,
          isSystem: true,
          sortOrder: index + 1,
          permissions: {
            create: preset.permissions
              .filter((key) => idByKey.has(key))
              .map((key) => ({ permissionId: idByKey.get(key)! })),
          },
        },
        select: { id: true },
      }));
    ids.set(preset.name, row.id);
  }
  return ids;
}
