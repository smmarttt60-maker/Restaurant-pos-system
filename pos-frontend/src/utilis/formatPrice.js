import { formatMoney } from '@pos-shared/money.js';

// Amounts are stored in paisa. 160000 -> "Rs 1,600", 160050 -> "Rs 1,600.50".
export const formatPrice = (minor) => formatMoney(minor);
