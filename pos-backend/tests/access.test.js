import { describe, it, expect } from 'vitest';
import {
  ROLES,
  ROLE_VALUES,
  PERMISSIONS,
  PERMISSION_VALUES,
  can,
  permissionsFor,
  outranks,
  isKnownRole,
  isKnownPermission,
} from '../src/domain/access.js';

const P = PERMISSIONS;

// The expected table, written out in full on purpose: if someone changes who can do what,
// this test fails and forces a conscious decision.
const EXPECTED = {
  owner: [...PERMISSION_VALUES],
  manager: [
    P.ORDERS_CREATE, P.ORDERS_READ, P.ORDERS_UPDATE_STATUS, P.ORDERS_CANCEL,
    P.MENU_READ, P.MENU_MANAGE,
    P.STAFF_READ, P.STAFF_MANAGE, P.STAFF_RESET_PASSWORD,
    P.REPORTS_VIEW, P.AUDIT_READ,
  ],
  cashier: [P.ORDERS_CREATE, P.ORDERS_READ, P.ORDERS_UPDATE_STATUS, P.MENU_READ],
  kitchen: [P.ORDERS_READ, P.ORDERS_UPDATE_STATUS, P.MENU_READ],
};

describe('roles and permissions table', () => {
  it('has exactly the four approved roles', () => {
    expect([...ROLE_VALUES].sort()).toEqual(['cashier', 'kitchen', 'manager', 'owner']);
  });

  it.each(Object.keys(EXPECTED))('%s has exactly the expected permissions', (role) => {
    expect([...permissionsFor(role)].sort()).toEqual([...EXPECTED[role]].sort());
  });

  it('every permission a role has is a real permission (no typos)', () => {
    for (const role of ROLE_VALUES) {
      for (const permission of permissionsFor(role)) expect(isKnownPermission(permission)).toBe(true);
    }
  });

  it('can() agrees with the table for every role and every permission', () => {
    for (const role of ROLE_VALUES) {
      for (const permission of PERMISSION_VALUES) {
        expect(can(role, permission), `${role} / ${permission}`).toBe(EXPECTED[role].includes(permission));
      }
    }
  });

  it('the owner can do everything', () => {
    for (const permission of PERMISSION_VALUES) expect(can(ROLES.OWNER, permission)).toBe(true);
  });

  it('only the owner can change restaurant settings', () => {
    expect(ROLE_VALUES.filter((role) => can(role, P.SETTINGS_MANAGE))).toEqual(['owner']);
  });

  it('kitchen staff cannot create or cancel orders, see staff, or see reports', () => {
    for (const permission of [P.ORDERS_CREATE, P.ORDERS_CANCEL, P.STAFF_READ, P.STAFF_MANAGE, P.REPORTS_VIEW, P.MENU_MANAGE]) {
      expect(can(ROLES.KITCHEN, permission)).toBe(false);
    }
  });

  it('cashiers can take orders but cannot manage menu, staff, reports or settings', () => {
    expect(can(ROLES.CASHIER, P.ORDERS_CREATE)).toBe(true);
    for (const permission of [P.ORDERS_CANCEL, P.MENU_MANAGE, P.STAFF_MANAGE, P.STAFF_RESET_PASSWORD, P.REPORTS_VIEW, P.SETTINGS_MANAGE, P.AUDIT_READ]) {
      expect(can(ROLES.CASHIER, permission)).toBe(false);
    }
  });
});

describe('deny by default', () => {
  it.each([undefined, null, '', 'admin', 'OWNER', 'Owner', ' owner', 'superuser', 42, {}, [], '__proto__', 'constructor', 'toString', 'hasOwnProperty'])(
    'role %j is never allowed anything',
    (role) => {
      expect(isKnownRole(role)).toBe(false);
      for (const permission of PERMISSION_VALUES) expect(can(role, permission)).toBe(false);
      expect(permissionsFor(role)).toEqual([]);
    }
  );

  it.each([undefined, null, '', 'orders:everything', 'ORDERS:READ', 42, {}, '__proto__', 'constructor'])(
    'permission %j is never allowed, even for the owner',
    (permission) => {
      expect(can(ROLES.OWNER, permission)).toBe(false);
    }
  );
});

describe('the tables cannot be changed while the program runs', () => {
  it('constants are frozen', () => {
    expect(Object.isFrozen(ROLES)).toBe(true);
    expect(Object.isFrozen(PERMISSIONS)).toBe(true);
    expect(Object.isFrozen(ROLE_VALUES)).toBe(true);
    expect(Object.isFrozen(PERMISSION_VALUES)).toBe(true);
  });

  it('permissionsFor() hands out a copy: changing it does not change what a role can do', () => {
    const copy = permissionsFor(ROLES.KITCHEN);
    copy.push(P.SETTINGS_MANAGE);
    expect(can(ROLES.KITCHEN, P.SETTINGS_MANAGE)).toBe(false);
    expect(permissionsFor(ROLES.KITCHEN)).not.toContain(P.SETTINGS_MANAGE);
  });
});

describe('outranks (used for "only reset staff below your own level")', () => {
  it('follows owner > manager > cashier/kitchen', () => {
    expect(outranks('owner', 'manager')).toBe(true);
    expect(outranks('owner', 'cashier')).toBe(true);
    expect(outranks('manager', 'cashier')).toBe(true);
    expect(outranks('manager', 'kitchen')).toBe(true);
    expect(outranks('manager', 'owner')).toBe(false);
    expect(outranks('cashier', 'manager')).toBe(false);
  });

  it('nobody outranks their own level, and cashier and kitchen are equals', () => {
    for (const role of ROLE_VALUES) expect(outranks(role, role)).toBe(false);
    expect(outranks('cashier', 'kitchen')).toBe(false);
    expect(outranks('kitchen', 'cashier')).toBe(false);
  });

  it('unknown roles never outrank or get outranked', () => {
    expect(outranks('hacker', 'cashier')).toBe(false);
    expect(outranks('owner', 'hacker')).toBe(false);
    expect(outranks(undefined, undefined)).toBe(false);
  });
});
