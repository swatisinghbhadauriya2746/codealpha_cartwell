import { escapeHtml, getSessionUser, setSessionUser, showToast } from './api.js';
import { signOutAccount } from './store.js';

const NAV_ITEMS = [
  { href: '/admin/dashboard.html', label: 'Dashboard' },
  { href: '/admin/products.html', label: 'Products' },
  { href: '/admin/add-product.html', label: 'Add Product' },
  { href: '/admin/categories.html', label: 'Categories' },
  { href: '/admin/orders.html', label: 'Orders' },
  { href: '/admin/payments.html', label: 'Payments' },
  { href: '/admin/customers.html', label: 'Customers' },
  { href: '/admin/inventory.html', label: 'Inventory' },
  { href: '/admin/reports.html', label: 'Sales Reports' },
  { href: '/admin/profile.html', label: 'Admin Profile' },
];

export async function initAdminPage(pageTitle) {
  const user = await getSessionUser();
  if (!user || user.role !== 'admin') {
    window.location.href = '/admin/login.html';
    return null;
  }

  const sidebar = document.getElementById('admin-sidebar');
  const topbar = document.getElementById('admin-topbar');
  const path = window.location.pathname;

  if (sidebar) {
    sidebar.className = 'admin-sidebar';
    sidebar.innerHTML = `
      <div class="admin-brand">
        <a href="/admin/dashboard.html" class="brand-wordmark">Cart<span>well</span></a>
        <span class="admin-brand-sub">Admin Console</span>
      </div>
      <nav class="admin-nav" aria-label="Admin Navigation">
        ${NAV_ITEMS.map(
          (item) =>
            `<a href="${item.href}" class="admin-nav-link ${path === item.href ? 'active' : ''}">${escapeHtml(item.label)}</a>`
        ).join('')}
      </nav>
      <div style="border-top:1px solid var(--border-color);padding-top:12px;margin-top:12px;display:flex;flex-direction:column;gap:6px;">
        <a href="/index.html" class="admin-nav-link">View Storefront</a>
        <button type="button" id="admin-logout-btn" class="admin-nav-link" style="border:none;background:none;text-align:left;color:var(--danger);">Sign Out</button>
      </div>
    `;
  }

  if (topbar) {
    const isDark = document.documentElement.classList.contains('dark');
    topbar.className = 'admin-topbar';
    topbar.innerHTML = `
      <div style="display:flex;align-items:center;gap:12px;">
        <button type="button" class="icon-btn admin-sidebar-toggle" id="admin-menu-toggle" aria-label="Toggle admin menu">Menu</button>
        <h1 class="admin-topbar-title">${escapeHtml(pageTitle)}</h1>
      </div>
      <div style="display:flex;align-items:center;gap:10px;">
        <button type="button" class="icon-btn" id="admin-theme-toggle" title="Toggle Light/Dark theme">
          <span>${isDark ? 'Light' : 'Dark'}</span>
        </button>
        <a href="/admin/profile.html" class="icon-btn">${escapeHtml(user.full_name.split(' ')[0])}</a>
      </div>
    `;
  }

  document.getElementById('admin-menu-toggle')?.addEventListener('click', () => {
    sidebar?.classList.toggle('open');
  });

  document.getElementById('admin-theme-toggle')?.addEventListener('click', (e) => {
    const nextDark = !document.documentElement.classList.contains('dark');
    document.documentElement.classList.toggle('dark', nextDark);
    try {
      localStorage.setItem('shopease_theme', nextDark ? 'dark' : 'light');
    } catch {
      // Ignore
    }
    e.currentTarget.querySelector('span').textContent = nextDark ? 'Light' : 'Dark';
  });

  document.getElementById('admin-logout-btn')?.addEventListener('click', async () => {
    try {
      await signOutAccount();
      setSessionUser(null);
      showToast('Signed out of Admin Console.');
      window.location.href = '/admin/login.html';
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  return user;
}
