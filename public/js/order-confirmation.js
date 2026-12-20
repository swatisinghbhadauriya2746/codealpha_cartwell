import {
  escapeHtml,
  formatCustomerPaymentMethod,
  formatCustomerPaymentStatus,
  formatINR,
  formatLocalDateTime,
  getCustomerPaymentSubtitle,
} from './api.js';
import { initStorefrontPage } from './layout.js';
import { getOrderDetail } from './store.js';

async function boot() {
  const user = await initStorefrontPage();
  const root = document.getElementById('confirmation-root');
  if (!user) {
    window.location.href = '/login.html';
    return;
  }

  const orderParam = new URLSearchParams(window.location.search).get('order');
  if (!orderParam) {
    root.innerHTML = `<div class="empty-state"><h3>Order ID missing</h3><a href="/my-orders.html" class="btn btn-primary btn-sm">View My Orders</a></div>`;
    return;
  }

  try {
    const data = await getOrderDetail(orderParam);
    const order = data.order;
    const items = data.items || [];

    const payMethod = formatCustomerPaymentMethod(order);
    const payStatus = formatCustomerPaymentStatus(order.payment_status, order.payment_method);
    const paySubtitle = getCustomerPaymentSubtitle(order.payment_status, order.payment_method);

    root.innerHTML = `
      <div class="panel">
        <div class="alert alert-success" style="margin-bottom:20px;">
          Order <strong class="mono">${escapeHtml(order.order_number)}</strong> confirmed &mdash;
          Payment Method: <strong>${escapeHtml(payMethod)}</strong>${paySubtitle ? ` (${escapeHtml(paySubtitle)})` : ''}
        </div>

        <h1 style="font-family:var(--font-display);font-size:1.6rem;margin:0 0 8px;">Thank you for your order, ${escapeHtml(order.shipping_name || order.customer_name)}.</h1>
        <p style="color:var(--text-muted);margin:0 0 24px;">
          Placed on ${escapeHtml(formatLocalDateTime(order.created_at))} &middot;
          Payment Method: <strong style="color:var(--text-secondary);">${escapeHtml(payMethod)}</strong>
        </p>

        <div class="form-row-2" style="margin-bottom:24px;">
          <div style="padding:16px;border:1px solid var(--border-color);border-radius:var(--radius-sm);">
            <h2 style="font-family:var(--font-display);font-size:0.95rem;margin:0 0 8px;">Delivery Address</h2>
            <div style="font-size:0.9rem;color:var(--text-secondary);">
              <strong>${escapeHtml(order.shipping_name || order.customer_name)}</strong><br />
              ${escapeHtml(order.shipping_address)}<br />
              ${escapeHtml(order.shipping_city || order.city || '')}, ${escapeHtml(order.shipping_state || order.state || '')} &ndash; <span class="mono">${escapeHtml(order.shipping_postal_code || order.pin_code || '')}</span><br />
              Phone: <span class="mono">${escapeHtml(order.shipping_phone || order.customer_phone || '')}</span>
            </div>
          </div>

          <div style="padding:16px;border:1px solid var(--border-color);border-radius:var(--radius-sm);">
            <h2 style="font-family:var(--font-display);font-size:0.95rem;margin:0 0 8px;">Payment Summary</h2>
            <div class="summary-row"><span>Payment Method</span><strong>${escapeHtml(payMethod)}</strong></div>
            <div class="summary-row"><span>Payment Status</span><strong>${escapeHtml(paySubtitle || payStatus)}</strong></div>
            <div class="summary-row"><span>Subtotal</span><span class="mono">${formatINR(order.subtotal)}</span></div>
            <div class="summary-row"><span>Shipping</span><span class="mono">${Number(order.shipping_fee || order.shipping_charge || 0) === 0 ? 'Free' : formatINR(order.shipping_fee || order.shipping_charge)}</span></div>
            <div class="summary-row total"><span>Total Payable</span><span class="mono">${formatINR(order.total_amount)}</span></div>
          </div>
        </div>

        <h2 style="font-family:var(--font-display);font-size:1rem;margin:0 0 12px;">Ordered Items</h2>
        <div class="table-wrap" style="margin-bottom:24px;">
          <table class="data-table">
            <thead>
              <tr>
                <th>Product</th>
                <th class="num">Unit Price</th>
                <th class="num">Qty</th>
                <th class="num">Subtotal</th>
              </tr>
            </thead>
            <tbody>
              ${items
                .map(
                  (item) => `
                <tr>
                  <td>${escapeHtml(item.product_name)}</td>
                  <td class="num">${formatINR(item.unit_price)}</td>
                  <td class="num">${item.quantity}</td>
                  <td class="num">${formatINR(item.line_total ?? item.subtotal)}</td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>

        <div style="display:flex;flex-wrap:wrap;gap:12px;">
          <a href="/order-details.html?id=${encodeURIComponent(order.order_number)}" class="btn btn-primary">Track Order Details</a>
          <a href="/my-orders.html" class="btn btn-secondary">View All My Orders</a>
          <a href="/products.html" class="btn btn-ghost">Continue Shopping</a>
        </div>
      </div>
    `;
  } catch (err) {
    root.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
  }
}

boot();
