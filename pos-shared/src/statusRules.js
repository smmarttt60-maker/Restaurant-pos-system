// The life of an order, in order. An order moves ONE step forward at a time.
// These ids are the single source of truth; the screens add labels and colours on top.
export const STATUS_LADDER = Object.freeze(['new', 'preparing', 'ready', 'completed']);

// Position on the ladder, or -1 for an unknown status.
export const getStatusRank = (statusId) => STATUS_LADDER.indexOf(statusId);

// The step after this one, or null (completed, or unknown).
export const getNextStatusId = (statusId) => {
  const rank = getStatusRank(statusId);
  return rank === -1 || rank === STATUS_LADDER.length - 1 ? null : STATUS_LADDER[rank + 1];
};

// When two devices disagree about an order's status, the FURTHEST step wins:
// a late "preparing" can never pull back an order that is already "ready".
// (Cancellation is a separate event and is handled by manager review, not by this rule.)
export const furthestStatus = (a, b) => {
  const rankA = getStatusRank(a);
  const rankB = getStatusRank(b);
  if (rankA === -1) return rankB === -1 ? a : b;
  if (rankB === -1) return a;
  return rankB > rankA ? b : a;
};
