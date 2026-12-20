# Cartwell — Full Stack E-Commerce Web Application

Cartwell is a production-style, full stack e-commerce web application built strictly with **HTML5, CSS3, Vanilla JavaScript, Node.js, Express.js, and SQLite (`better-sqlite3`)**. It provides a complete customer storefront and a protected administrative management console backed by relational SQLite persistence, server-side sessions, CSRF protection, and role-based access control.

---

## Features

### Customer Storefront
- **Homepage**: Hero showcase, dynamic category browsing across 7 departments, curated collection tabs (Featured, Trending, Best Sellers, New Arrivals, Special Offers), customer benefits, and newsletter signup.
- **Product Catalog & Search**: Live search by product name or brand, category filtering, min/max price filtering, availability/discount filters, sorting (newest, price low-to-high, high-to-low, rating, best sellers), and pagination.
- **Product Details**: Image gallery switcher, pricing & discount percentage, live stock availability, stock-capped quantity selector, specifications table, wishlist toggle, and related products.
- **Shopping Cart & Wishlist**: Guest cart synchronization on sign-in, SQLite-backed persistent cart and wishlist for logged-in customers, stock checks, automatic subtotal/discount/shipping calculations, and one-click move-to-cart.
- **Checkout & Orders**: Saved address quick-fill, Amazon/Flipkart-style payment method selection (**Online Payments** via official Razorpay Checkout supporting UPI [Google Pay, PhonePe, Paytm, Other UPI], Debit Card, Credit Card, Net Banking, Digital Wallets; **Offline Payments** supporting Cash on Delivery and Pay on Delivery), server-computed order totals, HMAC-SHA256 signature + raw-body webhook verification, payment retry on failed/cancelled orders without duplicate orders, atomic SQLite transaction stock deduction, order confirmation receipt, order progress tracker, dedicated Payment Status view, and eligible order cancellation.
- **User Account & Info Pages**: Registration, sign-in with Remember Me, password reset flow, profile editing, password change, delivery address book, Contact Us inquiry persistence, About Us, Privacy Policy, Terms & Conditions, and 404 page, plus a persistent Light/Dark theme toggle.

### Admin Panel
- **Protected Admin Console**: Server-side role authorization (`requireAdmin`), secure one-time initial admin setup when environment admin credentials are not configured, and separate admin login.
- **Dashboard & Analytics**: Total revenue, total orders, pending orders, online collected total, pending COD collection, refunded total, customers, active products, low-stock alerts, 7-day sales bar chart, recent orders, popular products, and recent customers.
- **Product & Category Management**: Full CRUD for products and categories, `multer` product image uploads to `/public/uploads/`, specifications editor, and safe archival for products referenced by existing orders.
- **Order, Payment, Customer, Inventory & Reports**: Filterable order list with modal inspection and status transitions, dedicated **Payment Management** console to search transactions by reference/ID, filter by method/status, mark COD/Pay on Delivery collected, and issue secure Razorpay refunds, plus customer management, inventory management, and sales reports.

---

## Technology Stack
- **Frontend**: HTML5, CSS3 (custom properties, Light/Dark themes, responsive mobile-first layouts), Vanilla JavaScript (ES modules)
- **Backend**: Node.js, Express.js
- **Database**: SQLite via `better-sqlite3` (foreign keys & WAL mode enabled)
- **Security, Payments & Validation**: `razorpay` official Node SDK + Checkout, `bcryptjs`, `express-session`, `connect-sqlite3`, `express-validator`, `multer`, `helmet`, timing-safe CSRF & HMAC-SHA256 signature verification, and sliding-window authentication rate limiting.

---

## Project Folder Structure

```text
Cartwell/
├── config/
│   └── constants.js
├── database/
│   ├── db.js
│   ├── init.js
│   └── schema.sql
├── middleware/
│   ├── admin.js
│   ├── auth.js
│   ├── csrf.js
│   ├── rateLimit.js
│   ├── upload.js
│   └── validation.js
├── public/
│   ├── admin/
│   │   ├── add-product.html
│   │   ├── categories.html
│   │   ├── customers.html
│   │   ├── dashboard.html
│   │   ├── edit-product.html
│   │   ├── inventory.html
│   │   ├── login.html
│   │   ├── orders.html
│   │   ├── products.html
│   │   ├── profile.html
│   │   └── reports.html
│   ├── css/
│   │   ├── admin.css
│   │   └── styles.css
│   ├── images/
│   ├── js/
│   ├── uploads/
│   ├── 404.html
│   ├── about.html
│   ├── cart.html
│   ├── categories.html
│   ├── checkout.html
│   ├── contact.html
│   ├── edit-profile.html
│   ├── forgot-password.html
│   ├── index.html
│   ├── login.html
│   ├── my-orders.html
│   ├── order-confirmation.html
│   ├── order-details.html
│   ├── privacy.html
│   ├── product-details.html
│   ├── products.html
│   ├── profile.html
│   ├── register.html
│   ├── reset-password.html
│   ├── terms.html
│   └── wishlist.html
├── routes/
│   ├── admin.js
│   ├── auth.js
│   ├── cart.js
│   ├── orders.js
│   ├── products.js
│   ├── profile.js
│   └── wishlist.js
├── scripts/
│   ├── generate-svg-assets.js
│   ├── lint-js.js
│   └── verify-build.js
├── .env.example
├── .gitignore
├── package.json
├── README.md
└── server.js
```

---

## Installation & Execution

### Prerequisites
- Node.js v20 or newer (tested on Node v22.x)
- npm

### Setup Steps
1. **Install dependencies**:
   ```bash
   npm install
   ```
2. **Configure environment variables**:
   ```bash
   cp .env.example .env
   ```
   Edit `.env` to set:
   - `SESSION_SECRET`: Strong random string in production
   - `ADMIN_EMAIL` / `ADMIN_PASSWORD`: Optional initial admin account (otherwise use `/admin/login.html` one-time setup)
   - `RAZORPAY_KEY_ID`: Your Razorpay Test Mode (`rzp_test_...`) or Live Mode key ID
   - `RAZORPAY_KEY_SECRET`: Your Razorpay key secret (kept strictly server-side)
   - `RAZORPAY_WEBHOOK_SECRET`: Secret configured in your Razorpay Dashboard Webhook settings (pointing to `/api/payments/webhook` for `payment.captured`, `payment.authorized`, `payment.failed`, `order.paid`, and `refund.processed`)
3. **Database initialization**:
   The SQLite database (`database/shopease.db`) including `payments` and `payment_webhook_events` tables plus seed categories/products is initialized automatically on first server start without duplicating records on subsequent restarts.
4. **Run the application**:
   ```bash
   npm start
   ```
   Visit `http://localhost:3000` for the storefront. Note: Online Razorpay checkout requires valid `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` values in `.env`; without them, Cash on Delivery and Pay on Delivery remain active.

### Accessing the Admin Panel
- Navigate to `http://localhost:3000/admin/login.html`.
- If `ADMIN_EMAIL` and `ADMIN_PASSWORD` are configured in `.env`, sign in directly.
- If no administrator exists yet and environment admin credentials are not set, `/admin/login.html` presents a secure one-time **Initial Admin Setup** form that creates the first admin account and locks itself permanently once claimed.

---

## API Documentation

### Authentication
- `POST /api/auth/register` — Register customer account
- `POST /api/auth/login` — Sign in customer
- `POST /api/auth/logout` — Destroy session
- `GET /api/auth/me` — Fetch current signed-in user and CSRF token
- `POST /api/auth/forgot-password` — Issue password reset token
- `POST /api/auth/reset-password` — Reset password using token

### Catalog & Public
- `GET /api/products` — List/filter/sort/paginate products
- `GET /api/products/search?q=...` — Quick search products
- `GET /api/products/:id` — Product details and related items
- `GET /api/categories` — List categories with active product counts
- `POST /api/newsletter` — Subscribe email to newsletter
- `POST /api/contact` — Submit contact message

### Cart, Wishlist, Orders, Payments & Profile (Authenticated)
- `GET /api/cart`, `POST /api/cart`, `POST /api/cart/sync`, `PUT /api/cart/:id`, `DELETE /api/cart/:id`
- `GET /api/wishlist`, `POST /api/wishlist`, `DELETE /api/wishlist/:id`, `DELETE /api/wishlist/product/:productId`
- `POST /api/orders` (COD / Pay on Delivery), `GET /api/orders`, `GET /api/orders/:id`, `PATCH /api/orders/:id/cancel`
- `GET /api/payments/config` — Public Razorpay key ID & supported methods
- `POST /api/payments/create-order` — Create or retry Razorpay order with server-computed totals
- `POST /api/payments/verify` — Verify Razorpay checkout signature + server-to-server payment fetch
- `POST /api/payments/failed`, `POST /api/payments/cancel` — Record failed or dismissed checkout attempts
- `GET /api/payments/status/:orderId` — Fetch & sync payment status
- `POST /api/payments/webhook` — Raw-body HMAC-SHA256 verified Razorpay webhook endpoint
- `GET /api/profile`, `PUT /api/profile`, `PUT /api/profile/password`
- `GET /api/profile/addresses`, `POST /api/profile/addresses`, `PUT /api/profile/addresses/:id`, `DELETE /api/profile/addresses/:id`

### Admin (Protected by `requireAdmin`)
- `GET /api/admin/setup-status`, `POST /api/admin/setup`, `POST /api/admin/login`
- `GET /api/admin/dashboard`
- `GET /api/admin/products`, `GET /api/admin/products/:id`, `POST /api/admin/products`, `PUT /api/admin/products/:id`, `DELETE /api/admin/products/:id`
- `GET /api/admin/categories`, `POST /api/admin/categories`, `PUT /api/admin/categories/:id`, `DELETE /api/admin/categories/:id`
- `GET /api/admin/orders`, `GET /api/admin/orders/:id`, `PUT /api/admin/orders/:id/status`
- `GET /api/admin/payments`, `POST /api/admin/payments/:id/collect-cod`, `POST /api/admin/payments/:id/refund`
- `GET /api/admin/customers`, `GET /api/admin/customers/:id`, `PATCH /api/admin/customers/:id/status`
- `GET /api/admin/inventory`, `PATCH /api/admin/inventory/:id`
- `GET /api/admin/reports`
- `GET /api/admin/profile`, `PUT /api/admin/profile`, `PUT /api/admin/profile/password`

---

## Testing Checklist
Run syntax, build, and payment verification checks:
```bash
npm run lint
npm run build
node scripts/e2e-payment-test.js
```
Automated test suites verify customer & admin workflows, Razorpay Test Mode order creation/signature verification, invalid signature & amount mismatch rejection, failed/cancelled/pending payments, payment retry without duplicate orders, raw-body webhook idempotency, COD & Pay on Delivery confirmation + admin collection, Razorpay refunds with inventory restoration, and database persistence across restarts.
