// Where the rest of the app gets the restaurant's business-day rule.
// Today the values come from constants/restaurantInfo.js. Later they will come from the restaurant's own
// settings (saved on the server and cached on the device); only this file changes then.
import { RESTAURANT_INFO } from '../constants/restaurantInfo.js';
import { validateBusinessDayRule } from '@pos-shared/businessDay.js';

// The rule used when a restaurant has not set one, or sets one that cannot work.
export const BUSINESS_DAY_DEFAULTS = Object.freeze({ timeZone: 'Asia/Karachi', startHour: 4 });

const readRule = (settings) => ({
  timeZone: settings?.timezone ?? BUSINESS_DAY_DEFAULTS.timeZone,
  startHour: settings?.businessDayStartHour ?? BUSINESS_DAY_DEFAULTS.startHour,
});

// '' if the settings give a usable rule, otherwise what is wrong (for a settings screen to show).
export const getBusinessDayRuleProblem = (settings = RESTAURANT_INFO) => validateBusinessDayRule(readRule(settings));

// The rule to use right now: { timeZone, startHour }. If the settings are unusable we fall back to the defaults
// instead of stopping the restaurant from taking orders; getBusinessDayRuleProblem is how a screen can warn about it.
export const resolveBusinessDayRule = (settings = RESTAURANT_INFO) => {
  const rule = readRule(settings);
  return validateBusinessDayRule(rule) === '' ? Object.freeze(rule) : BUSINESS_DAY_DEFAULTS;
};
