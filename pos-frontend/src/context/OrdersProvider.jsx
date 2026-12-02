import { useState } from 'react';
import { OrdersContext } from './OrdersContext';
import { loadOrders } from '../utilis/orderStorage';
import { placeOrderRecord, advanceOrderRecord } from '../utilis/orderService';

// Keeps the list of placed orders. The rules and the saving live in utilis/orderService.js.
const OrdersProvider = ({ children }) => {
  // The function form runs once, on first load, to read saved orders.
  const [orders, setOrders] = useState(loadOrders);

  // Returns the saved order, or null if it could not be saved (the caller keeps the cart).
  const placeOrder = (draft) => {
    const { order, orders: latest } = placeOrderRecord(draft, new Date());
    if (order) setOrders(latest);
    return order;
  };

  // Moves an order to its next status. Returns a word saying what happened:
  // 'ok' | 'changed' | 'failed' | 'not-found' | 'finished'
  const advanceOrderStatus = (orderId, expectedStatus) => {
    const { result, orders: latest } = advanceOrderRecord(orderId, expectedStatus, new Date());
    if (latest) setOrders(latest);
    return result;
  };

  return (
    <OrdersContext.Provider value={{ orders, placeOrder, advanceOrderStatus }}>
      {children}
    </OrdersContext.Provider>
  );
};

export default OrdersProvider;
