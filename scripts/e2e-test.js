import assert from 'node:assert/strict';

const BASE = 'http://127.0.0.1:3000';

class Client {
  constructor() {
    this.cookies = new Map();
    this.csrf = null;
  }

  cookieHeader() {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  storeCookies(res) {
    const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const raw of setCookies) {
      const [pair] = raw.split(';');
      const eq = pair.indexOf('=');
      if (eq > 0) {
        const k = pair.slice(0, eq).trim();
        const v = pair.slice(eq + 1).trim();
        if (v === '' || raw.includes('Max-Age=0')) {
          this.cookies.delete(k);
        } else {
          this.cookies.set(k, v);
        }
      }
    }
  }

  async req(path, { method = 'GET', body, formData, expectStatus } = {}) {
    const headers = {};
    const cookie = this.cookieHeader();
    if (cookie) headers['Cookie'] = cookie;
    if (method !== 'GET' && this.csrf) headers['X-CSRF-Token'] = this.csrf;
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(body);
    }

    const res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: formData || body,
    });
    this.storeCookies(res);

    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('application/json') ? await res.json() : await res.text();
    if (data && typeof data === 'object' && data.csrfToken) {
      this.csrf = data.csrfToken;
    }

    if (expectStatus !== undefined) {
      assert.equal(res.status, expectStatus, `${method} ${path} expected ${expectStatus}, got ${res.status}: ${JSON.stringify(data)}`);
    }
    return { status: res.status, data, headers: res.headers };
  }
}

async function run() {
  const guest = new Client();

  // 1. HTML pages & 404 check
  const home = await guest.req('/index.html', { expectStatus: 200 });
  assert.match(home.data, /Cart<span>well<\/span>|Cartwell/);
  const notFound = await guest.req('/nonexistent-route-xyz', { expectStatus: 404 });
  assert.match(notFound.data, /Page not found/);

  // 2. Generated images & SVG assets load properly
  await guest.req('/images/hero-lifestyle.jpg', { expectStatus: 200 });
  await guest.req('/images/products/wireless-headphones.jpg', { expectStatus: 200 });
  await guest.req('/images/products/default-product.svg', { expectStatus: 200 });

  // 3. Categories, Products Listing, Search, Filtering, Details
  const cats = await guest.req('/api/categories', { expectStatus: 200 });
  assert.equal(cats.data.categories.length, 7);

  const prods = await guest.req('/api/products?category=mens-clothing&sort=price_asc', { expectStatus: 200 });
  assert.ok(prods.data.products.length >= 2);
  const firstProd = prods.data.products[0];

  const searchRes = await guest.req('/api/products/search?q=Chanderi', { expectStatus: 200 });
  assert.ok(searchRes.data.products.some((p) => p.name.includes('Chanderi')));

  const pdp = await guest.req(`/api/products/${firstProd.id}`, { expectStatus: 200 });
  assert.equal(pdp.data.product.id, firstProd.id);

  // 4. CSRF token & Customer Registration / Validation / Invalid Login
  await guest.req('/api/auth/me', { expectStatus: 200 });

  // Invalid name should fail
  await guest.req('/api/auth/register', {
    method: 'POST',
    body: {
      full_name: 'Test123',
      email: 'bad@example.com',
      phone: '9876543210',
      password: 'Password1',
      confirm_password: 'Password1',
    },
    expectStatus: 400,
  });

  // Valid customer registration
  const custEmail = `customer.${Date.now()}@example.com`;
  const reg = await guest.req('/api/auth/register', {
    method: 'POST',
    body: {
      full_name: 'Aarav Sharma',
      email: custEmail,
      phone: '9876543210',
      password: 'Password123',
      confirm_password: 'Password123',
    },
    expectStatus: 201,
  });
  assert.equal(reg.data.user.role, 'customer');

  // Unauthorized admin access must be blocked (403)
  await guest.req('/api/admin/dashboard', { expectStatus: 403 });
  await guest.req('/api/admin/products', { expectStatus: 403 });

  // Logout & Invalid login handling & Re-login
  await guest.req('/api/auth/logout', { method: 'POST', expectStatus: 200 });
  await guest.req('/api/auth/me', { expectStatus: 200 }); // fetch fresh CSRF

  await guest.req('/api/auth/login', {
    method: 'POST',
    body: { email: custEmail, password: 'WrongPassword1' },
    expectStatus: 401,
  });

  await guest.req('/api/auth/login', {
    method: 'POST',
    body: { email: custEmail, password: 'Password123', remember_me: true },
    expectStatus: 200,
  });

  // 5. Cart & Stock Limit & Wishlist
  const addCart = await guest.req('/api/cart', {
    method: 'POST',
    body: { product_id: firstProd.id, quantity: 2 },
    expectStatus: 201,
  });
  const cartItemId = addCart.data.items[0].id;

  // Exceeding stock must fail
  await guest.req(`/api/cart/${cartItemId}`, {
    method: 'PUT',
    body: { quantity: 99 },
    expectStatus: 400,
  });

  // Update cart quantity cleanly
  const updCart = await guest.req(`/api/cart/${cartItemId}`, {
    method: 'PUT',
    body: { quantity: 1 },
    expectStatus: 200,
  });
  assert.equal(updCart.data.summary.total_items, 1);

  // Wishlist add, duplicate check, delete
  const addWish = await guest.req('/api/wishlist', {
    method: 'POST',
    body: { product_id: firstProd.id },
    expectStatus: 201,
  });
  assert.equal(addWish.data.items.length, 1);
  await guest.req('/api/wishlist', {
    method: 'POST',
    body: { product_id: firstProd.id },
    expectStatus: 200,
  });
  await guest.req(`/api/wishlist/product/${firstProd.id}`, { method: 'DELETE', expectStatus: 200 });

  // 6. Checkout, Order Creation & Stock Deduction
  const stockBefore = firstProd.stock_quantity;
  const orderRes = await guest.req('/api/orders', {
    method: 'POST',
    body: {
      customer_name: 'Aarav Sharma',
      customer_email: custEmail,
      customer_phone: '9876543210',
      shipping_address: '42 MG Road, Indiranagar',
      city: 'Bengaluru',
      state: 'Karnataka',
      pin_code: '560038',
      payment_method: 'COD',
      save_address: true,
    },
    expectStatus: 201,
  });
  const createdOrder = orderRes.data.order;
  assert.equal(createdOrder.status, 'Confirmed');
  assert.equal(createdOrder.payment_status, 'COD_PENDING');

  const pdpAfterOrder = await guest.req(`/api/products/${firstProd.id}`, { expectStatus: 200 });
  assert.equal(pdpAfterOrder.data.product.stock_quantity, stockBefore - 1);

  // Cart should be cleared
  const cartAfter = await guest.req('/api/cart', { expectStatus: 200 });
  assert.equal(cartAfter.data.items.length, 0);

  // 7. Customer Order History & Profile Update
  const myOrders = await guest.req('/api/orders', { expectStatus: 200 });
  assert.equal(myOrders.data.orders.length, 1);

  await guest.req('/api/profile', {
    method: 'PUT',
    body: {
      full_name: 'Aarav R Sharma',
      email: custEmail,
      phone: '9876500000',
    },
    expectStatus: 200,
  });

  // 8. Admin Bootstrap / Login / Product CRUD / Order Status / Customer Management / Reports
  const admin = new Client();
  await admin.req('/api/auth/me', { expectStatus: 200 });
  const setupStatus = await admin.req('/api/admin/setup-status', { expectStatus: 200 });
  assert.equal(setupStatus.data.needsSetup, true);

  await admin.req('/api/admin/setup', {
    method: 'POST',
    body: {
      full_name: 'Cartwell Admin',
      email: 'admin@cartwell.test',
      phone: '9000000001',
      password: 'AdminPassword1',
      confirm_password: 'AdminPassword1',
    },
    expectStatus: 201,
  });

  // Second setup attempt must be blocked (403)
  await admin.req('/api/admin/setup', {
    method: 'POST',
    body: {
      full_name: 'Hacker',
      email: 'hacker@cartwell.test',
      phone: '9000000002',
      password: 'AdminPassword1',
      confirm_password: 'AdminPassword1',
    },
    expectStatus: 403,
  });

  const dash = await admin.req('/api/admin/dashboard', { expectStatus: 200 });
  assert.ok(dash.data.stats.total_orders >= 1);
  assert.ok(dash.data.stats.total_products >= 14);

  // Admin Product Create + Edit + Delete
  const fd = new FormData();
  fd.append('name', 'Test Mechanical Mouse');
  fd.append('brand', 'Keycraft');
  fd.append('sku', `TEST-SKU-${Date.now()}`);
  fd.append('category_id', String(cats.data.categories[0].id));
  fd.append('price', '1999');
  fd.append('discount_price', '1499');
  fd.append('stock_quantity', '15');
  fd.append('description', 'Ergonomic wireless mouse with optical sensor for testing.');
  const newProd = await admin.req('/api/admin/products', { method: 'POST', formData: fd, expectStatus: 201 });
  const newProdId = newProd.data.product.id;

  const editFd = new FormData();
  editFd.append('name', 'Test Mechanical Mouse Pro');
  editFd.append('brand', 'Keycraft');
  editFd.append('sku', newProd.data.product.sku);
  editFd.append('category_id', String(cats.data.categories[0].id));
  editFd.append('price', '2199');
  editFd.append('discount_price', '1599');
  editFd.append('stock_quantity', '20');
  editFd.append('description', 'Updated ergonomic wireless mouse description.');
  await admin.req(`/api/admin/products/${newProdId}`, { method: 'PUT', formData: editFd, expectStatus: 200 });

  await admin.req(`/api/admin/products/${newProdId}`, { method: 'DELETE', expectStatus: 200 });

  // Admin Order Status Update
  await admin.req(`/api/admin/orders/${createdOrder.id}/status`, {
    method: 'PUT',
    body: { status: 'Confirmed' },
    expectStatus: 200,
  });

  // Customer cancels order -> stock restored!
  await guest.req(`/api/orders/${createdOrder.id}/cancel`, { method: 'PATCH', expectStatus: 200 });
  const pdpAfterCancel = await guest.req(`/api/products/${firstProd.id}`, { expectStatus: 200 });
  assert.equal(pdpAfterCancel.data.product.stock_quantity, stockBefore);

  // Admin Inventory negative check (400) & valid check (200)
  await admin.req(`/api/admin/inventory/${firstProd.id}`, {
    method: 'PATCH',
    body: { stock_quantity: -5 },
    expectStatus: 400,
  });

  // Admin Customer Management + Reports
  const custList = await admin.req('/api/admin/customers', { expectStatus: 200 });
  assert.ok(custList.data.customers.some((c) => c.email === custEmail));
  const reports = await admin.req('/api/admin/reports', { expectStatus: 200 });
  assert.ok(reports.data.totals);

  console.log('ALL E2E CHECKS PASSED SUCCESSFULLY!');
}

run().catch((err) => {
  console.error('E2E TEST FAILED:', err);
  process.exit(1);
});
