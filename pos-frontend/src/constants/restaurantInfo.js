// Business details printed on every receipt. Change these for each restaurant.
// (Phase 4 will move them into an admin settings screen.)
// Empty address / phone are simply left off the printout.
export const RESTAURANT_INFO = {
  name: 'Restro',
  address: '',
  phone: '',
  footerMessage: 'Thank you! We hope to see you again.',
  // DEFAULTS for the business day (the field names match the backend Restaurant record). Each restaurant will set
  // its own: late-night places may need a later start, 24-hour places any hour. The values are only ever read through
  // utilis/restaurantSettings.js, never used directly. A change should take effect from the NEXT business day.
  timezone: 'Asia/Karachi', // the restaurant's own clock (an IANA time zone name)
  businessDayStartHour: 4, // the day starts at 4 AM, so an order at 1:30 AM still belongs to the day before
  paperWidthMm: 80, // 80 for standard thermal rolls, 58 for narrow ones
};
