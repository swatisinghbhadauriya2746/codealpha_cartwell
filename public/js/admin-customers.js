import { confirmDialog, escapeHtml, formatINR, formatLocalDateTime, showToast } from './api.js';
import { initAdminPage } from './admin-layout.js';
import { getAdminCustomerDetail, getAdminCustomers, toggleCustomerStatus } from './store.js';

async function viewCustomerDetails(customerUid) {
  const modal = document.getElementById('customer-detail-modal');
  const body = document.getElementById('cust-modal-body');
  modal.classList.add('open');
  body.innerHTML = '<div class="skeleton" style="height:180px;"></div>';

  try {
    const data = await getAdminCustomerDetail(customerUid);
    const c = data.customer;
    const orders = data.orders || [];
    document.getElementById('cust-modal-title').textContent = c.full_name;

    body.innerHTML = `
      <div style="margin-bottom:16px;font-size:0.92rem;color:var(--text-secondary);">
        Email: <strong>${escapeHtml(c.email)}</strong> &middot;
        Phone: <strong class="mono">${escapeHtml(c.phone || '—')}</strong> &middot;
        Joined: ${escapeHtml(formatLocalDateTime(c.created_at))}
      </div>
      <h3 style="font-family:var(--font-display);font-size:1rem;margin:0 0 10px;">Order History (${orders.length})</h3>
      ${
        orders.length === 0
          ? '<p style="color:var(--text-muted);">No orders placed by this customer yet.</p>'
          : `
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Order #</th><th>Date</th><th>Status</th><th class="num">Amount</th></tr></thead>
            <tbody>
              ${orders
                .map(
                  (o) => `
                <tr>
                  <td class="mono">${escapeHtml(o.order_number)}</td>
                  <td>${escapeHtml(formatLocalDateTime(o.created_at))}</td>
                  <td><span class="status-text status-${escapeHtml(o.status)}">${escapeHtml(o.status)}</span></td>
                  <td class="num">${formatINR(o.total_amount)}</td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `
      }
    `;
  } catch (err) {
    body.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
  }
}

async function loadCustomers() {
  const wrap = document.getElementById('adm-customers-table-wrap');
  const q = document.getElementById('adm-cust-q').value.trim().toLowerCase();

  try {
    const data = await getAdminCustomers();
    let customers = data.customers || [];
    if (q) {
      customers = customers.filter((c) =>
        `${c.full_name} ${c.email} ${c.phone || ''}`.toLowerCase().includes(q)
      );
    }

    if (customers.length === 0) {
      wrap.innerHTML = '<div class="empty-state" style="border:none;"><h3>No registered customers found</h3></div>';
      return;
    }

    wrap.innerHTML = `
      <table class="data-table">
        <thead>
          <tr>
            <th>Customer</th>
            <th>Phone</th>
            <th class="num">Orders</th>
            <th class="num">Total Spent</th>
            <th>Status</th>
            <th class="num">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${customers
            .map(
              (c) => `
            <tr>
              <td>
                <div style="font-weight:600;">${escapeHtml(c.full_name)}</div>
                <div style="font-size:0.78rem;color:var(--text-muted);">${escapeHtml(c.email)}</div>
              </td>
              <td class="mono">${escapeHtml(c.phone || '—')}</td>
              <td class="num">${c.order_count}</td>
              <td class="num">${formatINR(c.total_spent)}</td>
              <td style="color:${c.is_active ? 'var(--success)' : 'var(--danger)'};font-weight:600;">${c.is_active ? 'Active' : 'Deactivated'}</td>
              <td class="num">
                <button type="button" class="btn btn-secondary btn-sm" data-view-cust="${escapeHtml(c.id)}">Orders</button>
                <button type="button" class="btn btn-sm ${c.is_active ? 'btn-danger' : 'btn-primary'}" data-toggle-cust="${escapeHtml(c.id)}" data-next-active="${c.is_active ? '0' : '1'}" data-cust-name="${escapeHtml(c.full_name)}">
                  ${c.is_active ? 'Deactivate' : 'Activate'}
                </button>
              </td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    `;

    wrap.querySelectorAll('[data-view-cust]').forEach((btn) => {
      btn.addEventListener('click', () => viewCustomerDetails(btn.dataset.viewCust));
    });

    wrap.querySelectorAll('[data-toggle-cust]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nextActive = btn.dataset.nextActive === '1';
        const ok = await confirmDialog({
          title: `${nextActive ? 'Activate' : 'Deactivate'} "${btn.dataset.custName}"?`,
          message: nextActive ? 'Customer will regain storefront access.' : 'Customer account will be marked deactivated.',
          confirmText: nextActive ? 'Activate' : 'Deactivate',
          danger: !nextActive,
        });
        if (!ok) return;

        try {
          await toggleCustomerStatus(btn.dataset.toggleCust, nextActive);
          showToast(nextActive ? 'Customer activated.' : 'Customer deactivated.');
          await loadCustomers();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  } catch (err) {
    wrap.innerHTML = `<div class="alert alert-error" style="margin:20px;">${escapeHtml(err.message)}</div>`;
  }
}

async function boot() {
  const admin = await initAdminPage('Customer Management');
  if (!admin) return;

  document.getElementById('close-cust-modal').addEventListener('click', () => {
    document.getElementById('customer-detail-modal').classList.remove('open');
  });

  document.getElementById('adm-cust-filter').addEventListener('submit', (e) => {
    e.preventDefault();
    loadCustomers();
  });

  await loadCustomers();
}

boot();
