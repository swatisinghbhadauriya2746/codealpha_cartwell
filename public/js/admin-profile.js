import { escapeHtml, setSessionUser, showToast } from './api.js';
import { initAdminPage } from './admin-layout.js';
import { updateUserProfile } from './store.js';

async function boot() {
  const admin = await initAdminPage('Administrator Profile');
  if (!admin) return;

  const root = document.getElementById('admin-profile-root');
  root.innerHTML = `
    <div class="admin-grid-2" style="align-items:start;">
      <section class="panel">
        <h2 style="font-family:var(--font-display);font-size:1.1rem;margin:0 0 14px;">Account Details</h2>
        <div id="adm-prof-fb"></div>
        <form id="adm-prof-form">
          <div class="form-group">
            <label class="form-label" for="ap-name">Full Name</label>
            <input type="text" id="ap-name" class="form-control" value="${escapeHtml(admin.full_name)}" required />
          </div>
          <div class="form-group">
            <label class="form-label" for="ap-email">Email Address (Google Account)</label>
            <input type="email" id="ap-email" class="form-control" value="${escapeHtml(admin.email)}" readonly disabled />
          </div>
          <div class="form-group">
            <label class="form-label" for="ap-phone">Phone Number</label>
            <input type="tel" id="ap-phone" class="form-control" value="${escapeHtml(admin.phone || '')}" placeholder="10-digit phone number" />
          </div>
          <button type="submit" class="btn btn-primary btn-sm">Update Profile</button>
        </form>
      </section>

      <section class="panel">
        <h2 style="font-family:var(--font-display);font-size:1.1rem;margin:0 0 14px;">Security &amp; Access</h2>
        <p style="color:var(--text-secondary);font-size:0.92rem;margin:0 0 12px;">
          Administrator authentication is secured via Firebase Authentication with Google Sign-In (<span class="mono">${escapeHtml(admin.email)}</span>).
        </p>
        <p style="color:var(--text-muted);font-size:0.86rem;margin:0;">
          No local store passwords are stored. Two-factor authentication and session revocation are managed directly through your Google Account security settings.
        </p>
      </section>
    </div>
  `;

  document.getElementById('adm-prof-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fb = document.getElementById('adm-prof-fb');
    fb.innerHTML = '';
    try {
      const updated = await updateUserProfile(
        document.getElementById('ap-name').value.trim(),
        document.getElementById('ap-phone').value.trim()
      );
      setSessionUser(updated);
      fb.innerHTML = '<div class="alert alert-success">Administrator profile updated.</div>';
      showToast('Admin profile updated.');
    } catch (err) {
      fb.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
    }
  });
}

boot();
