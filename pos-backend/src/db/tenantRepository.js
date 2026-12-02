// THE WALL BETWEEN RESTAURANTS.
//
// Everything a restaurant owns (staff, menu, orders...) is read and written ONLY through one of
// these repositories, created for ONE restaurant. The restaurant ID is added by this code itself.
// A caller cannot pass a different restaurant, cannot remove the restriction, and cannot reach
// into another collection. Even a hostile filter such as { $or: [ { restaurantId: "someone else" } ] }
// is either refused or forced to stay inside the restaurant:
//
//   - every query becomes  { $and: [ { restaurantId: <this restaurant> }, <your filter> ] }
//   - the words "restaurantId" and a list of dangerous operators ($where, $lookup, $out...) are
//     refused anywhere inside filters, updates and pipelines
//   - updates may use only a short allow-list of operators ($set, $inc...), so a whole document can never
//     be swapped and no field can be renamed onto restaurantId; upsert is not offered
//   - there is NO delete method: records are archived or cancelled, never erased
//   - an ID that is not a real ObjectId simply finds nothing (it is never put into a query)
//
// Results are plain objects ("lean"), so nobody can accidentally call .save() on an unscoped document.
import { toObjectId } from './objectId.js';

export class TenantScopeError extends Error {
  constructor(message) {
    super(message);
    this.name = 'TenantScopeError';
  }
}

const MAX_DEPTH = 20;
const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 1000;

// Operators that run code, read other collections, or write elsewhere.
const FORBIDDEN_KEYS = new Set([
  '$where', '$function', '$accumulator',
  '$lookup', '$graphLookup', '$unionWith', '$out', '$merge', '$documents',
  '$collStats', '$indexStats', '$currentOp', '$listSessions', '$listLocalSessions',
  '$search', '$searchMeta', '$vectorSearch', '$geoNear',
]);

// Updates may ONLY use these operators (an allow-list is safer than a block-list: anything not
// listed is refused). $rename is deliberately absent: it carries field names as VALUES, so
// { $rename: { x: 'restaurantId' } } would overwrite the restaurant link without naming it as a key.
const ALLOWED_UPDATE_OPERATORS = new Set([
  '$set', '$unset', '$inc', '$mul', '$min', '$max', '$currentDate',
  '$push', '$pull', '$pullAll', '$addToSet', '$pop',
]);

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;

const assertPlainObject = (value, what) => {
  if (!isPlainObject(value)) throw new TenantScopeError(`${what} must be a plain object`);
};

// Walks anything that will become part of a query and refuses the dangerous parts.
const assertSafe = (value, what, depth = 0) => {
  if (depth > MAX_DEPTH) throw new TenantScopeError(`${what} is nested too deeply`);
  if (value === null || typeof value !== 'object') return;
  if (value._bsontype || value instanceof Date || value instanceof RegExp || ArrayBuffer.isView(value)) return;
  if (Array.isArray(value)) {
    for (const item of value) assertSafe(item, what, depth + 1);
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (key === 'restaurantId' || key.endsWith('.restaurantId')) {
      throw new TenantScopeError(`${what} may not mention restaurantId (the repository adds it)`);
    }
    if (FORBIDDEN_KEYS.has(key)) throw new TenantScopeError(`${what} may not use ${key}`);
    assertSafe(child, what, depth + 1);
  }
};

const assertFilter = (filter) => {
  assertPlainObject(filter, 'filter');
  assertSafe(filter, 'filter');
};

const assertUpdate = (update) => {
  assertPlainObject(update, 'update');
  const keys = Object.keys(update);
  if (keys.length === 0) throw new TenantScopeError('update must not be empty');
  for (const key of keys) {
    if (!ALLOWED_UPDATE_OPERATORS.has(key)) {
      throw new TenantScopeError(
        `update may only use ${[...ALLOWED_UPDATE_OPERATORS].join(', ')} (got "${key}"; replacing a whole document is not allowed)`
      );
    }
  }
  assertSafe(update, 'update');
};

const readOptions = (options = {}) => {
  const { sort, limit = DEFAULT_LIMIT, skip = 0, select, session } = options;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw new TenantScopeError(`limit must be a whole number from 1 to ${MAX_LIMIT}`);
  }
  if (!Number.isInteger(skip) || skip < 0) throw new TenantScopeError('skip must be a whole number, 0 or more');
  if (sort !== undefined) {
    assertPlainObject(sort, 'sort');
    assertSafe(sort, 'sort');
  }
  if (select !== undefined) {
    if (typeof select === 'string') {
      if (!/^[\w\s+.-]*$/.test(select)) throw new TenantScopeError('select contains unexpected characters');
      if (/restaurantId/.test(select)) throw new TenantScopeError('select may not mention restaurantId');
    } else {
      assertPlainObject(select, 'select');
      assertSafe(select, 'select');
    }
  }
  return { sort, limit, skip, select, session };
};

export const createTenantRepository = (Model, restaurantId) => {
  const tenantId = toObjectId(restaurantId);
  if (!tenantId) throw new TypeError('A valid restaurantId is required to create a tenant repository');

  // Fields marked select:false (such as passwordHash) are removed from results of create().
  const hiddenPaths = Object.entries(Model.schema.paths)
    .filter(([, path]) => path.options?.select === false)
    .map(([name]) => name);

  const scope = (filter = {}) => {
    assertFilter(filter);
    return { $and: [{ restaurantId: tenantId }, filter] };
  };

  const toPlain = (doc) => {
    const plain = doc.toObject();
    for (const name of hiddenPaths) delete plain[name];
    return plain;
  };

  const find = async (filter = {}, options) => {
    const { sort, limit, skip, select, session } = readOptions(options);
    const query = Model.find(scope(filter)).limit(limit).skip(skip);
    if (sort) query.sort(sort);
    if (select) query.select(select);
    if (session) query.session(session);
    return query.lean();
  };

  const findOne = async (filter = {}, options) => {
    const { sort, select, session } = readOptions(options);
    const query = Model.findOne(scope(filter));
    if (sort) query.sort(sort);
    if (select) query.select(select);
    if (session) query.session(session);
    return query.lean();
  };

  const findById = async (id, options) => {
    const objectId = toObjectId(id);
    if (!objectId) return null; // not a real ID: nothing to find, and nothing reaches the database
    return findOne({ _id: objectId }, options);
  };

  const count = async (filter = {}, { session } = {}) =>
    Model.countDocuments(scope(filter), session ? { session } : {});

  const exists = async (filter = {}, options) => (await count(filter, options)) > 0;

  const create = async (data, { session } = {}) => {
    assertPlainObject(data, 'data');
    assertSafe(data, 'data');
    const [doc] = await Model.create([{ ...data, restaurantId: tenantId }], session ? { session } : {});
    return toPlain(doc);
  };

  const updateOne = async (filter, update, { session } = {}) => {
    assertUpdate(update);
    const result = await Model.updateOne(scope(filter), update, {
      runValidators: true,
      strict: 'throw',
      upsert: false,
      ...(session ? { session } : {}),
    });
    return { matched: result.matchedCount, modified: result.modifiedCount };
  };

  const findOneAndUpdate = async (filter, update, { session } = {}) => {
    assertUpdate(update);
    return Model.findOneAndUpdate(scope(filter), update, {
      returnDocument: 'after', // return the record as it is AFTER the update (replaces Mongoose's deprecated 'new' option)
      runValidators: true,
      strict: 'throw',
      upsert: false,
      lean: true,
      ...(session ? { session } : {}),
    });
  };

  const aggregate = async (pipeline, { session } = {}) => {
    if (!Array.isArray(pipeline)) throw new TenantScopeError('pipeline must be an array of stages');
    for (const stage of pipeline) {
      assertPlainObject(stage, 'pipeline stage');
      if (Object.keys(stage).length !== 1) throw new TenantScopeError('each pipeline stage must have exactly one operator');
    }
    assertSafe(pipeline, 'pipeline');
    // The restaurant filter is ALWAYS the first stage, so every later stage only ever sees this restaurant's records.
    const aggregation = Model.aggregate([{ $match: { restaurantId: tenantId } }, ...pipeline]);
    if (session) aggregation.session(session);
    return aggregation;
  };

  return Object.freeze({
    tenantId,
    find,
    findOne,
    findById,
    count,
    exists,
    create,
    updateOne,
    findOneAndUpdate,
    aggregate,
  });
};
