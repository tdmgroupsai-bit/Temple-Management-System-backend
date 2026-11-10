import { PermissionScope } from '@prisma/client';

/**
 * The permission catalog (§6.2). Defined in code, synced into the `permissions` table on every boot.
 * To add a permission: add it here, guard the route with @RequirePermission, and it appears in the
 * Super Admin panel (GET /permissions) after the next deploy. See docs/RBAC.md.
 */
export const PERMISSION_CATALOG = [
  { group: 'Temple', key: 'temple.view', label: 'View temple dashboard and settings' },
  { group: 'Temple', key: 'temple.update', label: 'Edit temple profile, timings and images' },
  { group: 'Staff', key: 'staff.view', label: 'View staff list and profiles' },
  { group: 'Staff', key: 'staff.manage', label: 'Add, edit, deactivate staff and assign designations' },
  { group: 'Staff', key: 'shift.manage', label: 'Create and edit shifts' },
  { group: 'Attendance', key: 'attendance.mark_own', label: 'Check in and out with the temple QR' },
  { group: 'Attendance', key: 'attendance.view', label: 'View all staff attendance' },
  {
    group: 'Attendance',
    key: 'attendance.manage',
    label: 'Mark or correct attendance, attendance settings, rotate QR',
  },
  { group: 'Attendance', key: 'leave.request', label: 'Request leave' },
  { group: 'Attendance', key: 'leave.approve', label: 'Approve or reject leave' },
  { group: 'Inventory', key: 'inventory.view', label: 'View items and stock' },
  { group: 'Inventory', key: 'inventory.manage', label: 'Manage inventory categories and items' },
  { group: 'Inventory', key: 'stock.in', label: 'Record stock in' },
  { group: 'Inventory', key: 'stock.out', label: 'Record stock out (usage, bhojanshala, damaged)' },
  { group: 'Inventory', key: 'stock.adjust', label: 'Record stock adjustments' },
  { group: 'Inventory', key: 'vendor.manage', label: 'Manage vendors' },
  { group: 'Inventory', key: 'purchase.create', label: 'Record purchases' },
  { group: 'Inventory', key: 'purchase.view', label: 'View purchases' },
  { group: 'Assets', key: 'asset.view', label: 'View asset register' },
  { group: 'Assets', key: 'asset.manage', label: 'Add and edit assets' },
  { group: 'Assets', key: 'asset.verify', label: 'Record asset verification' },
  { group: 'Expenses', key: 'expense.create', label: 'Submit expenses' },
  { group: 'Expenses', key: 'expense.view', label: 'View all expenses' },
  { group: 'Expenses', key: 'expense.approve', label: 'Approve or reject expenses' },
  { group: 'Events', key: 'event.view', label: 'View events' },
  { group: 'Events', key: 'event.manage', label: 'Create and edit events' },
  { group: 'Events', key: 'event.registrations.manage', label: 'View and manage event registrations' },
  { group: 'Campaigns', key: 'campaign.view', label: 'View campaigns and their totals' },
  {
    group: 'Campaigns',
    key: 'campaign.manage',
    label: 'Create and edit temple campaigns, temple donation categories',
  },
  {
    group: 'Campaigns',
    key: 'campaign.review',
    label: 'Approve or reject devotee campaigns; pause or close any campaign',
  },
  { group: 'Campaigns', key: 'pledge.view', label: 'View pledges including contact details' },
  { group: 'Campaigns', key: 'pledge.manage', label: 'Mark pledges reminded or cancelled' },
  { group: 'Halls', key: 'hall.manage', label: 'Manage halls and slots' },
  { group: 'Halls', key: 'hall.booking.view', label: 'View hall booking requests' },
  { group: 'Halls', key: 'hall.booking.review', label: 'Approve, reject or create hall bookings' },
  { group: 'Community', key: 'volunteer.view', label: 'View volunteers' },
  { group: 'Community', key: 'volunteer.manage', label: 'Add volunteers, approve volunteer applications' },
  { group: 'Community', key: 'devotee.view', label: 'View devotees following the temple' },
  { group: 'Reports', key: 'report.view', label: 'View reports' },
  { group: 'Reports', key: 'report.export', label: 'Export reports to Excel' },
  { group: 'Audit', key: 'audit.view', label: 'View the temple audit log' },
] as const satisfies readonly { group: string; key: string; label: string }[];

export type PermissionKey = (typeof PERMISSION_CATALOG)[number]['key'];

/** Every catalog permission has TEMPLE scope in Phase 1 (§6.1). */
export const PERMISSION_SCOPE = PermissionScope.TEMPLE;

export const ALL_PERMISSION_KEYS: PermissionKey[] = PERMISSION_CATALOG.map((p) => p.key);

const KEY_SET = new Set<string>(ALL_PERMISSION_KEYS);
export function isPermissionKey(key: string): key is PermissionKey {
  return KEY_SET.has(key);
}

/** Starter designation presets (§6.5), seeded with isSystem = true and fully editable afterwards. */
const PRESET_BASE: PermissionKey[] = ['attendance.mark_own', 'leave.request'];

export const DESIGNATION_PRESETS: { name: string; description: string; permissions: PermissionKey[] }[] = [
  {
    name: 'Mantri',
    description: 'Secretary',
    permissions: [
      ...PRESET_BASE,
      'temple.view',
      'staff.view',
      'shift.manage',
      'attendance.view',
      'attendance.manage',
      'leave.approve',
      'event.view',
      'event.manage',
      'event.registrations.manage',
      'campaign.view',
      'campaign.manage',
      'campaign.review',
      'pledge.view',
      'hall.booking.view',
      'hall.booking.review',
      'volunteer.view',
      'volunteer.manage',
      'devotee.view',
      'report.view',
    ],
  },
  {
    name: 'Koshadhyaksh',
    description: 'Treasurer',
    permissions: [
      ...PRESET_BASE,
      'temple.view',
      'expense.view',
      'expense.approve',
      'purchase.view',
      'inventory.view',
      'asset.view',
      'campaign.view',
      'pledge.view',
      'pledge.manage',
      'report.view',
      'report.export',
      'audit.view',
    ],
  },
  {
    name: 'Munim Saab',
    description: 'Accountant and office manager',
    permissions: [
      ...PRESET_BASE,
      'temple.view',
      'expense.create',
      'expense.view',
      'purchase.create',
      'purchase.view',
      'vendor.manage',
      'stock.in',
      'stock.out',
      'inventory.view',
      'campaign.view',
      'pledge.view',
      'pledge.manage',
      'event.registrations.manage',
      'hall.booking.view',
      'report.view',
    ],
  },
  {
    name: 'Mukhya Pujari',
    description: 'Head priest',
    permissions: [
      ...PRESET_BASE,
      'temple.view',
      'staff.view',
      'attendance.view',
      'inventory.view',
      'stock.out',
      'event.view',
      'asset.view',
    ],
  },
  { name: 'Pujari', description: 'Priest', permissions: [...PRESET_BASE, 'inventory.view', 'stock.out'] },
  {
    name: 'Bhandari',
    description: 'Store keeper',
    permissions: [
      ...PRESET_BASE,
      'inventory.view',
      'inventory.manage',
      'stock.in',
      'stock.out',
      'stock.adjust',
      'vendor.manage',
      'purchase.create',
      'purchase.view',
      'asset.view',
    ],
  },
  {
    name: 'Bhojanshala Prabandhak',
    description: 'Dining hall manager',
    permissions: [...PRESET_BASE, 'inventory.view', 'stock.out'],
  },
  { name: 'Karmachari', description: 'General staff', permissions: [...PRESET_BASE] },
];
