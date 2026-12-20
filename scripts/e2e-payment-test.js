import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

class HttpClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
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

  async req(reqPath, { method = 'GET', body, rawBody, headers: extraHeaders = {}, expectStatus } = {}) {
    const headers = { ...extraHeaders };
    const cookie = this.cookieHeader();
    if (cookie) headers['Cookie'] = cookie;
    if (method !== 'GET' && this.csrf && !headers['X-Skip-Csrf']) {
      headers['X-CSRF-Token'] = this.csrf;
    }
    delete headers['X-Skip-Csrf'];

    let payload = rawBody;
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }

    const res = await fetch(`${this.baseUrl}${reqPath}`, {
      method,
      headers,
      body: payload,
    });
    this.storeCookies(res);

    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('application/json') ? await res.json() : await res.text();
    if (data && typeof data === 'object' && data.csrfToken) {
      this.csrf = data.csrfToken;
    }

    if (expectStatus !== undefined) {
      assert.equal(
        res.status,
        expectStatus,
        `${method} ${reqPath} expected ${expectStatus}, got ${res.status}: ${JSON.stringify(data)}`
      );
    }
    return { status: res.status, data, headers: res.headers };
  }
}

// Local mock Razorpay REST API server so the official Razorpay Node SDK runs full HTTP requests end-to-end
function startMockRazorpayServer() {
  const orders = new Map();
  const payments = new Map();
  let orderCounter = 1000;
  let payCounter = 2000;
  let refundCounter = 3000;

  const state = {
    nextPaymentMode: 'captured', // 'captured' | 'authorized' | 'tampered_amount' | 'failed'
  };

  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk.toString('utf8');
    });
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      const urlPath = req.url.split('?')[0];

      // Create Razorpay order: POST /v1/orders
      if (req.method === 'POST' && urlPath === '/v1/orders') {
        const body = JSON.parse(raw || '{}');
        const id = `order_test_${++orderCounter}`;
        const orderObj = {
          id,
          entity: 'order',
          amount: body.amount,
          amount_paid: 0,
          amount_due: body.amount,
          currency: body.currency || 'INR',
          receipt: body.receipt || `rcpt_${orderCounter}`,
          status: 'created',
          notes: body.notes || {},
        };
        orders.set(id, orderObj);
        res.statusCode = 200;
        res.end(JSON.stringify(orderObj));
        return;
      }

      // Fetch payments for an order: GET /v1/orders/:id/payments
      const orderPaymentsMatch = urlPath.match(/^\/v1\/orders\/([^/]+)\/payments$/);
      if (req.method === 'GET' && orderPaymentsMatch) {
        const rpOrderId = orderPaymentsMatch[1];
        const items = Array.from(payments.values()).filter((p) => p.order_id === rpOrderId);
        res.statusCode = 200;
        res.end(JSON.stringify({ entity: 'collection', count: items.length, items }));
        return;
      }

      // Refund payment: POST /v1/payments/:id/refund
      const refundMatch = urlPath.match(/^\/v1\/payments\/([^/]+)\/refund$/);
      if (req.method === 'POST' && refundMatch) {
        const rpPayId = refundMatch[1];
        const rpPay = payments.get(rpPayId);
        const body = JSON.parse(raw || '{}');
        if (!rpPay) {
          res.statusCode = 404;
          res.end(JSON.stringify({ error: { description: 'Payment not found' } }));
          return;
        }
        const refundId = `rfnd_test_${++refundCounter}`;
        const refundObj = {
          id: refundId,
          entity: 'refund',
          amount: body.amount || rpPay.amount,
          currency: rpPay.currency,
          payment_id: rpPayId,
          status: 'processed',
          notes: body.notes || {},
        };
        res.statusCode = 200;
        res.end(JSON.stringify(refundObj));
        return;
      }

      // Fetch payment: GET /v1/payments/:id
      const fetchPayMatch = urlPath.match(/^\/v1\/payments\/([^/]+)$/);
      if (req.method === 'GET' && fetchPayMatch) {
        const rpPayId = fetchPayMatch[1];
        const rpPay = payments.get(rpPayId);
        if (!rpPay) {
          res.statusCode = 404;
          res.end(JSON.stringify({ error: { description: 'Payment not found' } }));
          return;
        }
        res.statusCode = 200;
        res.end(JSON.stringify(rpPay));
        return;
      }

      res.statusCode = 404;
      res.end(JSON.stringify({ error: { description: `Unhandled mock path ${req.method} ${urlPath}` } }));
    });
  });

  function registerGatewayPayment(rpOrderId, mode = state.nextPaymentMode) {
    const ord = orders.get(rpOrderId);
    const id = `pay_test_${++payCounter}`;
    let amount = ord ? ord.amount : 10000;
    let status = 'captured';
    let errorDesc = null;

    if (mode === 'authorized') status = 'authorized';
    if (mode === 'tampered_amount') amount = amount - 100;
    if (mode === 'failed') {
      status = 'failed';
      errorDesc = 'Insufficient funds in test account';
    }

    const p = {
      id,
      entity: 'payment',
      amount,
      currency: 'INR',
      status,
      order_id: rpOrderId,
      method: 'upi',
      error_description: errorDesc,
    };
    payments.set(id, p);
    return p;
  }

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        registerGatewayPayment,
        setCaptured: (rpPayId) => {
          const p = payments.get(rpPayId);
          if (p) p.status = 'captured';
        },
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

async function waitForServer(url) {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`${url}/api/payments/config`);
      if (res.ok) return;
    } catch {
      // Wait for boot
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Test server failed to start in time');
}

function startShopEaseServer({ port, dbPath, sessionsPath, rpApiBase, keyId, keySecret, webhookSecret }) {
  const child = spawn('node', ['server.js'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PORT: String(port),
      DB_PATH: dbPath,
      SESSIONS_DB_PATH: sessionsPath,
      SESSION_SECRET: 'test-session-secret-only',
      RAZORPAY_KEY_ID: keyId,
      RAZORPAY_KEY_SECRET: keySecret,
      RAZORPAY_WEBHOOK_SECRET: webhookSecret,
      RAZORPAY_TEST_API_BASE: rpApiBase,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return child;
}

function signCheckout(rpOrderId, rpPaymentId, keySecret) {
  return crypto
    .createHmac('sha256', keySecret)
    .update(`${rpOrderId}|${rpPaymentId}`)
    .digest('hex');
}

function signWebhook(rawStr, webhookSecret) {
  return crypto
    .createHmac('sha256', webhookSecret)
    .update(rawStr)
    .digest('hex');
}

async function run() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shopease-pay-test-'));
  const dbPath = path.join(tmpDir, 'test.db');
  const sessionsPath = path.join(tmpDir, 'sessions.db');

  const keyId = 'rzp_test_ShopEaseKey01';
  const keySecret = 'test_secret_ShopEase01';
  const webhookSecret = 'test_webhook_ShopEase01';
  const testPort = 3491;
  const appBase = `http://127.0.0.1:${testPort}`;

  const mockRp = await startMockRazorpayServer();
  let serverProc = startShopEaseServer({
    port: testPort,
    dbPath,
    sessionsPath,
    rpApiBase: mockRp.baseUrl,
    keyId,
    keySecret,
    webhookSecret,
  });

  try {
    await waitForServer(appBase);

    const customer = new HttpClient(appBase);
    const admin = new HttpClient(appBase);

    // Register customer & bootstrap admin
    const custEmail = `paytest.${Date.now()}@example.com`;
    await customer.req('/api/auth/me', { expectStatus: 200 });
    await customer.req('/api/auth/register', {
      method: 'POST',
      body: {
        full_name: 'Neha Verma',
        email: custEmail,
        phone: '9876543211',
        password: 'Password123',
        confirm_password: 'Password123',
      },
      expectStatus: 201,
    });

    await admin.req('/api/auth/me', { expectStatus: 200 });
    await admin.req('/api/admin/setup', {
      method: 'POST',
      body: {
        full_name: 'Admin Tester',
        email: 'admin@paytest.local',
        phone: '9000000009',
        password: 'AdminPassword1',
        confirm_password: 'AdminPassword1',
      },
      expectStatus: 201,
    });

    const prodsRes = await customer.req('/api/products', { expectStatus: 200 });
    const prod = prodsRes.data.products[0];
    const initialStock = prod.stock_quantity;

    const shippingDetails = {
      customer_name: 'Neha Verma',
      customer_email: custEmail,
      customer_phone: '9876543211',
      shipping_address: '100 Residency Road',
      city: 'Bengaluru',
      state: 'Karnataka',
      pin_code: '560025',
      save_address: true,
    };

    // 1. Check /api/payments/config exposes keyId ONLY, never keySecret
    const cfg = await customer.req('/api/payments/config', { expectStatus: 200 });
    assert.equal(cfg.data.razorpayConfigured, true);
    assert.equal(cfg.data.keyId, keyId);
    assert.equal(JSON.stringify(cfg.data).includes(keySecret), false);

    // 2. Test Successful Online Payment (server amount calculation + signature + Razorpay fetch)
    await customer.req('/api/cart', {
      method: 'POST',
      body: { product_id: prod.id, quantity: 2 },
      expectStatus: 201,
    });

    const create1 = await customer.req('/api/payments/create-order', {
      method: 'POST',
      body: {
        ...shippingDetails,
        payment_method: 'UPI',
        payment_submethod: 'Google Pay',
        total_amount: 1, // tampered client amount MUST be ignored by server!
      },
      expectStatus: 201,
    });
    const order1 = create1.data.order;
    const rpOrder1 = create1.data.razorpay_order;
    const expectedTotal = Number(prod.discount_price ?? prod.price) * 2;
    assert.equal(rpOrder1.amount, Math.round(expectedTotal * 100));
    assert.equal(order1.payment_status, 'CREATED');

    // Before verification, stock should NOT be deducted yet
    const stockCheckBeforeVerify = await customer.req(`/api/products/${prod.id}`, { expectStatus: 200 });
    assert.equal(stockCheckBeforeVerify.data.product.stock_quantity, initialStock);

    // 3. Test Invalid Signature rejection (400)
    const rpPay1 = mockRp.registerGatewayPayment(rpOrder1.id, 'captured');
    await customer.req('/api/payments/verify', {
      method: 'POST',
      body: {
        order_id: order1.id,
        razorpay_order_id: rpOrder1.id,
        razorpay_payment_id: rpPay1.id,
        razorpay_signature: 'invalid_signature_tampered',
      },
      expectStatus: 400,
    });

    // Order must remain unpaid / failed and stock untouched
    const statusAfterBadSig = await customer.req(`/api/payments/status/${order1.id}`, { expectStatus: 200 });
    assert.equal(statusAfterBadSig.data.order.payment_status, 'FAILED');
    const stockAfterBadSig = await customer.req(`/api/products/${prod.id}`, { expectStatus: 200 });
    assert.equal(stockAfterBadSig.data.product.stock_quantity, initialStock);

    // 4. Test Payment Retry WITHOUT creating duplicate order + Valid Signature Verification
    const retryRes = await customer.req('/api/payments/create-order', {
      method: 'POST',
      body: {
        existing_order_id: order1.id,
        payment_method: 'CREDIT_CARD',
      },
      expectStatus: 201,
    });
    assert.equal(retryRes.data.order.id, order1.id);
    const rpOrderRetry = retryRes.data.razorpay_order;
    assert.notEqual(rpOrderRetry.id, rpOrder1.id);

    const rpPayRetry = mockRp.registerGatewayPayment(rpOrderRetry.id, 'captured');
    const validSig = signCheckout(rpOrderRetry.id, rpPayRetry.id, keySecret);
    const verifyRes = await customer.req('/api/payments/verify', {
      method: 'POST',
      body: {
        order_id: order1.id,
        razorpay_order_id: rpOrderRetry.id,
        razorpay_payment_id: rpPayRetry.id,
        razorpay_signature: validSig,
      },
      expectStatus: 200,
    });
    assert.equal(verifyRes.data.status, 'SUCCESS');
    assert.equal(verifyRes.data.order.payment_status, 'PAID');
    assert.equal(verifyRes.data.order.status, 'Confirmed');

    // Stock deducted once & cart cleared
    const stockAfterPaid = await customer.req(`/api/products/${prod.id}`, { expectStatus: 200 });
    assert.equal(stockAfterPaid.data.product.stock_quantity, initialStock - 2);
    const cartAfterPaid = await customer.req('/api/cart', { expectStatus: 200 });
    assert.equal(cartAfterPaid.data.items.length, 0);

    // 5. Test Incorrect Payment Amount returned by gateway (tampered_amount -> 400)
    await customer.req('/api/cart', {
      method: 'POST',
      body: { product_id: prod.id, quantity: 1 },
      expectStatus: 201,
    });
    const createTamper = await customer.req('/api/payments/create-order', {
      method: 'POST',
      body: { ...shippingDetails, payment_method: 'DEBIT_CARD' },
      expectStatus: 201,
    });
    const rpPayTamper = mockRp.registerGatewayPayment(createTamper.data.razorpay_order.id, 'tampered_amount');
    await customer.req('/api/payments/verify', {
      method: 'POST',
      body: {
        order_id: createTamper.data.order.id,
        razorpay_order_id: createTamper.data.razorpay_order.id,
        razorpay_payment_id: rpPayTamper.id,
        razorpay_signature: signCheckout(createTamper.data.razorpay_order.id, rpPayTamper.id, keySecret),
      },
      expectStatus: 400,
    });

    // 6. Test Cancelled Checkout + Failed Payment + Pending Payment -> Webhook Confirmation + Duplicate Webhook Idempotency
    await customer.req('/api/payments/cancel', {
      method: 'POST',
      body: {
        order_id: createTamper.data.order.id,
        razorpay_order_id: createTamper.data.razorpay_order.id,
      },
      expectStatus: 200,
    });

    // Retry the cancelled order into a PENDING (authorized) payment, then finalize via Webhook!
    const retryPending = await customer.req('/api/payments/create-order', {
      method: 'POST',
      body: { existing_order_id: createTamper.data.order.id, payment_method: 'NET_BANKING' },
      expectStatus: 201,
    });
    const rpPayPending = mockRp.registerGatewayPayment(retryPending.data.razorpay_order.id, 'authorized');
    const pendingVerify = await customer.req('/api/payments/verify', {
      method: 'POST',
      body: {
        order_id: createTamper.data.order.id,
        razorpay_order_id: retryPending.data.razorpay_order.id,
        razorpay_payment_id: rpPayPending.id,
        razorpay_signature: signCheckout(retryPending.data.razorpay_order.id, rpPayPending.id, keySecret),
      },
      expectStatus: 202,
    });
    assert.equal(pendingVerify.data.status, 'PENDING');
    // Stock still initialStock - 2 before capture
    const stockBeforeWebhook = await customer.req(`/api/products/${prod.id}`, { expectStatus: 200 });
    assert.equal(stockBeforeWebhook.data.product.stock_quantity, initialStock - 2);

    // Webhook with invalid signature must be rejected (400)
    const webhookPayload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: rpPayPending.id,
            order_id: retryPending.data.razorpay_order.id,
            amount: retryPending.data.razorpay_order.amount,
            currency: 'INR',
            status: 'captured',
          },
        },
      },
    });
    await customer.req('/api/payments/webhook', {
      method: 'POST',
      rawBody: webhookPayload,
      headers: {
        'Content-Type': 'application/json',
        'X-Razorpay-Signature': 'bad_webhook_sig',
        'X-Skip-Csrf': '1',
      },
      expectStatus: 400,
    });

    // Valid signed webhook completes order & deducts 1 more unit
    mockRp.setCaptured(rpPayPending.id);
    const validWebhookSig = signWebhook(webhookPayload, webhookSecret);
    const wh1 = await customer.req('/api/payments/webhook', {
      method: 'POST',
      rawBody: webhookPayload,
      headers: {
        'Content-Type': 'application/json',
        'X-Razorpay-Signature': validWebhookSig,
        'x-razorpay-event-id': 'evt_test_capture_1',
        'X-Skip-Csrf': '1',
      },
      expectStatus: 200,
    });
    assert.equal(wh1.data.status, 'SUCCESS');

    const stockAfterWebhook = await customer.req(`/api/products/${prod.id}`, { expectStatus: 200 });
    assert.equal(stockAfterWebhook.data.product.stock_quantity, initialStock - 3);

    // Duplicate webhook MUST be idempotent and NOT deduct stock again!
    const whDup = await customer.req('/api/payments/webhook', {
      method: 'POST',
      rawBody: webhookPayload,
      headers: {
        'Content-Type': 'application/json',
        'X-Razorpay-Signature': validWebhookSig,
        'x-razorpay-event-id': 'evt_test_capture_1',
        'X-Skip-Csrf': '1',
      },
      expectStatus: 200,
    });
    assert.equal(whDup.data.duplicate, true);
    const stockAfterDupWebhook = await customer.req(`/api/products/${prod.id}`, { expectStatus: 200 });
    assert.equal(stockAfterDupWebhook.data.product.stock_quantity, initialStock - 3);

    // 7. Test Offline Payment (Pay on Delivery) + Admin Collect COD
    await customer.req('/api/cart', {
      method: 'POST',
      body: { product_id: prod.id, quantity: 1 },
      expectStatus: 201,
    });
    const podRes = await customer.req('/api/orders', {
      method: 'POST',
      body: { ...shippingDetails, payment_method: 'PAY_ON_DELIVERY' },
      expectStatus: 201,
    });
    assert.equal(podRes.data.order.status, 'Confirmed');
    assert.equal(podRes.data.order.payment_status, 'COD_PENDING');

    const podPayId = podRes.data.order.latest_payment.id;
    // Customer must NOT access admin payment routes (403)
    await customer.req('/api/admin/payments', { expectStatus: 403 });
    await customer.req(`/api/admin/payments/${podPayId}/collect-cod`, { method: 'POST', expectStatus: 403 });

    // Admin collects Pay on Delivery payment
    const collected = await admin.req(`/api/admin/payments/${podPayId}/collect-cod`, {
      method: 'POST',
      expectStatus: 200,
    });
    assert.equal(collected.data.payment.payment_status, 'SUCCESS');

    // 8. Test Admin Payment Search/Filters & Razorpay Refund Workflow (restores stock!)
    const payList = await admin.req(`/api/admin/payments?q=${encodeURIComponent(rpPayRetry.id)}`, { expectStatus: 200 });
    assert.equal(payList.data.payments.length, 1);
    const paidRow = payList.data.payments[0];
    assert.equal(paidRow.payment_status, 'SUCCESS');

    const stockBeforeRefund = (await customer.req(`/api/products/${prod.id}`, { expectStatus: 200 })).data.product.stock_quantity;
    const refundRes = await admin.req(`/api/admin/payments/${paidRow.id}/refund`, {
      method: 'POST',
      body: { reason: 'Customer requested full refund' },
      expectStatus: 200,
    });
    assert.equal(refundRes.data.payment.payment_status, 'REFUNDED');
    const stockAfterRefund = (await customer.req(`/api/products/${prod.id}`, { expectStatus: 200 })).data.product.stock_quantity;
    assert.equal(stockAfterRefund, stockBeforeRefund + 2);

    // 9. Verify Database Persistence Across Server Restart
    serverProc.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 400));
    serverProc = startShopEaseServer({
      port: testPort,
      dbPath,
      sessionsPath,
      rpApiBase: mockRp.baseUrl,
      keyId,
      keySecret,
      webhookSecret,
    });
    await waitForServer(appBase);

    const adminAfterRestart = new HttpClient(appBase);
    await adminAfterRestart.req('/api/auth/me', { expectStatus: 200 });
    await adminAfterRestart.req('/api/admin/login', {
      method: 'POST',
      body: { email: 'admin@paytest.local', password: 'AdminPassword1' },
      expectStatus: 200,
    });
    const persistedPayments = await adminAfterRestart.req('/api/admin/payments', { expectStatus: 200 });
    assert.ok(persistedPayments.data.payments.some((p) => p.gateway_payment_id === rpPayRetry.id && p.payment_status === 'REFUNDED'));
    assert.ok(persistedPayments.data.payments.some((p) => p.gateway_payment_id === rpPayPending.id && p.payment_status === 'SUCCESS'));
    assert.ok(persistedPayments.data.summary.cod_collected > 0);

    console.log('ALL PAYMENT GATEWAY, WEBHOOK, RETRY, COD, REFUND & PERSISTENCE TESTS PASSED!');
  } finally {
    serverProc.kill('SIGTERM');
    await mockRp.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('PAYMENT E2E TEST FAILED:', err);
  process.exit(1);
});
