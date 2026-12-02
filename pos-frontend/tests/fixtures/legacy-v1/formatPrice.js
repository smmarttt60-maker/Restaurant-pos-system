// FROZEN COPY of the code as it was BEFORE the switch to paisa (Phase 1). Used only by
// tests/migration.crossversion.test.js to prove old data still works. Do not edit it and do not import it from src.
// 1600 -> "Rs 1,600"
export const formatPrice = (amount) => `Rs ${amount.toLocaleString('en-PK')}`;
