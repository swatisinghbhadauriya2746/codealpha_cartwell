import { escapeHtml, formatINR } from './api.js';
import { initAdminPage } from './admin-layout.js';
import { getAdminDashboardData } from './store.js';

async function boot() {
  const admin = await initAdminPage('Dashboard Overview');
  if (!admin) return;

  const root = document.getElementById('dashboard-root');
  try {
    const data = await getAdminDashboardData();
    const s = data.stats;
    const sales = data.daily_sales || [];
    const maxRev = Math.max(1, ...sales.map((d) => Number(d.revenue || 0)));

    root.innerHTML = `
      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">Total Revenue</div>
          <div class="kpi-value">${formatINR(s.total_revenue)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Total Orders</div>
          <div class="kpi-value">${s.total_orders}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Pending Orders</div>
          <div class="kpi-value" style="color:var(--warning);">${s.pending_orders}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Total Customers</div>
          <div class="kpi-value">${s.total_customers}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Active Products</div>
          <div class="kpi-value">${s.total_products}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Low Stock Alerts (&le; 10)</div>
          <div class="kpi-value" style="color:${s.low_stock_products > 0 ? 'var(--danger)' : 'var(--success)'};">${s.low_stock_products}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Online Collected</div>
          <div class="kpi-value" style="color:var(--success);">${formatINR(s.online_collected || 0)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">COD Pending Collection</div>
          <div class="kpi-value" style="color:var(--warning);">${formatINR(s.cod_pending || 0)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Refunded Total</div>
          <div class="kpi-value">${formatINR(s.total_refunded || 0)}</div>
        </div>
      </div>

      <div class="admin-grid-2">
        <section class="panel">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
            <h2 style="font-family:var(--font-display);font-size:1.05rem;margin:0;">7-Day Sales Overview</h2>
            <a href="/admin/reports.html" style="font-size:0.86rem;color:var(--accent);">Full Reports</a>
          </div>
          ${
            sales.length === 0
              ? '<p style="color:var(--text-muted);margin:24px 0;">No completed order revenue recorded in the last 7 days.</p>'
              : `
            <div class="bar-chart">
              ${sales
                .map((d) => {
                  const pct = Math.max(6, Math.round((Number(d.revenue) / maxRev) * 100));
                  return `
                  <div class="bar-col">
                    <span class="bar-amount">${formatINR(d.revenue)}</span>
                    <div class="bar-fill" style="height:${pct}%;"></div>
                    <span class="bar-label mono">${escapeHtml(d.day.slice(5))}</span>
                  </div>
                `;
                })
                .join('')}
            </div>
          `
          }
        </section>

        <section class="panel">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
            <h2 style="font-family:var(--font-display);font-size:1.05rem;margin:0;">Inventory Alerts</h2>
            <a href="/admin/inventory.html" style="font-size:0.86rem;color:var(--accent);">Manage Stock</a>
          </div>
          ${
            data.inventory_alerts.length === 0
              ? '<p style="color:var(--text-muted);">All active products are well stocked.</p>'
              : `
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>Product</th><th>SKU</th><th class="num">Stock</th></tr></thead>
                <tbody>
                  ${data.inventory_alerts
                    .map(
                      (p) => `
                    <tr>
                      <td>${escapeHtml(p.name)}</td>
                      <td class="mono">${escapeHtml(p.sku)}</td>
                      <td class="num" style="color:${p.stock_quantity === 0 ? 'var(--danger)' : 'var(--warning)'};font-weight:700;">${p.stock_quantity}</td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
          `
          }
        </section>
      </div>

      <div class="admin-grid-2">
        <section class="panel">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
            <h2 style="font-family:var(--font-display);font-size:1.05rem;margin:0;">Recent Orders</h2>
            <a href="/admin/orders.html" style="font-size:0.86rem;color:var(--accent);">All Orders</a>
          </div>
          ${
            data.recent_orders.length === 0
              ? '<p style="color:var(--text-muted);">No orders placed yet.</p>'
              : `
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>Order</th><th>Customer</th><th>Status</th><th class="num">Total</th></tr></thead>
                <tbody>
                  ${data.recent_orders
                    .map(
                      (o) => `
                    <tr>
                      <td class="mono">${escapeHtml(o.order_number)}</td>
                      <td>${escapeHtml(o.customer_name)}</td>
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
        </section>

        <section class="panel">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
            <h2 style="font-family:var(--font-display);font-size:1.05rem;margin:0;">Popular Products</h2>
            <a href="/admin/products.html" style="font-size:0.86rem;color:var(--accent);">All Products</a>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Product</th><th class="num">Sold</th><th class="num">Stock</th></tr></thead>
              <tbody>
                ${data.popular_products
                  .map(
                    (p) => `
                  <tr>
                    <td>${escapeHtml(p.name)}</td>
                    <td class="num">${p.units_sold}</td>
                    <td class="num">${p.stock_quantity}</td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section class="panel">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <h2 style="font-family:var(--font-display);font-size:1.05rem;margin:0;">Recent Customers</h2>
          <a href="/admin/customers.html" style="font-size:0.86rem;color:var(--accent);">All Customers</a>
        </div>
        ${
          data.recent_customers.length === 0
            ? '<p style="color:var(--text-muted);">No registered customers yet.</p>'
            : `
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Status</th></tr></thead>
              <tbody>
                ${data.recent_customers
                  .map(
                    (c) => `
                  <tr>
                    <td>${escapeHtml(c.full_name)}</td>
                    <td>${escapeHtml(c.email)}</td>
                    <td class="mono">${escapeHtml(c.phone || '—')}</td>
                    <td style="color:${c.is_active ? 'var(--success)' : 'var(--danger)'};font-weight:600;">${c.is_active ? 'Active' : 'Inactive'}</td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        `
        }
      </section>
    `;
  } catch (err) {
    root.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
  }
}

boot();
