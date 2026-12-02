// All menu data lives here. Prices are in PAISA (100 paisa = Rs 1), as whole numbers:
// priceMinor 45000 means Rs 450. Screens turn it back into rupees when showing it.
// "photo" is the file name (without extension) of a picture inside
// src/assets/images/menu/. If no picture exists yet, a placeholder is shown.

export const menuItems = [
  // Biryani & Rice
  { id: 1, name: 'Chicken Biryani', category: 'Biryani & Rice', priceMinor: 45000, photo: 'chicken-biryani' },
  { id: 2, name: 'Beef Pulao', category: 'Biryani & Rice', priceMinor: 42000, photo: 'beef-pulao' },

  // BBQ & Tikka
  { id: 3, name: 'Chicken Tikka (leg)', category: 'BBQ & Tikka', priceMinor: 38000, photo: 'chicken-tikka' },
  { id: 4, name: 'Seekh Kabab (4 pcs)', category: 'BBQ & Tikka', priceMinor: 55000, photo: 'seekh-kabab' },
  { id: 5, name: 'Malai Boti', category: 'BBQ & Tikka', priceMinor: 65000, photo: 'malai-boti' },

  // Karahi & Curries
  { id: 6, name: 'Chicken Karahi (half)', category: 'Karahi & Curries', priceMinor: 160000, photo: 'chicken-karahi' },
  { id: 7, name: 'Butter Chicken', category: 'Karahi & Curries', priceMinor: 110000, photo: 'butter-chicken' },
  { id: 8, name: 'Rogan Josh', category: 'Karahi & Curries', priceMinor: 180000, photo: 'rogan-josh' },
  { id: 9, name: 'Daal Mash', category: 'Karahi & Curries', priceMinor: 45000, photo: 'daal-mash' },

  // Fast Food
  { id: 10, name: 'Zinger Burger', category: 'Fast Food', priceMinor: 55000, photo: 'zinger-burger' },
  { id: 11, name: 'Chicken Shawarma', category: 'Fast Food', priceMinor: 35000, photo: 'chicken-shawarma' },

  // Breads
  { id: 12, name: 'Plain Naan', category: 'Breads', priceMinor: 5000, photo: 'plain-naan' },
  { id: 13, name: 'Garlic Naan', category: 'Breads', priceMinor: 12000, photo: 'garlic-naan' },

  // Breakfast
  { id: 14, name: 'Chole Bhature', category: 'Breakfast', priceMinor: 35000, photo: 'chole-bhature' },
  { id: 15, name: 'Aloo Puri', category: 'Breakfast', priceMinor: 40000, photo: 'aloo-puri' },

  // Desserts
  { id: 16, name: 'Gulab Jamun (2 pcs)', category: 'Desserts', priceMinor: 20000, photo: 'gulab-jamun' },
  { id: 17, name: 'Kheer', category: 'Desserts', priceMinor: 25000, photo: 'kheer' },

  // Drinks
  { id: 18, name: 'Sweet Lassi', category: 'Drinks', priceMinor: 28000, photo: 'sweet-lassi' },
  { id: 19, name: 'Doodh Patti Chai', category: 'Drinks', priceMinor: 12000, photo: 'doodh-patti-chai' },
  { id: 20, name: 'Mint Margarita', category: 'Drinks', priceMinor: 25000, photo: 'mint-margarita' },
];

// The tab list is built from the items, so a category name is typed only once
// (no risk of a tab and an item disagreeing because of a typo).
export const menuCategories = ['All', ...new Set(menuItems.map((item) => item.category))];
