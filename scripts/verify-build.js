import fs from 'fs';
import path from 'path';

const requiredFiles = [
  'server.js',
  'middleware/upload.js',
  'firebase-applet-config.json',
  'firestore.rules',
  'public/index.html',
  'public/products.html',
  'public/product-details.html',
  'public/categories.html',
  'public/cart.html',
  'public/wishlist.html',
  'public/login.html',
  'public/register.html',
  'public/forgot-password.html',
  'public/reset-password.html',
  'public/verify-email.html',
  'public/checkout.html',
  'public/payment-status.html',
  'public/order-confirmation.html',
  'public/my-orders.html',
  'public/order-details.html',
  'public/profile.html',
  'public/edit-profile.html',
  'public/about.html',
  'public/contact.html',
  'public/privacy.html',
  'public/terms.html',
  'public/404.html',
  'public/js/firebase-client.js',
  'public/js/catalog-seed.js',
  'public/js/store.js',
  'public/images/products/fallback-product.jpg',
  'public/admin/login.html',
  'public/admin/dashboard.html',
  'public/admin/products.html',
  'public/admin/add-product.html',
  'public/admin/edit-product.html',
  'public/admin/categories.html',
  'public/admin/orders.html',
  'public/admin/payments.html',
  'public/admin/customers.html',
  'public/admin/inventory.html',
  'public/admin/reports.html',
  'public/admin/profile.html',
];

const missing = requiredFiles.filter((f) => !fs.existsSync(path.resolve(process.cwd(), f)));
if (missing.length > 0) {
  console.error('Missing required files:', missing);
  process.exit(1);
}
console.log(`Verified ${requiredFiles.length} core Cartwell files.`);
