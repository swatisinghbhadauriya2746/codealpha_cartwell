import { escapeHtml, formatINR } from './api.js';
import { initAdminPage } from './admin-layout.js';
import { getAdminReportsData } from './store.js';

async function boot() {
  const admin = await initAdminPage('Sales & Revenue Reports');
  if (!admin) return;

  const root = document.getElementById('reports-root');
  try {
    const data = await getAdminReportsData();
    const t = data.totals;
    const daily = data.daily_sales || [];
    const monthly = data.monthly_sales || [];
    const maxDaily = Math.max(1, ...daily.map((d) => Number(d.revenue || 0)));

    root.innerHTML = `
      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">Total Sales Revenue</div>
          <div class="kpi-value">${formatINR(t.total_sales)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Active / Completed Orders</div>
          <div class="kpi-value">${t.active_orders} <span style="font-size:0.85rem;color:var(--text-muted);font-weight:500;">/ ${t.total_orders}</span></div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Average Order Value</div>
          <div class="kpi-value">${formatINR(t.avg_order_value)}</div>
        </div>
      </div>

      <div class="admin-grid-2">
        <section class="panel">
          <h2 style="font-family:var(--font-display);font-size:1.05rem;margin:0 0 12px;">Daily Revenue (Last 14 Days)</h2>
          ${
            daily.length === 0
              ? '<p style="color:var(--text-muted);">No non-cancelled orders in the last 14 days.</p>'
              : `
            <div class="bar-chart">
              ${daily
                .map((d) => {
                  const pct = Math.max(6, Math.round((Number(d.revenue) / maxDaily) * 100));
                  return `
                  <div class="bar-col">
                    <span class="bar-amount">${formatINR(d.revenue)}</span>
                    <div class="bar-fill" style="height:${pct}%;"></div>
                    <span class="bar-label mono">${escapeHtml(d.date.slice(5))}</span>
                  </div>
                `;
                })
                .join('')}
            </div>
          `
          }
        </section>

        <section class="panel">
          <h2 style="font-family:var(--font-display);font-size:1.05rem;margin:0 0 12px;">Order Status Breakdown</h2>
          ${
            data.status_breakdown.length === 0
              ? '<p style="color:var(--text-muted);">No orders recorded yet.</p>'
              : `
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>Status</th><th class="num">Orders</th><th class="num">Amount</th></tr></thead>
                <tbody>
                  ${data.status_breakdown
                    .map(
                      (s) => `
                    <tr>
                      <td><span class="status-text status-${escapeHtml(s.status)}">${escapeHtml(s.status)}</span></td>
                      <td class="num">${s.count}</td>
                      <td class="num">${formatINR(s.amount)}</td>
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
          <h2 style="font-family:var(--font-display);font-size:1.05rem;margin:0 0 12px;">Monthly Sales Summary</h2>
          ${
            monthly.length === 0
              ? '<p style="color:var(--text-muted);">No monthly sales records yet.</p>'
              : `
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>Month</th><th class="num">Orders</th><th class="num">Revenue</th></tr></thead>
                <tbody>
                  ${monthly
                    .map(
                      (m) => `
                    <tr>
                      <td class="mono">${escapeHtml(m.month)}</td>
                      <td class="num">${m.orders}</td>
                      <td class="num">${formatINR(m.revenue)}</td>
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
          <h2 style="font-family:var(--font-display);font-size:1.05rem;margin:0 0 12px;">Revenue by Category</h2>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Category</th><th class="num">Products</th><th class="num">Catalog Value</th></tr></thead>
              <tbody>
                ${data.category_sales
                  .map(
                    (c) => `
                  <tr>
                    <td>${escapeHtml(c.category_name)}</td>
                    <td class="num">${c.units_sold}</td>
                    <td class="num">${formatINR(c.revenue)}</td>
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
        <h2 style="font-family:var(--font-display);font-size:1.05rem;margin:0 0 12px;">Best-Selling Products</h2>
        ${
          data.best_sellers.length === 0
            ? '<p style="color:var(--text-muted);">No product sales recorded yet.</p>'
            : `
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Product</th><th>SKU</th><th>Category</th><th class="num">Units Sold</th><th class="num">Revenue</th></tr></thead>
              <tbody>
                ${data.best_sellers
                  .map(
                    (p) => `
                  <tr>
                    <td><strong>${escapeHtml(p.product_name)}</strong></td>
                    <td class="mono">${escapeHtml(p.sku || '-')}</td>
                    <td>${escapeHtml(p.category_name || '-')}</td>
                    <td class="num">${p.units_sold}</td>
                    <td class="num">${formatINR(p.revenue)}</td>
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
