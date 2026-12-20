import { confirmDialog, escapeHtml, formatINR, getEmailAppProvider, setSessionUser, showToast } from './api.js';
import { initStorefrontPage } from './layout.js';
import {
  deleteUserAddress,
  getMyOrders,
  getUserProfileBundle,
  refreshEmailVerificationStatus,
  resendVerificationEmailAccount,
  saveUserAddress,
  signOutAccount,
  updateUserProfile,
} from './store.js';

async function loadProfileView() {
  const root = document.getElementById('profile-root');
  if (!root) return;

  try {
    const [profileData, ordersData] = await Promise.all([getUserProfileBundle(), getMyOrders()]);
    const u = profileData.user;
    const addresses = profileData.addresses || [];
    const allOrders = ordersData.orders || [];
    const orders = allOrders.slice(0, 5);
    const totalSpent = allOrders
      .filter((o) => o.status !== 'Cancelled')
      .reduce((s, o) => s + Number(o.total_amount || 0), 0);

    root.innerHTML = `
      <div class="two-col-summary">
        <div style="display:flex;flex-direction:column;gap:24px;">
          <section class="panel">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
              <h2 style="font-family:var(--font-display);font-size:1.1rem;margin:0;">Personal Information</h2>
              <a href="/edit-profile.html" class="btn btn-secondary btn-sm">Edit</a>
            </div>
            <div class="form-row-3">
              <div>
                <div style="font-size:0.8rem;color:var(--text-muted);">Full Name</div>
                <div style="font-weight:600;">${escapeHtml(u.full_name)}</div>
              </div>
              <div>
                <div style="font-size:0.8rem;color:var(--text-muted);">Email Address</div>
                <div style="font-weight:600;">${escapeHtml(u.email)}</div>
              </div>
              <div>
                <div style="font-size:0.8rem;color:var(--text-muted);">Phone Number</div>
                <div class="mono" style="font-weight:600;">${escapeHtml(u.phone || 'Not set')}</div>
              </div>
            </div>
          </section>

          <section class="panel">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
              <h2 style="font-family:var(--font-display);font-size:1.1rem;margin:0;">Saved Delivery Addresses</h2>
            </div>

            <div id="addresses-list" style="display:flex;flex-direction:column;gap:12px;margin-bottom:20px;">
              ${
                addresses.length === 0
                  ? '<p style="color:var(--text-muted);margin:0;">No saved delivery addresses yet.</p>'
                  : addresses
                      .map(
                        (a) => `
                  <div style="padding:14px;border:1px solid ${a.is_default ? 'var(--accent)' : 'var(--border-color)'};border-radius:var(--radius-sm);display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;">
                    <div style="font-size:0.9rem;">
                      <strong>${escapeHtml(a.label)}</strong> ${a.is_default ? '<span style="color:var(--accent);font-size:0.8rem;">&middot; Default</span>' : ''}<br />
                      ${escapeHtml(a.full_name)} &middot; <span class="mono">${escapeHtml(a.phone)}</span><br />
                      ${escapeHtml(a.address_line)}, ${escapeHtml(a.city)}, ${escapeHtml(a.state)} &ndash; <span class="mono">${escapeHtml(a.pin_code)}</span>
                    </div>
                    <div style="display:flex;gap:8px;align-items:center;">
                      <button type="button" class="btn btn-ghost btn-sm" style="color:var(--danger);" data-del-addr="${escapeHtml(a.id)}">Delete</button>
                    </div>
                  </div>
                `
                      )
                      .join('')
              }
            </div>

            <details>
              <summary style="cursor:pointer;font-family:var(--font-display);font-weight:600;color:var(--accent);margin-bottom:12px;">+ Add New Delivery Address</summary>
              <form id="add-address-form" style="padding-top:12px;border-top:1px solid var(--border-color);">
                <div class="form-row-3">
                  <div class="form-group">
                    <label class="form-label" for="addr-label">Label</label>
                    <input type="text" id="addr-label" class="form-control" value="Home" required />
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="addr-name">Recipient Name</label>
                    <input type="text" id="addr-name" class="form-control" value="${escapeHtml(u.full_name)}" required />
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="addr-phone">Phone</label>
                    <input type="tel" id="addr-phone" class="form-control" value="${escapeHtml(u.phone || '')}" required />
                  </div>
                </div>
                <div class="form-group">
                  <label class="form-label" for="addr-line">Street Address</label>
                  <input type="text" id="addr-line" class="form-control" required placeholder="House/Flat, Street, Locality" />
                </div>
                <div class="form-row-3">
                  <div class="form-group">
                    <label class="form-label" for="addr-city">City</label>
                    <input type="text" id="addr-city" class="form-control" required />
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="addr-state">State</label>
                    <input type="text" id="addr-state" class="form-control" required />
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="addr-pin">PIN Code</label>
                    <input type="text" id="addr-pin" class="form-control mono" required />
                  </div>
                </div>
                <button type="submit" class="btn btn-primary btn-sm">Save Address</button>
              </form>
            </details>
          </section>
        </div>

        <div style="display:flex;flex-direction:column;gap:24px;">
          <section class="panel">
            <h2 style="font-family:var(--font-display);font-size:1.1rem;margin:0 0 14px;">Account Overview</h2>
            <div class="summary-row"><span>Total Orders</span><strong class="mono">${allOrders.length}</strong></div>
            <div class="summary-row"><span>Total Spent</span><strong class="mono">${formatINR(totalSpent)}</strong></div>
            <div class="summary-row"><span>Member Since</span><span>${escapeHtml(new Date(u.created_at).toLocaleDateString())}</span></div>
          </section>

          <section class="panel">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
              <h2 style="font-family:var(--font-display);font-size:1.1rem;margin:0;">Recent Orders</h2>
              <a href="/my-orders.html" style="font-size:0.86rem;color:var(--accent);">View All</a>
            </div>
            ${
              orders.length === 0
                ? '<p style="color:var(--text-muted);margin:0;">No orders placed yet.</p>'
                : orders
                    .map(
                      (o) => `
                  <a href="/order-details.html?id=${encodeURIComponent(o.order_number)}" style="display:flex;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--border-color);font-size:0.88rem;">
                    <div>
                      <strong class="mono">${escapeHtml(o.order_number)}</strong><br />
                      <span class="status-text status-${escapeHtml(o.status)}">${escapeHtml(o.status)}</span>
                    </div>
                    <strong class="mono">${formatINR(o.total_amount)}</strong>
                  </a>
                `
                    )
                    .join('')
            }
          </section>
        </div>
      </div>
    `;

    const addAddrForm = document.getElementById('add-address-form');
    addAddrForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const submitBtn = addAddrForm.querySelector('button[type="submit"]');
      if (submitBtn?.disabled) return;
      if (submitBtn) submitBtn.disabled = true;
      try {
        await saveUserAddress({
          label: document.getElementById('addr-label').value.trim(),
          full_name: document.getElementById('addr-name').value.trim(),
          phone: document.getElementById('addr-phone').value.trim(),
          address_line: document.getElementById('addr-line').value.trim(),
          city: document.getElementById('addr-city').value.trim(),
          state: document.getElementById('addr-state').value.trim(),
          pin_code: document.getElementById('addr-pin').value.trim(),
          is_default: addresses.length === 0,
        });
        showToast('Address saved.');
        await loadProfileView();
      } catch (err) {
        if (submitBtn) submitBtn.disabled = false;
        showToast(err.message, 'error');
      }
    });

    root.querySelectorAll('[data-del-addr]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (btn.disabled) return;
        const ok = await confirmDialog({
          title: 'Delete saved address?',
          message: 'This address will be removed from your profile.',
          confirmText: 'Delete',
          danger: true,
        });
        if (!ok) return;
        btn.disabled = true;
        try {
          await deleteUserAddress(btn.dataset.delAddr);
          showToast('Address deleted.');
          await loadProfileView();
        } catch (err) {
          btn.disabled = false;
          showToast(err.message, 'error');
        }
      });
    });
  } catch (err) {
    root.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
  }
}

async function loadEditProfileView() {
  const root = document.getElementById('edit-profile-root');
  if (!root) return;

  try {
    const data = await getUserProfileBundle();
    const u = data.user;

    root.innerHTML = `
      <div class="form-row-2" style="align-items:start;">
        <section class="panel">
          <h2 style="font-family:var(--font-display);font-size:1.15rem;margin:0 0 16px;">Update Account Details</h2>
          <div id="edit-info-feedback"></div>
          <form id="edit-info-form">
            <div class="form-group">
              <label class="form-label" for="ep-name">Full Name</label>
              <input type="text" id="ep-name" class="form-control" value="${escapeHtml(u.full_name)}" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="ep-email">Google Account Email</label>
              <input type="email" id="ep-email" class="form-control" value="${escapeHtml(u.email)}" disabled />
            </div>
            <div class="form-group">
              <label class="form-label" for="ep-phone">Phone Number</label>
              <input type="tel" id="ep-phone" class="form-control" value="${escapeHtml(u.phone || '')}" placeholder="10-digit mobile number" />
            </div>
            <button type="submit" class="btn btn-primary">Save Changes</button>
          </form>
        </section>

        <section class="panel">
          <h2 style="font-family:var(--font-display);font-size:1.15rem;margin:0 0 12px;">Account Security</h2>
          <p style="color:var(--text-secondary);font-size:0.92rem;margin:0;">
            Your Cartwell account is secured via Firebase Authentication (Email &amp; Password or Google Sign-In). You can reset an email password anytime from <a href="/forgot-password.html" style="color:var(--accent);font-weight:500;">Forgot Password</a>.
          </p>
        </section>
      </div>
    `;

    const editInfoForm = document.getElementById('edit-info-form');
    editInfoForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = editInfoForm.querySelector('button[type="submit"]');
      if (btn?.disabled) return;
      if (btn) btn.disabled = true;
      const fb = document.getElementById('edit-info-feedback');
      fb.innerHTML = '';
      try {
        const updated = await updateUserProfile(
          document.getElementById('ep-name').value.trim(),
          document.getElementById('ep-phone').value.trim()
        );
        setSessionUser(updated);
        fb.innerHTML = `<div class="alert alert-success">Profile updated successfully.</div>`;
        showToast('Profile updated.');
      } catch (err) {
        fb.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
      } finally {
        if (btn) btn.disabled = false;
      }
    });
  } catch (err) {
    root.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
  }
}

async function boot() {
  const user = await initStorefrontPage();
  if (!user) {
    window.location.href = `/login.html?redirect=${encodeURIComponent(window.location.pathname)}`;
    return;
  }

  const profileLogoutBtn = document.getElementById('profile-logout-btn');
  profileLogoutBtn?.addEventListener('click', async () => {
    if (profileLogoutBtn.disabled) return;
    profileLogoutBtn.disabled = true;
    try {
      await signOutAccount();
      setSessionUser(null);
      window.location.href = '/index.html';
    } catch (err) {
      profileLogoutBtn.disabled = false;
      showToast(err.message, 'error');
    }
  });

  if (user.email_verified === false) {
    const target = document.getElementById('profile-root') || document.getElementById('edit-profile-root');
    if (target) {
      const provider = getEmailAppProvider(user.email);
      target.innerHTML = `
        <div class="panel" style="max-width:620px;">
          <h2 style="font-family:var(--font-display);font-size:1.2rem;margin:0 0 8px;">Verify Your Email Address</h2>
          <p style="color:var(--text-secondary);margin:0 0 16px;">
            We sent a verification link to <strong>${escapeHtml(user.email)}</strong>. Please verify your email address to unlock saved addresses, orders, and profile editing.
          </p>
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <a href="${escapeHtml(provider.webUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm">
              ${escapeHtml(provider.buttonLabel)}
            </a>
            <a href="/verify-email.html?email=${encodeURIComponent(user.email)}&redirect=/profile.html" class="btn btn-secondary btn-sm">
              Open Verification Page
            </a>
            <button type="button" id="refresh-verify-btn" class="btn btn-secondary btn-sm">I&rsquo;ve Verified &mdash; Refresh</button>
            <button type="button" id="resend-verify-btn" class="btn btn-ghost btn-sm">Resend Link</button>
          </div>
        </div>
      `;
      document.getElementById('resend-verify-btn')?.addEventListener('click', async (e) => {
        const b = e.currentTarget;
        b.disabled = true;
        try {
          await resendVerificationEmailAccount();
          showToast('Verification email sent. Check your inbox.');
        } catch (err) {
          showToast(err.message, 'error');
        } finally {
          b.disabled = false;
        }
      });
      document.getElementById('refresh-verify-btn')?.addEventListener('click', async () => {
        const refreshed = await refreshEmailVerificationStatus();
        if (refreshed?.email_verified) {
          setSessionUser(refreshed);
          showToast('Email verified!');
          window.location.reload();
        } else {
          showToast('Email is not verified yet. Please click the link in your inbox.', 'error');
        }
      });
    }
    return;
  }

  await Promise.all([loadProfileView(), loadEditProfileView()]);
}

boot();
