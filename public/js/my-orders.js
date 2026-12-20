import {
  confirmDialog,
  escapeHtml,
  formatCustomerPaymentMethod,
  formatCustomerPaymentStatus,
  formatINR,
  formatLocalDateTime,
  getCustomerPaymentSubtitle,
  showToast,
} from './api.js';
import { initStorefrontPage } from './layout.js';
import { cancelCustomerOrder, getMyOrders, getOrderItems } from './store.js';

async function loadOrders() {
  const root = document.getElementById('orders-root');
  try {
    const data = await getMyOrders();
    const orders = data.orders || [];

    if (orders.length === 0) {
      root.innerHTML = `
        <div class="empty-state">
          <h3>No orders placed yet</h3>
          <p>When you place an order, its status and receipt will appear here.</p>
          <a href="/products.html" class="btn btn-primary">Start Shopping</a>
        </div>
      `;
      return;
    }

    root.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:16px;">
        ${orders
          .map((o) => {
            const payMethod = formatCustomerPaymentMethod(o);
            const payStatus = formatCustomerPaymentStatus(o.payment_status, o.payment_method);
            const paySub = getCustomerPaymentSubtitle(o.payment_status, o.payment_method);
            const showDistinctStatus = payStatus.toLowerCase() !== payMethod.toLowerCase().split(' (')[0];
            const canCancel = ['Pending', 'Confirmed', 'Processing'].includes(o.status);

            return `
          <div class="panel">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:12px;padding-bottom:14px;border-bottom:1px solid var(--border-color);margin-bottom:14px;">
              <div>
                <div style="font-size:0.84rem;color:var(--text-muted);">
                  Order <strong class="mono" style="color:var(--text-primary);">${escapeHtml(o.order_number)}</strong>
                  &middot; ${escapeHtml(formatLocalDateTime(o.created_at))}
                </div>
                <div style="margin-top:4px;font-size:0.86rem;color:var(--text-secondary);">
                  Payment Method: <strong>${escapeHtml(payMethod)}</strong>
                  ${showDistinctStatus ? ` &middot; Status: <strong>${escapeHtml(payStatus)}</strong>` : ''}
                  ${paySub ? ` &middot; <span style="color:var(--text-muted);">${escapeHtml(paySub)}</span>` : ''}
                </div>
                <div style="margin-top:4px;font-size:0.88rem;color:var(--text-secondary);">
                  Deliver to: ${escapeHtml(o.shipping_address)}, ${escapeHtml(o.shipping_city || o.city || '')} ${escapeHtml(o.shipping_postal_code || o.pin_code || '')}
                </div>
              </div>
              <div style="text-align:right;">
                <div class="status-text status-${escapeHtml(o.status)}">${escapeHtml(o.status)}</div>
                <div class="mono" style="font-size:1.05rem;font-weight:700;margin-top:2px;">${formatINR(o.total_amount)}</div>
              </div>
            </div>

            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
              <div style="font-size:0.9rem;color:var(--text-secondary);" data-order-items="${escapeHtml(o.id)}">
                ${escapeHtml(o.summary_text || `${o.item_count || 1} item(s)`)}
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:8px;">
                <a href="/order-details.html?id=${encodeURIComponent(o.order_number)}" class="btn btn-secondary btn-sm">View Details</a>
                ${
                  canCancel
                    ? `<button type="button" class="btn btn-danger btn-sm" data-cancel-order="${escapeHtml(o.id)}">Cancel Order</button>`
                    : ''
                }
              </div>
            </div>
          </div>
        `;
          })
          .join('')}
      </div>
    `;

    root.querySelectorAll('[data-cancel-order]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (btn.disabled) return;
        const ok = await confirmDialog({
          title: 'Cancel this order?',
          message: 'Your order will be cancelled and reserved stock will be released.',
          confirmText: 'Cancel Order',
          danger: true,
        });
        if (!ok) return;

        btn.disabled = true;
        btn.textContent = 'Cancelling...';
        try {
          await cancelCustomerOrder(btn.dataset.cancelOrder);
          showToast('Order cancelled successfully.');
          await loadOrders();
        } catch (err) {
          btn.disabled = false;
          btn.textContent = 'Cancel Order';
          showToast(err.message, 'error');
        }
      });
    });

    // Hydrate line-item titles in parallel without blocking initial order rendering
    void Promise.all(
      orders.map(async (o) => {
        try {
          const items = await getOrderItems(o.id);
          if (!items || items.length === 0) return;
          const slot = root.querySelector(`[data-order-items="${CSS.escape(String(o.id))}"]`);
          if (slot) {
            slot.innerHTML = items
              .map((it) => `${escapeHtml(it.product_name)} (&times;${it.quantity})`)
              .join(', ');
          }
        } catch {
          // keep fallback summary_text
        }
      })
    );
  } catch (err) {
    root.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
  }
}

async function boot() {
  const user = await initStorefrontPage();
  if (!user) {
    document.getElementById('orders-root').innerHTML = `
      <div class="empty-state">
        <h3>Sign in to view your orders</h3>
        <p>Track shipments and view purchase history once signed in.</p>
        <a href="/login.html?redirect=/my-orders.html" class="btn btn-primary">Sign In</a>
      </div>
    `;
    return;
  }
  await loadOrders();
}

boot();
