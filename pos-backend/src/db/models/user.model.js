// A staff account. It always belongs to exactly one restaurant (restaurantId).
// Passwords are never stored: only a hash, which is hidden from normal queries (select: false).
// The login-related fields are created now so later steps need no database redesign.
import mongoose from 'mongoose';
import { ROLE_VALUES } from '../../domain/access.js';

// 3 to 32 characters: lowercase letters, numbers, dot, underscore, hyphen; must start with a letter or number.
export const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,31}$/;
export const USER_STATUSES = Object.freeze(['active', 'disabled']);

const userSchema = new mongoose.Schema(
  {
    // immutable: once set, it can never be changed to move a user to another restaurant
    restaurantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Restaurant', required: true, immutable: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, default: null }, // reserved for multi-branch; unused for now
    username: {
      type: String,
      required: true,
      trim: true,
      lowercase: true, // "Ali" and "ali" are the same person
      validate: { validator: (v) => USERNAME_PATTERN.test(v), message: 'username must be 3-32 lowercase letters, numbers, . _ or -' },
    },
    displayName: { type: String, required: true, trim: true, minlength: 1, maxlength: 60 },
    role: { type: String, enum: ROLE_VALUES, required: true },
    status: { type: String, enum: USER_STATUSES, default: 'active', required: true },

    passwordHash: { type: String, select: false },
    mustChangePassword: { type: Boolean, default: false },
    passwordChangedAt: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
    failedLoginCount: { type: Number, default: 0, min: 0 },
    lockedUntil: { type: Date, default: null },

    createdBy: { type: mongoose.Schema.Types.ObjectId, default: null },
    schemaVersion: { type: Number, default: 1 },
  },
  { timestamps: true }
);

// The same username can exist in two restaurants, but only once inside one.
userSchema.index({ restaurantId: 1, username: 1 }, { unique: true, name: 'users_restaurant_username_unique' });
// For questions like "is there still an active owner?"
userSchema.index({ restaurantId: 1, role: 1, status: 1 }, { name: 'users_restaurant_role_status' });

export const User = mongoose.model('User', userSchema);
