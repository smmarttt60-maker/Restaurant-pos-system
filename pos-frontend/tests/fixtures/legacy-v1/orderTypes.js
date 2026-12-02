// FROZEN COPY of the code as it was BEFORE the switch to paisa (Phase 1). Used only by
// tests/migration.crossversion.test.js to prove old data still works. Do not edit it and do not import it from src.
// The three ways a customer can receive an order.
export const ORDER_TYPES = [
  { id: 'dine-in', label: 'Dine-in' },
  { id: 'takeaway', label: 'Takeaway' },
  { id: 'delivery', label: 'Delivery' },
];

export const getOrderTypeLabel = (id) =>
  ORDER_TYPES.find((type) => type.id === id)?.label ?? id;
