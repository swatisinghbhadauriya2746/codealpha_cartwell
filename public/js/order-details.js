import {
  attachImageFallback,
  confirmDialog,
  escapeHtml,
  formatCustomerPaymentMethod,
  formatCustomerPaymentStatus,
  formatINR,
  formatLocalDateTime,
  getCustomerPaymentSubtitle,
  safeImageUrl,
  showToast,
} from './api.js';
import { initStorefrontPage } from './layout.js';
import { cancelCustomerOrder, getOrderDetail } from './store.js';

const TIMELINE_STAGES = [
  { key: 'Pending', label: 'Order Placed' },
  { key: 'Confirmed', label: 'Confirmed' },
  { key: 'Processing', label: 'Processing' },
  { key: 'Shipped', label: 'Shipped' },
  { key: 'Delivered', label: 'Delivered' },
];

function getCheckIconSvg() {
  return `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`;
}

function renderOrderTimeline(order) {
  if (order.status === 'Cancelled') {
    return `<div class="alert alert-error">This order has been cancelled${order.updated_at ? ` (${escapeHtml(formatLocalDateTime(order.updated_at))})` : ''}.</div>`;
  }

  const activeIndex = Math.max(
    0,
    TIMELINE_STAGES.findIndex((s) => s.key === order.status)
  );
  const targetProgress = activeIndex / (TIMELINE_STAGES.length - 1);
  const placedTime = formatLocalDateTime(order.created_at);

  return `
    <div class="order-timeline" id="order-timeline" style="--timeline-progress: 0;" data-target-progress="${targetProgress}" aria-label="Delivery progress: ${escapeHtml(TIMELINE_STAGES[activeIndex]?.label || order.status)}">
      <div class="order-timeline-track" aria-hidden="true">
        <div class="order-timeline-progress"></div>
      </div>
      ${TIMELINE_STAGES.map((stage, idx) => {
        const isDone = idx < activeIndex || (order.status === 'Delivered' && idx === activeIndex);
        const isActive = idx === activeIndex;
        const stateClass = isActive
          ? isDone
            ? 'active done delivered-final'
            : 'active'
          : isDone
            ? 'done'
            : 'upcoming';

        const timeHint = idx === 0 && placedTime ? placedTime : '';

        return `
          <div class="timeline-step ${stateClass}">
            <div class="timeline-node" aria-hidden="true">
              ${isDone ? getCheckIconSvg() : idx + 1}
            </div>
            <div class="timeline-content">
              <span class="timeline-label">${escapeHtml(stage.label)}</span>
              ${timeHint ? `<span class="timeline-time">${escapeHtml(timeHint)}</span>` : ''}
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

async function renderOrder(id) {
  const root = document.getElementById('order-detail-root');
  try {
    const data = await getOrderDetail(id);
    const o = data.order;
    const items = data.items || [];
    const payments = data.payment ? [data.payment] : [];
    const payMethodDisplay = formatCustomerPaymentMethod(o);
    const payStatusDisplay = formatCustomerPaymentStatus(o.payment_status, o.payment_method);
    const paySubtitle = getCustomerPaymentSubtitle(o.payment_status, o.payment_method);
    const canCancel = ['Pending', 'Confirmed', 'Processing'].includes(o.status);

    root.innerHTML = `
      <div class="panel">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:12px;margin-bottom:16px;">
          <div>
            <h2 style="font-family:var(--font-display);font-size:1.3rem;margin:0 0 4px;">
              Order <span class="mono">${escapeHtml(o.order_number)}</span>
            </h2>
            <div style="font-size:0.88rem;color:var(--text-muted);">
              Placed ${escapeHtml(formatLocalDateTime(o.created_at))} &middot;
              Payment Method: <strong style="color:var(--text-secondary);">${escapeHtml(payMethodDisplay)}</strong>
            </div>
            <div style="font-size:0.86rem;color:var(--text-secondary);margin-top:4px;">
              Payment Status: <strong>${escapeHtml(payStatusDisplay)}</strong>${paySubtitle ? ` &middot; <span style="color:var(--text-muted);">${escapeHtml(paySubtitle)}</span>` : ''}
            </div>
          </div>
          <div style="display:flex;align-items:center;flex-wrap:wrap;gap:10px;">
            <span class="status-text status-${escapeHtml(o.status)}" style="font-size:0.98rem;">${escapeHtml(o.status)}</span>
            ${
              canCancel
                ? `<button type="button" id="detail-cancel-btn" class="btn btn-danger btn-sm">Cancel Order</button>`
                : ''
            }
          </div>
        </div>

        ${renderOrderTimeline(o)}

        <div class="form-row-2" style="margin:20px 0 24px;">
          <div style="padding:16px;border:1px solid var(--border-color);border-radius:var(--radius-sm);">
            <h3 style="font-family:var(--font-display);font-size:0.95rem;margin:0 0 8px;">Shipping Address</h3>
            <div style="font-size:0.9rem;color:var(--text-secondary);">
              <strong>${escapeHtml(o.shipping_name || o.customer_name)}</strong><br />
              ${escapeHtml(o.shipping_address)}<br />
              ${escapeHtml(o.shipping_city || o.city || '')}, ${escapeHtml(o.shipping_state || o.state || '')} &ndash; <span class="mono">${escapeHtml(o.shipping_postal_code || o.pin_code || '')}</span><br />
              Phone: <span class="mono">${escapeHtml(o.shipping_phone || o.customer_phone || '')}</span><br />
              Email: ${escapeHtml(o.customer_email || '')}
            </div>
          </div>

          <div style="padding:16px;border:1px solid var(--border-color);border-radius:var(--radius-sm);">
            <h3 style="font-family:var(--font-display);font-size:0.95rem;margin:0 0 8px;">Order Totals &amp; Payment</h3>
            <div class="summary-row"><span>Payment Method</span><strong>${escapeHtml(payMethodDisplay)}</strong></div>
            <div class="summary-row"><span>Payment Status</span><strong>${escapeHtml(payStatusDisplay)}</strong></div>
            <div class="summary-row"><span>Subtotal</span><span class="mono">${formatINR(o.subtotal)}</span></div>
            <div class="summary-row"><span>Shipping</span><span class="mono">${Number(o.shipping_fee || o.shipping_charge || 0) === 0 ? 'Free' : formatINR(o.shipping_fee || o.shipping_charge)}</span></div>
            <div class="summary-row total"><span>Total Amount</span><span class="mono">${formatINR(o.total_amount)}</span></div>
          </div>
        </div>

        <h3 style="font-family:var(--font-display);font-size:1rem;margin:0 0 12px;">Items (${items.length})</h3>
        <div class="table-wrap" style="margin-bottom:${payments.length > 0 ? '24px' : '0'};">
          <table class="data-table">
            <thead>
              <tr>
                <th>Product</th>
                <th class="num">Unit Price</th>
                <th class="num">Quantity</th>
                <th class="num">Subtotal</th>
              </tr>
            </thead>
            <tbody>
              ${items
                .map(
                  (it) => `
                <tr>
                  <td>
                    <div style="display:flex;align-items:center;gap:12px;">
                      <img src="${escapeHtml(safeImageUrl(it.product_image))}" alt="${escapeHtml(it.product_name)}" referrerpolicy="no-referrer" data-fallback="1" decoding="async" style="width:48px;height:40px;object-fit:contain;border-radius:6px;background:var(--bg-subtle);padding:2px;" />
                      <a href="/product-details.html?id=${it.product_id}" style="font-weight:500;">${escapeHtml(it.product_name)}</a>
                    </div>
                  </td>
                  <td class="num">${formatINR(it.unit_price)}</td>
                  <td class="num">${it.quantity}</td>
                  <td class="num">${formatINR(it.line_total ?? it.subtotal)}</td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>

        ${
          payments.length > 0
            ? `
          <h3 style="font-family:var(--font-display);font-size:1rem;margin:0 0 12px;">Payment History</h3>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Reference</th>
                  <th>Method</th>
                  <th class="num">Amount</th>
                  <th>Status</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                ${payments
                  .map(
                    (p) => `
                  <tr>
                    <td class="mono">${escapeHtml(p.transaction_ref || p.order_number || '—')}</td>
                    <td>${escapeHtml(formatCustomerPaymentMethod(p.method || o.payment_method, p.payment_submethod))}</td>
                    <td class="num">${formatINR(p.amount)}</td>
                    <td><strong>${escapeHtml(formatCustomerPaymentStatus(p.status, p.method))}</strong></td>
                    <td>${escapeHtml(formatLocalDateTime(p.created_at))}</td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        `
            : ''
        }
      </div>
    `;

    attachImageFallback(root);

    const timeline = document.getElementById('order-timeline');
    if (timeline) {
      const target = timeline.dataset.targetProgress || '0';
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          timeline.style.setProperty('--timeline-progress', target);
        });
      });
    }

    const cancelBtn = document.getElementById('detail-cancel-btn');
    cancelBtn?.addEventListener('click', async () => {
      if (cancelBtn.disabled) return;
      const ok = await confirmDialog({
        title: `Cancel order ${o.order_number}?`,
        message: 'This action cancels your order and restores item stock.',
        confirmText: 'Yes, Cancel Order',
        danger: true,
      });
      if (!ok) return;

      cancelBtn.disabled = true;
      cancelBtn.textContent = 'Cancelling...';
      try {
        await cancelCustomerOrder(o.id);
        showToast('Order cancelled.');
        await renderOrder(o.id);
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
  const id = new URLSearchParams(window.location.search).get('id');
  if (!id) {
    window.location.href = '/my-orders.html';
    return;
  }
  await renderOrder(id);
}

boot();
