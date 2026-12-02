// The ONLY way feature code reaches restaurant-owned data:
//   const repos = createRepositories(req.auth.restaurantId);
//   const staff = await repos.users.find({ status: 'active' });
// Every repository inside is locked to that one restaurant (see tenantRepository.js).
import { createTenantRepository } from './tenantRepository.js';
import { toObjectId } from './objectId.js';
import { User } from './models/index.js';

export const createRepositories = (restaurantId) => {
  const tenantId = toObjectId(restaurantId);
  if (!tenantId) throw new TypeError('A valid restaurantId is required');
  return Object.freeze({
    restaurantId: tenantId,
    users: createTenantRepository(User, tenantId),
    // later steps add: menu, orders, ...
  });
};
