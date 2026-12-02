// A restaurant (a "tenant"). Its _id is what every restaurant-owned record points to.
// Restaurants are managed by YOU (the vendor), through a command-line script, never by the public.
import mongoose from 'mongoose';

// 3 to 30 characters: lowercase letters, numbers and hyphens, not starting or ending with a hyphen.
export const RESTAURANT_CODE_PATTERN = /^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/;
// Words that could be confused with parts of the system or other people's sites.
export const RESERVED_CODES = Object.freeze(['admin', 'api', 'app', 'www', 'support', 'login', 'root', 'system', 'staff']);
export const RESTAURANT_STATUSES = Object.freeze(['active', 'suspended']);

const isValidTimezone = (value) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
};

const restaurantSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      validate: [
        { validator: (v) => RESTAURANT_CODE_PATTERN.test(v), message: 'code must be 3-30 lowercase letters, numbers or hyphens' },
        { validator: (v) => !RESERVED_CODES.includes(v), message: 'code is reserved' },
      ],
    },
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: 80 },
    status: { type: String, enum: RESTAURANT_STATUSES, default: 'active', required: true },
    // Used to work out the "business day" an order belongs to (a late-night order counts for the day before).
    timezone: {
      type: String,
      default: 'Asia/Karachi',
      validate: { validator: isValidTimezone, message: 'timezone must be a valid IANA time zone name' },
    },
    businessDayStartHour: { type: Number, default: 4, min: 0, max: 23, validate: Number.isInteger },
    address: { type: String, trim: true, maxlength: 200 },
    phone: { type: String, trim: true, maxlength: 30 },
    schemaVersion: { type: Number, default: 1 },
  },
  { timestamps: true }
);

restaurantSchema.index({ code: 1 }, { unique: true, name: 'restaurants_code_unique' });

export const Restaurant = mongoose.model('Restaurant', restaurantSchema);
