import { escapeHtml, formatINR, formatLocalDateTime, showToast } from './api.js';
import { initAdminPage } from './admin-layout.js';
import { getAdminOrders, getOrderDetail, updateAdminOrderStatus } from './store.js';

const STATUSES = ['Pending', 'Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled'];
let ordersCache = [];

async function openOrderModal(orderId) {
  const modal = document.getElementById('order-detail-modal');
  const body = document.getElementById('order-modal-body');
  modal.classList.add('open');
  body.innerHTML = '<div class="skeleton" style="height:180px;"></div>';

  try {
    const { order, items, payment } = await getOrderDetail(orderId);
    document.getElementById('order-modal-title').textContent = `Order ${order.order_number}`;

    const phone = order.shipping_phone || order.customer_phone || '—';
    const city = order.shipping_city || order.city || '';
    const state = order.shipping_state || order.state || '';
    const postal = order.shipping_postal_code || order.pin_code || '';
    const shippingFee = Number(order.shipping_fee ?? order.shipping_charge ?? 0);
    const txnRef = payment?.transaction_ref || order.transaction_reference || '';

    body.innerHTML = `
      <div class="form-row-2" style="margin-bottom:16px;">
        <div style="padding:14px;border:1px solid var(--border-color);border-radius:var(--radius-sm);font-size:0.9rem;">
          <strong>Customer &amp; Delivery</strong><br />
          ${escapeHtml(order.shipping_name || order.customer_name)}<br />
          ${escapeHtml(order.customer_email || '')} &middot; <span class="mono">${escapeHtml(phone)}</span><br />
          ${escapeHtml(order.shipping_address || '')}, ${escapeHtml(city)}, ${escapeHtml(state)} &ndash; <span class="mono">${escapeHtml(postal)}</span>
        </div>
        <div style="padding:14px;border:1px solid var(--border-color);border-radius:var(--radius-sm);font-size:0.9rem;">
          <strong>Billing &amp; Payment</strong><br />
          Method: ${escapeHtml(order.payment_method_label || order.payment_method)}<br />
          Payment Status: <strong>${escapeHtml(order.payment_status || 'COD_PENDING')}</strong><br />
          ${txnRef ? `Txn Ref: <span class="mono">${escapeHtml(txnRef)}</span><br />` : ''}
          Subtotal: <span class="mono">${formatINR(order.subtotal)}</span><br />
          Shipping: <span class="mono">${shippingFee === 0 ? 'Free' : formatINR(shippingFee)}</span><br />
          Total: <strong class="mono">${formatINR(order.total_amount)}</strong>
        </div>
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Product</th><th class="num">Unit Price</th><th class="num">Qty</th><th class="num">Subtotal</th></tr></thead>
          <tbody>
            ${(items || [])
              .map(
                (it) => `
              <tr>
                <td>${escapeHtml(it.product_name)}</td>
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
    `;
  } catch (err) {
    body.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
  }
}

async function loadOrders() {
  const wrap = document.getElementById('adm-orders-table-wrap');
  const q = document.getElementById('adm-order-q').value.trim().toLowerCase();
  const status = document.getElementById('adm-order-status').value;

  try {
    const data = await getAdminOrders();
    let list = data.orders || [];
    if (q) {
      list = list.filter((o) =>
        `${o.order_number} ${o.customer_name} ${o.customer_email}`.toLowerCase().includes(q)
      );
    }
    if (status) {
      list = list.filter((o) => o.status === status);
    }
    ordersCache = list;

    if (ordersCache.length === 0) {
      wrap.innerHTML = '<div class="empty-state" style="border:none;"><h3>No orders found</h3></div>';
      return;
    }

    wrap.innerHTML = `
      <table class="data-table">
        <thead>
          <tr>
            <th>Order #</th>
            <th>Customer</th>
            <th>Payment</th>
            <th>Date</th>
            <th class="num">Total</th>
            <th>Status</th>
            <th class="num">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${ordersCache
            .map(
              (o) => `
            <tr>
              <td class="mono">${escapeHtml(o.order_number)}</td>
              <td>
                <div style="font-weight:600;">${escapeHtml(o.customer_name)}</div>
                <div style="font-size:0.78rem;color:var(--text-muted);">${escapeHtml(o.customer_email)}</div>
              </td>
              <td>
                <div style="font-size:0.84rem;">${escapeHtml(o.payment_method)}</div>
                <div class="mono" style="font-size:0.75rem;color:var(--text-muted);">${escapeHtml(o.payment_status || 'COD_PENDING')}</div>
              </td>
              <td>${escapeHtml(formatLocalDateTime(o.created_at))}</td>
              <td class="num">${formatINR(o.total_amount)}</td>
              <td>
                <select class="form-control" data-status-select="${escapeHtml(o.id)}" style="min-height:36px;padding:4px 8px;max-width:150px;">
                  ${STATUSES.map((s) => `<option value="${s}" ${o.status === s ? 'selected' : ''}>${s}</option>`).join('')}
                </select>
              </td>
              <td class="num">
                <button type="button" class="btn btn-secondary btn-sm" data-view-order="${escapeHtml(o.id)}">View Details</button>
              </td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    `;

    wrap.querySelectorAll('[data-view-order]').forEach((btn) => {
      btn.addEventListener('click', () => openOrderModal(btn.dataset.viewOrder));
    });

    wrap.querySelectorAll('[data-status-select]').forEach((sel) => {
      sel.addEventListener('change', async () => {
        try {
          await updateAdminOrderStatus(sel.dataset.statusSelect, sel.value);
          showToast(`Order marked ${sel.value}.`);
          await loadOrders();
        } catch (err) {
          showToast(err.message, 'error');
          await loadOrders();
        }
      });
    });
  } catch (err) {
    wrap.innerHTML = `<div class="alert alert-error" style="margin:20px;">${escapeHtml(err.message)}</div>`;
  }
}

async function boot() {
  const admin = await initAdminPage('Order Management');
  if (!admin) return;

  document.getElementById('close-order-modal').addEventListener('click', () => {
    document.getElementById('order-detail-modal').classList.remove('open');
  });

  document.getElementById('adm-order-filter').addEventListener('submit', (e) => {
    e.preventDefault();
    loadOrders();
  });

  await loadOrders();
}

boot();
