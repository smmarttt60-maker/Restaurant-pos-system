// Money is stored as INTEGER minor units. For PKR that is paisa: 100 paisa = Rs 1.
// Whole numbers never have the rounding errors that decimals have (0.1 + 0.2 !== 0.3).
// Only DISPLAY code turns paisa back into rupees (formatMoney).
export const CURRENCY = 'PKR';
export const MINOR_PER_MAJOR = 100;

// A safe, non-negative whole number of paisa (what every stored amount must be).
export const isMinorAmount = (value) => Number.isSafeInteger(value) && value >= 0;

// Rs 450 -> 45000. Only for turning typed or legacy rupee values into paisa.
export const rupeesToMinor = (rupees) => {
  const number = Number(rupees);
  if (!Number.isFinite(number)) throw new RangeError('rupeesToMinor needs a finite number');
  return Math.round(number * MINOR_PER_MAJOR);
};

// 45000 -> 450. For display and tests only.
export const minorToRupees = (minor) => minor / MINOR_PER_MAJOR;

// Round paisa to the nearest whole rupee (halves go up): 4550 -> 4600.
export const roundToWholeRupee = (minor) => Math.round(minor / MINOR_PER_MAJOR) * MINOR_PER_MAJOR;

// 160000 -> "Rs 1,600"   and   160050 -> "Rs 1,600.50"
// Anything that is not a whole number of paisa shows a dash instead of a wrong amount.
export const formatMoney = (minor, { symbol = 'Rs', locale = 'en-PK' } = {}) => {
  if (!Number.isSafeInteger(minor)) return `${symbol} \u2014`;
  const sign = minor < 0 ? '-' : '';
  const absolute = Math.abs(minor);
  const rupees = Math.trunc(absolute / MINOR_PER_MAJOR);
  const paisa = absolute % MINOR_PER_MAJOR;
  const fraction = paisa === 0 ? '' : `.${String(paisa).padStart(2, '0')}`;
  return `${sign}${symbol} ${rupees.toLocaleString(locale)}${fraction}`;
};
