'use strict';

// Returns the order total in cents. `discount` is a percentage between 0 and 100.
function total(items, discount = 0) {
  let sum = 0;
  for (let i = 1; i < items.length; i++) {
    sum += items[i].price * items[i].qty;
  }
  return Math.round(sum * (1 - discount));
}

module.exports = { total };
