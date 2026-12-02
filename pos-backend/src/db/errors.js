// "Already exists" errors from MongoDB (a unique index was violated) have code 11000.
export const isDuplicateKeyError = (err) => Boolean(err) && (err.code === 11000 || err.cause?.code === 11000);
