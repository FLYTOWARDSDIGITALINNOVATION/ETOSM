import { HOME_SEO } from "./pages/home.js";
import { ABOUT_SEO } from "./pages/about.js";
import { CONTACT_SEO } from "./pages/contact.js";
import { ALL_PRODUCTS_SEO } from "./pages/allProducts.js";
import { BATTERY_PACKS_SEO } from "./categories/battery-packs.js";
import { LITHIUM_ION_BATTERY_SEO } from "./categories/lithium-ion-battery.js";
import { LIFEPO4_BATTERY_SEO } from "./categories/lifepo4-battery.js";
import { BATTERY_ACCESSORIES_SEO } from "./categories/battery-accessories.js";
import { PRODUCT_SEO_LIST } from "./products/index.js";

export { HOME_SEO, ABOUT_SEO, CONTACT_SEO, ALL_PRODUCTS_SEO };
export {
  BATTERY_PACKS_SEO,
  LITHIUM_ION_BATTERY_SEO,
  LIFEPO4_BATTERY_SEO,
  BATTERY_ACCESSORIES_SEO,
};
export { PRODUCT_SEO_LIST };
export { PRODUCT_SLUG_REWRITES } from "./products/slugRewrites.js";

export const PAGE_SEO_LIST = [HOME_SEO, ABOUT_SEO, CONTACT_SEO, ALL_PRODUCTS_SEO];

export const CATEGORY_SEO_LIST = [
  BATTERY_PACKS_SEO,
  LITHIUM_ION_BATTERY_SEO,
  LIFEPO4_BATTERY_SEO,
  BATTERY_ACCESSORIES_SEO,
];

export const ALL_ROUTE_SEO_LIST = [
  ...PAGE_SEO_LIST,
  ...CATEGORY_SEO_LIST,
  ...PRODUCT_SEO_LIST,
];
