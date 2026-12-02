// The ONE place that works across restaurants: the list of restaurants itself.
// A restaurant is not "owned" by a restaurant, so it cannot be tenant-scoped. This is used for
// two things only: finding the restaurant someone is signing in to (by its code), and creating a
// restaurant from the onboarding script. It exposes nothing else, and nothing for staff or orders.
import { Restaurant, RESTAURANT_CODE_PATTERN } from './models/index.js';
import { toObjectId } from './objectId.js';

const normalizeCode = (code) => (typeof code === 'string' ? code.trim().toLowerCase() : null);

export const createPlatformRepository = () => ({
  // Only an ACTIVE restaurant can be signed in to. Unknown, malformed or suspended codes return null.
  async findActiveByCode(code) {
    const normalized = normalizeCode(code);
    if (!normalized || !RESTAURANT_CODE_PATTERN.test(normalized)) return null;
    return Restaurant.findOne({ code: normalized, status: 'active' }).lean();
  },

  async findById(id) {
    const objectId = toObjectId(id);
    return objectId ? Restaurant.findById(objectId).lean() : null;
  },

  async create(data) {
    const doc = await Restaurant.create(data);
    return doc.toObject();
  },
});
