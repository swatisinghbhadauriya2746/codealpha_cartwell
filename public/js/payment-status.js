import {
  confirmDialog,
  escapeHtml,
  formatCustomerPaymentMethod,
  formatCustomerPaymentStatus,
  formatINR,
  getCustomerPaymentSubtitle,
  showToast,
} from './api.js';
import { initStorefrontPage } from './layout.js';
import { cancelCustomerOrder, getOrderDetail } from './store.js';

function renderOrderSummaryCard(order, payment) {
  const rawStatus = payment?.status || order.payment_status || 'COD_PENDING';
  const statusDisplay = formatCustomerPaymentStatus(rawStatus, order.payment_method);
  const subNote = getCustomerPaymentSubtitle(rawStatus, order.payment_method);
  const methodDisplay = formatCustomerPaymentMethod(order);
  const txnRef = payment?.transaction_ref || order.order_number;

  return `
    <div class="payment-kv-grid">
      <div class="payment-kv-item">
        <div class="payment-kv-label">Order Number</div>
        <div class="payment-kv-val mono">${escapeHtml(order.order_number)}</div>
      </div>
      <div class="payment-kv-item">
        <div class="payment-kv-label">Amount</div>
        <div class="payment-kv-val mono">${formatINR(order.total_amount)}</div>
      </div>
      <div class="payment-kv-item">
        <div class="payment-kv-label">Payment Method</div>
        <div class="payment-kv-val">${escapeHtml(methodDisplay)}</div>
      </div>
      <div class="payment-kv-item">
        <div class="payment-kv-label">Payment Status</div>
        <div class="payment-kv-val">${escapeHtml(subNote || statusDisplay)}</div>
      </div>
      ${
        txnRef
          ? `
        <div class="payment-kv-item">
          <div class="payment-kv-label">Reference ID</div>
          <div class="payment-kv-val mono">${escapeHtml(txnRef)}</div>
        </div>
      `
          : ''
      }
      <div class="payment-kv-item">
        <div class="payment-kv-label">Order Status</div>
        <div class="payment-kv-val">${escapeHtml(order.status)}</div>
      </div>
    </div>
  `;
}

async function renderStatus(orderParam) {
  const root = document.getElementById('payment-status-root');
  try {
    const data = await getOrderDetail(orderParam);
    const order = data.order;
    const payment = data.payment;
    const payStatus = payment?.status || order.payment_status;
    const canCancel = ['Pending', 'Confirmed', 'Processing'].includes(order.status);

    let bannerClass = 'success';
    let headline = `Order Confirmed (${formatCustomerPaymentMethod(order)})`;
    let subcopy = 'Payment due on delivery when your package arrives.';

    if (payStatus === 'PAID' || payStatus === 'SUCCESS') {
      headline = 'Payment Paid & Order Confirmed';
      subcopy = `Payment for order ${order.order_number} is complete.`;
    } else if (payStatus === 'REFUNDED') {
      bannerClass = 'processing';
      headline = 'Payment Refunded';
      subcopy = `Your refund for order ${order.order_number} has been processed.`;
    } else if (payStatus === 'CANCELLED' || order.status === 'Cancelled') {
      bannerClass = 'failed';
      headline = 'Order Cancelled';
      subcopy = 'This order was cancelled and any reserved items were released.';
    }

    root.innerHTML = `
      <div class="payment-status-box">
        <div class="payment-status-banner ${bannerClass}">
          <strong style="display:block;font-size:1.05rem;">${escapeHtml(headline)}</strong>
          <span style="display:block;margin-top:4px;font-size:0.9rem;">${escapeHtml(subcopy)}</span>
        </div>

        ${renderOrderSummaryCard(order, payment)}

        <div style="display:flex;flex-wrap:wrap;gap:10px;">
          <a href="/order-confirmation.html?order=${encodeURIComponent(order.order_number)}" class="btn btn-primary">View Order Confirmation</a>
          <a href="/order-details.html?id=${encodeURIComponent(order.order_number)}" class="btn btn-secondary">Order Details</a>
          <a href="/my-orders.html" class="btn btn-ghost">My Orders</a>
          ${
            canCancel && payStatus !== 'PAID'
              ? `<button type="button" class="btn btn-danger btn-sm" id="cancel-unpaid-btn">Cancel Order</button>`
              : ''
          }
        </div>
      </div>
    `;

    const cancelBtn = document.getElementById('cancel-unpaid-btn');
    cancelBtn?.addEventListener('click', async () => {
      if (cancelBtn.disabled) return;
      const ok = await confirmDialog({
        title: `Cancel order ${order.order_number}?`,
        message: 'This will cancel the order.',
        confirmText: 'Cancel Order',
        danger: true,
      });
      if (!ok) return;
      cancelBtn.disabled = true;
      cancelBtn.textContent = 'Cancelling...';
      try {
        await cancelCustomerOrder(order.id);
        showToast('Order cancelled.');
        window.location.href = `/order-details.html?id=${encodeURIComponent(order.order_number)}`;
      } catch (err) {
        cancelBtn.disabled = false;
        cancelBtn.textContent = 'Cancel Order';
        showToast(err.message, 'error');
      }
    });
  } catch (err) {
    root.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
  }
}

async function boot() {
  const user = await initStorefrontPage();
  if (!user) {
    window.location.href = `/login.html?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`;
    return;
  }

  const orderParam = new URLSearchParams(window.location.search).get('order');
  if (!orderParam) {
    document.getElementById('payment-status-root').innerHTML = `
      <div class="empty-state">
        <h3>Order reference missing</h3>
        <p>Check your order payment status from My Orders.</p>
        <a href="/my-orders.html" class="btn btn-primary">Go to My Orders</a>
      </div>
    `;
    return;
  }

  await renderStatus(orderParam);
}

boot();
