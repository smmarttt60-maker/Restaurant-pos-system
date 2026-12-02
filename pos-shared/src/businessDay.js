// The "business day" an order belongs to. A restaurant's day does not end at midnight:
// with a 4 AM start, an order at 01:30 still belongs to the day that began the previous morning.
// Used for the daily order-number restart and for "today's orders".
const formatters = new Map();

const getFormatter = (timeZone) => {
  if (!formatters.has(timeZone)) {
    formatters.set(
      timeZone,
      new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        hourCycle: 'h23',
      })
    );
  }
  return formatters.get(timeZone);
};

// Checks a business-day rule BEFORE it is used (for a settings screen, or for settings that arrive from the server).
// Returns '' when it is usable, otherwise a message saying what is wrong.
export const validateBusinessDayRule = (rule) => {
  if (!rule || typeof rule !== 'object') return 'The business-day rule is missing.';
  const { timeZone, startHour } = rule;
  if (!Number.isInteger(startHour) || startHour < 0 || startHour > 23) {
    return 'The business day must start at a whole hour from 0 (midnight) to 23.';
  }
  if (typeof timeZone !== 'string' || timeZone.trim() === '') return 'A time zone is needed.';
  try {
    getFormatter(timeZone);
  } catch {
    return `Unknown time zone: ${timeZone}`;
  }
  return '';
};

// date: a Date. timeZone: an IANA name such as 'Asia/Karachi'. startHour: 0 to 23.
// Returns 'YYYY-MM-DD'.
export const getBusinessDay = (date, { timeZone, startHour }) => {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) throw new RangeError('A valid date is needed');
  if (!Number.isInteger(startHour) || startHour < 0 || startHour > 23) {
    throw new RangeError('startHour must be a whole number from 0 to 23');
  }

  let parts;
  try {
    parts = getFormatter(timeZone).formatToParts(date);
  } catch {
    throw new RangeError(`Unknown time zone: ${timeZone}`);
  }
  const get = (type) => Number(parts.find((part) => part.type === type).value);
  const year = get('year');
  const month = get('month');
  const day = get('day');
  const hour = get('hour');

  // Before the start hour, the order still belongs to the previous calendar day.
  const calendar = new Date(Date.UTC(year, month - 1, day));
  if (hour < startHour) calendar.setUTCDate(calendar.getUTCDate() - 1);
  return calendar.toISOString().slice(0, 10);
};
