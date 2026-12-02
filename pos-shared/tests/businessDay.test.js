import { describe, it, expect } from 'vitest';
import { getBusinessDay, validateBusinessDayRule } from '../src/businessDay.js';

const KARACHI = { timeZone: 'Asia/Karachi', startHour: 4 }; // UTC+5, no daylight saving

describe('business day (restaurant time zone, 4 AM start)', () => {
  it('just before 4 AM still belongs to the previous day; 4 AM starts the new one', () => {
    expect(getBusinessDay(new Date('2026-10-29T22:59:00Z'), KARACHI)).toBe('2026-10-29'); // 03:59 on the 30th
    expect(getBusinessDay(new Date('2026-10-29T23:00:00Z'), KARACHI)).toBe('2026-10-30'); // 04:00 on the 30th
  });
  it('midnight and early morning belong to the previous day', () => {
    expect(getBusinessDay(new Date('2026-10-29T19:00:00Z'), KARACHI)).toBe('2026-10-29'); // 00:00 on the 30th
    expect(getBusinessDay(new Date('2026-10-29T20:30:00Z'), KARACHI)).toBe('2026-10-29'); // 01:30 on the 30th
  });
  it('afternoon and evening belong to their own day', () => {
    expect(getBusinessDay(new Date('2026-10-30T07:00:00Z'), KARACHI)).toBe('2026-10-30'); // 12:00
    expect(getBusinessDay(new Date('2026-10-30T18:59:00Z'), KARACHI)).toBe('2026-10-30'); // 23:59
  });
  it('uses the restaurant time zone, not the computer\'s', () => {
    // 23:30 UTC on 30 Oct is already 04:30 on 31 Oct in Karachi, but still the 30th in London
    const instant = new Date('2026-10-30T23:30:00Z');
    expect(getBusinessDay(instant, KARACHI)).toBe('2026-10-31');
    expect(getBusinessDay(instant, { timeZone: 'Europe/London', startHour: 4 })).toBe('2026-10-30');
  });
  it('crosses month, year and leap-day boundaries correctly', () => {
    expect(getBusinessDay(new Date('2026-12-31T22:00:00Z'), KARACHI)).toBe('2026-12-31'); // 03:00 on 1 Jan
    expect(getBusinessDay(new Date('2026-12-31T23:30:00Z'), KARACHI)).toBe('2027-01-01'); // 04:30 on 1 Jan
    expect(getBusinessDay(new Date('2026-10-31T22:00:00Z'), KARACHI)).toBe('2026-10-31'); // 03:00 on 1 Nov
    expect(getBusinessDay(new Date('2028-02-29T21:00:00Z'), KARACHI)).toBe('2028-02-29'); // 02:00 on 1 Mar 2028
    expect(getBusinessDay(new Date('2027-02-28T21:00:00Z'), KARACHI)).toBe('2027-02-28'); // 02:00 on 1 Mar 2027
  });
  it('a start hour of 0 is the plain calendar day', () => {
    expect(getBusinessDay(new Date('2026-10-29T20:30:00Z'), { timeZone: 'Asia/Karachi', startHour: 0 })).toBe('2026-10-30');
  });
  it('copes with daylight saving in other time zones', () => {
    // New York clocks went back on 1 Nov 2026 at 02:00. 07:30 UTC on 1 Nov = 02:30 EST.
    expect(getBusinessDay(new Date('2026-11-01T07:30:00Z'), { timeZone: 'America/New_York', startHour: 4 })).toBe('2026-10-31');
    expect(getBusinessDay(new Date('2026-11-01T09:30:00Z'), { timeZone: 'America/New_York', startHour: 4 })).toBe('2026-11-01');
  });
  it('refuses bad input instead of guessing', () => {
    expect(() => getBusinessDay(new Date('x'), KARACHI)).toThrow(RangeError);
    expect(() => getBusinessDay('2026-10-29', KARACHI)).toThrow(RangeError);
    expect(() => getBusinessDay(new Date(), { timeZone: 'Mars/Base', startHour: 4 })).toThrow(/time zone/);
    for (const startHour of [-1, 24, 4.5, '4', undefined]) {
      expect(() => getBusinessDay(new Date(), { timeZone: 'Asia/Karachi', startHour })).toThrow(RangeError);
    }
  });
});

describe('the rule is configurable: other restaurants can start their day at another hour', () => {
  const instant = new Date('2026-10-29T21:30:00Z'); // 02:30 on the 30th in Karachi
  it('each start hour moves the boundary', () => {
    expect(getBusinessDay(instant, { timeZone: 'Asia/Karachi', startHour: 0 })).toBe('2026-10-30'); // midnight start
    expect(getBusinessDay(instant, { timeZone: 'Asia/Karachi', startHour: 2 })).toBe('2026-10-30'); // 02:30 is after 02:00
    expect(getBusinessDay(instant, { timeZone: 'Asia/Karachi', startHour: 3 })).toBe('2026-10-29');
    expect(getBusinessDay(instant, { timeZone: 'Asia/Karachi', startHour: 6 })).toBe('2026-10-29');
    expect(getBusinessDay(instant, { timeZone: 'Asia/Karachi', startHour: 23 })).toBe('2026-10-29');
  });
  it('every start hour from 0 to 23 behaves consistently around its own boundary', () => {
    for (let hour = 0; hour <= 23; hour += 1) {
      const rule = { timeZone: 'Asia/Karachi', startHour: hour };
      // Karachi is UTC+5: the 30th at `hour`:00 local is (hour - 5) UTC
      const atStart = new Date(Date.UTC(2026, 9, 30, hour - 5, 0, 0));
      const justBefore = new Date(atStart.getTime() - 60000);
      expect(getBusinessDay(atStart, rule), `start ${hour}:00`).toBe('2026-10-30');
      expect(getBusinessDay(justBefore, rule), `start ${hour}:00 minus a minute`).toBe('2026-10-29');
    }
  });
});

describe('validateBusinessDayRule (for a settings screen or settings from the server)', () => {
  it('accepts a good rule', () => {
    expect(validateBusinessDayRule({ timeZone: 'Asia/Karachi', startHour: 4 })).toBe('');
    expect(validateBusinessDayRule({ timeZone: 'Asia/Dubai', startHour: 0 })).toBe('');
    expect(validateBusinessDayRule({ timeZone: 'Europe/London', startHour: 23 })).toBe('');
  });
  it('explains every kind of problem', () => {
    expect(validateBusinessDayRule(null)).toMatch(/missing/);
    expect(validateBusinessDayRule({ timeZone: 'Asia/Karachi', startHour: 24 })).toMatch(/0 \(midnight\) to 23/);
    expect(validateBusinessDayRule({ timeZone: 'Asia/Karachi', startHour: -1 })).toMatch(/0 \(midnight\) to 23/);
    expect(validateBusinessDayRule({ timeZone: 'Asia/Karachi', startHour: 4.5 })).toMatch(/whole hour/);
    expect(validateBusinessDayRule({ timeZone: 'Asia/Karachi', startHour: '4' })).toMatch(/whole hour/);
    expect(validateBusinessDayRule({ timeZone: '', startHour: 4 })).toMatch(/time zone/);
    expect(validateBusinessDayRule({ timeZone: 'Mars/Base', startHour: 4 })).toMatch(/Unknown time zone/);
    expect(validateBusinessDayRule({ startHour: 4 })).toMatch(/time zone/);
  });
});
