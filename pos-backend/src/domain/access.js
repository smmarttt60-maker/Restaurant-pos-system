// WHO MAY DO WHAT. This one file is the only place that knows about roles and permissions.
// The rest of the code asks "can this role do X?" and never looks at role names itself.
//
// To add a role later (for example Waiter): add it to ROLES, give it a rank, and list its
// permissions in ROLE_PERMISSIONS. Nothing else needs to change.

export const ROLES = Object.freeze({
  OWNER: 'owner',
  MANAGER: 'manager',
  CASHIER: 'cashier',
  KITCHEN: 'kitchen',
});
export const ROLE_VALUES = Object.freeze(Object.values(ROLES));

// A higher number means more authority. Equal numbers do not outrank each other.
// Used for rules like "a manager may only reset passwords of staff BELOW their own level".
const ROLE_RANK = Object.freeze({
  [ROLES.OWNER]: 3,
  [ROLES.MANAGER]: 2,
  [ROLES.CASHIER]: 1,
  [ROLES.KITCHEN]: 1,
});

export const PERMISSIONS = Object.freeze({
  ORDERS_CREATE: 'orders:create',
  ORDERS_READ: 'orders:read',
  ORDERS_UPDATE_STATUS: 'orders:updateStatus',
  ORDERS_CANCEL: 'orders:cancel',
  MENU_READ: 'menu:read',
  MENU_MANAGE: 'menu:manage',
  STAFF_READ: 'staff:read',
  STAFF_MANAGE: 'staff:manage',
  STAFF_RESET_PASSWORD: 'staff:resetPassword',
  REPORTS_VIEW: 'reports:view',
  SETTINGS_MANAGE: 'settings:manage',
  AUDIT_READ: 'audit:read',
});
export const PERMISSION_VALUES = Object.freeze(Object.values(PERMISSIONS));

const P = PERMISSIONS;
const everyone = [P.ORDERS_READ, P.ORDERS_UPDATE_STATUS, P.MENU_READ];

const ROLE_PERMISSIONS = Object.freeze({
  [ROLES.OWNER]: Object.freeze([...PERMISSION_VALUES]), // the owner can do everything
  [ROLES.MANAGER]: Object.freeze([
    ...everyone,
    P.ORDERS_CREATE,
    P.ORDERS_CANCEL,
    P.MENU_MANAGE,
    P.STAFF_READ,
    P.STAFF_MANAGE, // limited to staff below their own level (enforced when staff management is built)
    P.STAFF_RESET_PASSWORD,
    P.REPORTS_VIEW,
    P.AUDIT_READ,
  ]),
  [ROLES.CASHIER]: Object.freeze([...everyone, P.ORDERS_CREATE]),
  [ROLES.KITCHEN]: Object.freeze([...everyone]), // sees orders and moves them along; cannot create or cancel
});

const PERMISSION_SETS = Object.fromEntries(
  Object.entries(ROLE_PERMISSIONS).map(([role, list]) => [role, new Set(list)])
);

export const isKnownRole = (role) => ROLE_VALUES.includes(role);
export const isKnownPermission = (permission) => PERMISSION_VALUES.includes(permission);

export const permissionsFor = (role) => (isKnownRole(role) ? [...ROLE_PERMISSIONS[role]] : []);

// Deny by default: an unknown role, or an unknown permission name, is never allowed.
export const can = (role, permission) =>
  isKnownRole(role) && isKnownPermission(permission) && PERMISSION_SETS[role].has(permission);

// True only when `actorRole` has strictly more authority than `targetRole`.
export const outranks = (actorRole, targetRole) =>
  isKnownRole(actorRole) && isKnownRole(targetRole) && ROLE_RANK[actorRole] > ROLE_RANK[targetRole];
