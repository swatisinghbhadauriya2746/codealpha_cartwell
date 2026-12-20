import { confirmDialog, escapeHtml, formatINR, formatLocalDateTime, showToast } from './api.js';
import { initAdminPage } from './admin-layout.js';
import { getAdminPayments, markCodOrderCollected } from './store.js';

function formatStatusClass(status) {
  switch (String(status || '').toUpperCase()) {
    case 'SUCCESS':
    case 'PAID':
      return 'Delivered';
    case 'FAILED':
    case 'CANCELLED':
      return 'Cancelled';
    case 'REFUNDED':
      return 'Processing';
    default:
      return 'Pending';
  }
}

function renderSummary(payments) {
  const summary = {
    online_collected: 0,
    cod_collected: 0,
    cod_pending: 0,
    pending_count: 0,
    failed_count: 0,
    refunded_total: 0,
  };

  for (const p of payments) {
    const st = String(p.status || '').toUpperCase();
    const isCod = p.method === 'COD' || p.method === 'PAY_ON_DELIVERY';
    const amt = Number(p.amount || 0);
    if (st === 'PAID' || st === 'SUCCESS') {
      if (isCod) summary.cod_collected += amt;
      else summary.online_collected += amt;
    } else if (isCod && (st === 'COD_PENDING' || st === 'UNPAID')) {
      summary.cod_pending += amt;
    } else if (st === 'REFUNDED') {
      summary.refunded_total += amt;
    } else if (st === 'FAILED') {
      summary.failed_count += 1;
    } else if (!isCod && (st === 'PENDING' || st === 'CREATED')) {
      summary.pending_count += 1;
    }
  }

  const grid = document.getElementById('payment-kpi-grid');
  grid.innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label">Online Collected</div>
      <div class="kpi-value" style="color:var(--success);">${formatINR(summary.online_collected)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">COD / Pay on Delivery Collected</div>
      <div class="kpi-value">${formatINR(summary.cod_collected)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Pending COD Collections</div>
      <div class="kpi-value" style="color:var(--warning);">${formatINR(summary.cod_pending)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Pending Online Attempts</div>
      <div class="kpi-value">${summary.pending_count}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Failed Attempts</div>
      <div class="kpi-value" style="color:var(--danger);">${summary.failed_count}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Total Refunded</div>
      <div class="kpi-value" style="color:var(--accent);">${formatINR(summary.refunded_total)}</div>
    </div>
  `;
}

async function loadPayments() {
  const wrap = document.getElementById('adm-payments-table-wrap');
  const q = document.getElementById('adm-pay-q').value.trim().toLowerCase();
  const method = document.getElementById('adm-pay-method').value;
  const status = document.getElementById('adm-pay-status').value;

  try {
    const data = await getAdminPayments();
    const allPayments = data.payments || [];
    renderSummary(allPayments);

    let list = [...allPayments];
    if (q) {
      list = list.filter((p) =>
        `${p.order_number} ${p.transaction_ref || ''} ${p.customer_name} ${p.customer_email}`.toLowerCase().includes(q)
      );
    }
    if (method) {
      list = list.filter((p) => p.method === method);
    }
    if (status) {
      list = list.filter((p) => String(p.status).toUpperCase() === status.toUpperCase());
    }

    if (list.length === 0) {
      wrap.innerHTML = '<div class="empty-state" style="border:none;"><h3>No payment transactions match your filters</h3></div>';
      return;
    }

    wrap.innerHTML = `
      <table class="data-table">
        <thead>
          <tr>
            <th>Transaction Reference</th>
            <th>Order #</th>
            <th>Customer</th>
            <th>Method</th>
            <th class="num">Amount</th>
            <th>Status</th>
            <th>Date</th>
            <th class="num">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${list
            .map((p) => {
              const st = String(p.status || 'COD_PENDING').toUpperCase();
              const isCod = p.method === 'COD' || p.method === 'PAY_ON_DELIVERY';
              const isCollectable = isCod && (st === 'COD_PENDING' || st === 'UNPAID');
              return `
              <tr>
                <td>
                  <div class="mono" style="font-size:0.84rem;font-weight:600;">${escapeHtml(p.transaction_ref || '—')}</div>
                </td>
                <td class="mono">${escapeHtml(p.order_number)}</td>
                <td>
                  <div style="font-weight:600;">${escapeHtml(p.customer_name)}</div>
                  <div style="font-size:0.76rem;color:var(--text-muted);">${escapeHtml(p.customer_email)}</div>
                </td>
                <td>
                  <div>${escapeHtml(p.method)}</div>
                  ${p.payment_submethod ? `<div style="font-size:0.75rem;color:var(--text-muted);">${escapeHtml(p.payment_submethod)}</div>` : ''}
                </td>
                <td class="num">${formatINR(p.amount)}</td>
                <td>
                  <span class="status-text status-${formatStatusClass(st)}">${escapeHtml(st)}</span>
                </td>
                <td style="font-size:0.84rem;">${escapeHtml(formatLocalDateTime(p.created_at))}</td>
                <td class="num">
                  ${isCollectable ? `<button type="button" class="btn btn-secondary btn-sm" data-collect-cod="${escapeHtml(p.order_id)}">Mark Collected</button>` : '—'}
                </td>
              </tr>
            `;
            })
            .join('')}
        </tbody>
      </table>
    `;

    wrap.querySelectorAll('[data-collect-cod]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: 'Mark COD / Pay on Delivery Collected?',
          message: 'Confirm that payment has been received from the customer.',
          confirmText: 'Mark Paid',
        });
        if (!ok) return;
        try {
          await markCodOrderCollected(btn.dataset.collectCod);
          showToast('Payment marked as collected.');
          await loadPayments();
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
  const admin = await initAdminPage('Payment Management');
  if (!admin) return;

  const modal = document.getElementById('refund-modal');
  document.getElementById('close-refund-modal')?.addEventListener('click', () => modal.classList.remove('open'));
  document.getElementById('cancel-refund-btn')?.addEventListener('click', () => modal.classList.remove('open'));

  document.getElementById('adm-pay-filter').addEventListener('submit', (e) => {
    e.preventDefault();
    loadPayments();
  });

  await loadPayments();
}

boot();
