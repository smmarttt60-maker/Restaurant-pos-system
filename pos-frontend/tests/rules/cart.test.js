import { describe, it, expect } from 'vitest';
import { addItem, increaseItem, decreaseItem, removeItem, getTotalItems, getSubtotal } from '../../src/utilis/cartLogic.js';

const biryani = { id: 1, name: 'Chicken Biryani', priceMinor: 45000 };
const naan = { id: 12, name: 'Plain Naan', priceMinor: 5000 };

describe('cartLogic (same behaviour as before, now in paisa)', () => {
  it('adds a new dish with quantity 1', () => {
    expect(addItem([], biryani)).toEqual([{ id: 1, name: 'Chicken Biryani', unitPriceMinor: 45000, quantity: 1 }]);
  });
  it('adding the same dish again raises its quantity instead of a second line', () => {
    const cart = addItem(addItem([], biryani), biryani);
    expect(cart).toHaveLength(1);
    expect(cart[0].quantity).toBe(2);
  });
  it('increase and decrease change one line only', () => {
    let cart = addItem(addItem([], biryani), naan);
    cart = increaseItem(cart, 12);
    expect(cart.find((i) => i.id === 12).quantity).toBe(2);
    expect(cart.find((i) => i.id === 1).quantity).toBe(1);
  });
  it('a dish that reaches 0 is removed', () => {
    const cart = decreaseItem(addItem([], biryani), 1);
    expect(cart).toEqual([]);
  });
  it('removeItem removes the whole line', () => {
    const cart = removeItem(increaseItem(addItem([], biryani), 1), 1);
    expect(cart).toEqual([]);
  });
  it('totals come from the cart', () => {
    const cart = increaseItem(addItem(addItem([], biryani), naan), 12); // 450 + 2 x 50
    expect(getTotalItems(cart)).toBe(3);
    expect(getSubtotal(cart)).toBe(55000);
    expect(getSubtotal([])).toBe(0);
  });
  it('never changes the cart it was given', () => {
    const cart = Object.freeze([Object.freeze({ id: 1, name: 'x', unitPriceMinor: 1000, quantity: 1 })]);
    expect(() => increaseItem(cart, 1)).not.toThrow();
    expect(() => decreaseItem(cart, 1)).not.toThrow();
    expect(() => addItem(cart, biryani)).not.toThrow();
  });
});
