import { escapeHtml, getSessionUser, setSessionUser, showToast } from './api.js';
import { signInWithEmailAccount, signInWithGoogleAccount, signOutAccount } from './store.js';

async function boot() {
  const panel = document.getElementById('admin-auth-panel');

  try {
    const existing = await getSessionUser(true);
    if (existing && existing.role === 'admin') {
      window.location.href = '/admin/dashboard.html';
      return;
    }

    panel.innerHTML = `
      <h1 style="font-family:var(--font-display);font-size:1.35rem;margin:0 0 6px;">Administrator Sign In</h1>
      <p style="color:var(--text-muted);font-size:0.9rem;margin:0 0 20px;">Sign in with your authorized administrator email or Google account.</p>
      <div id="admin-login-feedback"></div>
      ${
        existing && existing.role !== 'admin'
          ? `<div class="alert alert-error" style="margin-bottom:16px;">Signed in as <strong>${escapeHtml(existing.email)}</strong>, which does not have administrator permissions.</div>`
          : ''
      }
      <form id="admin-email-form" novalidate>
        <div class="form-group">
          <label class="form-label" for="admin-email">Admin Email</label>
          <input type="email" id="admin-email" class="form-control" placeholder="admin@example.com" autocomplete="email" required />
        </div>
        <div class="form-group">
          <label class="form-label" for="admin-password">Password</label>
          <input type="password" id="admin-password" class="form-control" placeholder="Enter password" autocomplete="current-password" required />
        </div>
        <button type="submit" id="admin-email-btn" class="btn btn-primary btn-block">Sign In with Email</button>
      </form>
      <div class="auth-divider"><span>or</span></div>
      <button type="button" id="admin-google-btn" class="btn btn-google btn-block">Sign In with Google</button>
    `;

    const fb = document.getElementById('admin-login-feedback');
    const handleSignedInAdmin = async (user, failMsg) => {
      setSessionUser(user);
      if (user.role !== 'admin') {
        await signOutAccount();
        setSessionUser(null);
        throw new Error(failMsg);
      }
      showToast('Signed in to Admin Console.');
      window.location.href = '/admin/dashboard.html';
    };

    const emailForm = document.getElementById('admin-email-form');
    const emailBtn = document.getElementById('admin-email-btn');
    emailForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      fb.innerHTML = '';
      const email = document.getElementById('admin-email')?.value || '';
      const password = document.getElementById('admin-password')?.value || '';
      const original = emailBtn.textContent;
      emailBtn.disabled = true;
      emailBtn.textContent = 'Verifying Admin Account...';
      try {
        const user = await signInWithEmailAccount(email, password);
        await handleSignedInAdmin(user, 'This email account is not authorized as an administrator.');
      } catch (err) {
        fb.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
        emailBtn.disabled = false;
        emailBtn.textContent = original;
      }
    });

    const btn = document.getElementById('admin-google-btn');
    btn?.addEventListener('click', async () => {
      fb.innerHTML = '';
      const original = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'Verifying Google Account...';
      try {
        const user = await signInWithGoogleAccount();
        await handleSignedInAdmin(user, 'This Google account is not authorized as an administrator.');
      } catch (err) {
        fb.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
        btn.disabled = false;
        btn.textContent = original;
      }
    });
  } catch (err) {
    panel.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
  }
}

boot();
