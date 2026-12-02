import { describe, it, expect } from 'vitest';
import { BUSINESS_DAY_DEFAULTS, resolveBusinessDayRule, getBusinessDayRuleProblem } from '../src/utilis/restaurantSettings.js';
import { RESTAURANT_INFO } from '../src/constants/restaurantInfo.js';
import { getDayKey } from '../src/utilis/orderLogic.js';

describe('the business-day rule comes from the restaurant\'s settings', () => {
  it('the defaults are Asia/Karachi and a 4 AM start, as in the approved architecture', () => {
    expect(BUSINESS_DAY_DEFAULTS).toEqual({ timeZone: 'Asia/Karachi', startHour: 4 });
    expect(resolveBusinessDayRule()).toEqual({ timeZone: 'Asia/Karachi', startHour: 4 });
    expect(Object.isFrozen(BUSINESS_DAY_DEFAULTS)).toBe(true);
  });
  it('the settings use the same field names as the backend Restaurant record', () => {
    expect(RESTAURANT_INFO).toHaveProperty('timezone');
    expect(RESTAURANT_INFO).toHaveProperty('businessDayStartHour');
  });
  it('another restaurant can use another hour or time zone', () => {
    expect(resolveBusinessDayRule({ timezone: 'Asia/Karachi', businessDayStartHour: 6 })).toEqual({ timeZone: 'Asia/Karachi', startHour: 6 });
    expect(resolveBusinessDayRule({ timezone: 'Asia/Dubai', businessDayStartHour: 0 })).toEqual({ timeZone: 'Asia/Dubai', startHour: 0 });
    // a late-night restaurant that starts its day at 6 AM: 05:30 still belongs to the day before
    const rule = resolveBusinessDayRule({ timezone: 'Asia/Karachi', businessDayStartHour: 6 });
    expect(getDayKey(new Date('2026-10-30T00:30:00Z'), rule)).toBe('2026-10-29'); // 05:30 in Karachi
    expect(getDayKey(new Date('2026-10-30T01:00:00Z'), rule)).toBe('2026-10-30'); // 06:00 in Karachi
  });
  it('a setting that is missing falls back to the default for that part only', () => {
    expect(resolveBusinessDayRule({})).toEqual(BUSINESS_DAY_DEFAULTS);
    expect(resolveBusinessDayRule({ businessDayStartHour: 2 })).toEqual({ timeZone: 'Asia/Karachi', startHour: 2 });
    expect(resolveBusinessDayRule({ timezone: 'Asia/Dubai' })).toEqual({ timeZone: 'Asia/Dubai', startHour: 4 });
    expect(resolveBusinessDayRule(null)).toEqual(BUSINESS_DAY_DEFAULTS);
  });
  it('an unusable setting never stops the restaurant taking orders, and the problem can be shown', () => {
    for (const bad of [{ businessDayStartHour: 24 }, { businessDayStartHour: 3.5 }, { businessDayStartHour: '4' }, { timezone: 'Mars/Base' }, { timezone: '' }]) {
      expect(resolveBusinessDayRule(bad)).toEqual(BUSINESS_DAY_DEFAULTS);
      expect(getBusinessDayRuleProblem(bad)).not.toBe('');
    }
    expect(getBusinessDayRuleProblem({ timezone: 'Asia/Karachi', businessDayStartHour: 4 })).toBe('');
    expect(getBusinessDayRuleProblem()).toBe('');
  });
});
