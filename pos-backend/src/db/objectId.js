// Turns an ID into a real MongoDB ObjectId, or null if it is not one.
// Deliberately STRICT: only a 24-character hex string or an ObjectId is accepted.
// (mongoose.isValidObjectId also accepts numbers and any 12-character text.)
// Objects such as { "$ne": null } sent by an attacker are rejected here, so they can never
// become part of a database query.
import mongoose from 'mongoose';

const HEX_24 = /^[a-fA-F0-9]{24}$/;

export const toObjectId = (value) => {
  if (value instanceof mongoose.Types.ObjectId) return value;
  if (typeof value === 'string' && HEX_24.test(value)) return new mongoose.Types.ObjectId(value);
  return null;
};
