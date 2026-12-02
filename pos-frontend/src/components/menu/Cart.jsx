import { useState } from 'react';
import { FaArrowLeft } from 'react-icons/fa';
import { useCart } from '../../context/CartContext';
import { validateOrder } from '../../utilis/orderLogic';
import { formatPrice } from '../../utilis/formatPrice';
import CartItem from './CartItem';
import OrderTypeSelector from './OrderTypeSelector';
import OrderDetails from './OrderDetails';
import DiscountInput from './DiscountInput';
import OrderSummary from './OrderSummary';

// isOpen / onClose only matter on phones, where the cart is a full-screen panel.
// From tablet size up (md) the cart is always shown beside the menu, as before.
const Cart = ({ isOpen = false, onClose = () => {} }) => {
  const {
    cartItems,
    totalItems,
    subtotalMinor,
    discountAmountMinor,
    totalMinor,
    orderType,
    details,
    discountType,
    discountValue,
    clearCart,
  } = useCart();

  // Errors only appear after the cashier presses "Review Order" once,
  // so the form is not red before they have done anything.
  const [attempted, setAttempted] = useState(false);
  const [showSummary, setShowSummary] = useState(false);

  // Worked out from the current values on every render (never stored),
  // so an error disappears the moment the cashier fixes it.
  const errors = validateOrder({
    items: cartItems,
    orderType,
    details,
    subtotalMinor,
    discountType,
    discountValue,
  });
  const visibleErrors = attempted ? errors : {};

  const handleReview = () => {
    setAttempted(true);
    if (Object.keys(errors).length === 0) setShowSummary(true);
  };

  const handleClear = () => {
    clearCart();
    setAttempted(false);
  };

  return (
    <>
    {/* Phone: full-screen panel, shown only when opened. md and up: the side panel, as before.
        (md:pb-16 keeps the bottom part clear of the fixed bottom navigation bar) */}
    <aside
      className={`${isOpen ? 'flex' : 'hidden'} md:flex flex-col fixed inset-0 z-40 md:static md:z-auto md:flex-1 md:min-w-[320px] md:max-w-[400px] bg-[#1a1a1a] md:pb-16`}
    >
      <div className="flex justify-between items-center px-5 py-4">
        <div className="flex items-center gap-3">
          <button
            onClick={onClose}
            aria-label="Back to menu"
            className="md:hidden text-[#f5f5f5] p-[15px] -m-[15px]"
          >
            <FaArrowLeft />
          </button>
          <h2 className="text-[#f5f5f5] text-lg font-semibold tracking-wide">Current Order</h2>
        </div>
        {cartItems.length > 0 && (
          <button
            onClick={handleClear}
            className="text-[#ababab] text-sm hover:text-red-400 p-[15px] -m-[15px] md:p-0 md:m-0"
          >
            Clear
          </button>
        )}
      </div>

      {/* Middle part scrolls if there is a lot in it */}
      <div className="flex-1 overflow-y-auto overscroll-contain scrollbar-hide px-5">
        <OrderTypeSelector />
        <OrderDetails errors={visibleErrors} />

        {cartItems.length === 0 ? (
          <p className="text-[#ababab] text-center mt-6">
            No items yet. Tap Add on a dish to start an order.
          </p>
        ) : (
          cartItems.map((item) => <CartItem key={item.id} item={item} />)
        )}
      </div>

      {/* Bottom part is always visible */}
      <div className="px-5 py-4 border-t border-[#343434]">
        <DiscountInput error={visibleErrors.discount} />

        <div className="flex justify-between text-[#ababab] text-sm">
          <span>Items</span>
          <span>{totalItems}</span>
        </div>
        <div className="flex justify-between text-[#ababab] text-sm mt-1">
          <span>Subtotal</span>
          <span>{formatPrice(subtotalMinor)}</span>
        </div>
        {discountAmountMinor > 0 && (
          <div className="flex justify-between text-[#ababab] text-sm mt-1">
            <span>Discount</span>
            <span>- {formatPrice(discountAmountMinor)}</span>
          </div>
        )}
        <div className="flex justify-between text-[#f5f5f5] font-bold text-lg mt-2">
          <span>Total</span>
          <span>{formatPrice(totalMinor)}</span>
        </div>

        <button
          onClick={handleReview}
          disabled={cartItems.length === 0}
          className="mt-3 w-full bg-[#f6b100] text-[#1a1a1a] font-semibold rounded-lg py-3 md:py-2 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          Review Order
        </button>
      </div>
    </aside>

    {/* Outside the panel on purpose: on a phone the panel hides itself as soon as an order is
        placed, and this pop-up (the "Order placed" confirmation) must stay on screen. */}
    {showSummary && (
      <OrderSummary
        onClose={() => {
          setShowSummary(false);
          setAttempted(false);
        }}
      />
    )}
    </>
  );
};

export default Cart;
