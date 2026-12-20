import { escapeHtml, setSessionUser, showToast } from './api.js';
import { initStorefrontPage } from './layout.js';
import {
  registerWithEmailAccount,
  sendPasswordResetAccount,
  signInWithEmailAccount,
  signInWithGoogleAccount,
} from './store.js';

function getSafeRedirect(user = null) {
  const raw = new URLSearchParams(window.location.search).get('redirect');
  if (
    raw &&
    raw.startsWith('/') &&
    !raw.startsWith('//') &&
    raw !== '/login.html' &&
    raw !== '/register.html'
  ) {
    return raw;
  }
  if (user && user.role === 'admin') {
    return '/admin/dashboard.html';
  }
  return '/index.html';
}

function preserveRedirectLinks() {
  const raw = new URLSearchParams(window.location.search).get('redirect');
  if (!raw) return;
  const suffix = `?redirect=${encodeURIComponent(raw)}`;
  const regLink = document.getElementById('switch-to-register');
  if (regLink) regLink.href = `/register.html${suffix}`;
  const loginLink = document.getElementById('switch-to-login');
  if (loginLink) loginLink.href = `/login.html${suffix}`;
}

function bindPasswordToggles() {
  document.querySelectorAll('[data-toggle-password]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.togglePassword;
      const input = document.getElementById(targetId);
      if (!input) return;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.textContent = show ? 'Hide' : 'Show';
      btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    });
  });
}

async function boot() {
  let existingUser = null;
  try {
    existingUser = await initStorefrontPage();
  } catch {
    existingUser = null;
  }

  const googleBtn = document.getElementById('google-signin-btn');
  const loginForm = document.getElementById('login-email-form');
  const registerForm = document.getElementById('register-email-form');
  const forgotForm = document.getElementById('forgot-password-form');

  if (existingUser && (googleBtn || loginForm || registerForm)) {
    window.location.href = getSafeRedirect(existingUser);
    return;
  }

  preserveRedirectLinks();
  bindPasswordToggles();

  const feedbackEl = document.getElementById('auth-feedback');
  const getFirebaseProvidersUrl = () => {
    try {
      const cfg = JSON.parse(sessionStorage.getItem('cartwell_fb_cfg_v1') || '{}');
      if (cfg?.projectId) {
        return `https://console.firebase.google.com/project/${encodeURIComponent(cfg.projectId)}/authentication/providers`;
      }
    } catch {
      // ignore storage errors
    }
    return 'https://console.firebase.google.com/project/gen-lang-client-0703586965/authentication/providers';
  };
  const showError = (errOrMsg) => {
    if (!feedbackEl) return;
    const code = typeof errOrMsg === 'object' ? errOrMsg?.code : '';
    const msg = typeof errOrMsg === 'object' ? errOrMsg?.message || 'Unable to complete sign-in.' : String(errOrMsg);
    if (code === 'auth/operation-not-allowed') {
      const url = getFirebaseProvidersUrl();
      feedbackEl.innerHTML = `
        <div class="alert alert-error" style="margin-bottom:16px;text-align:left;">
          <strong>Email/Password provider is disabled in Firebase Console.</strong><br />
          <span style="display:block;margin-top:6px;font-size:0.86rem;">
            1. Open <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline;font-weight:600;">Firebase Authentication &rarr; Sign-in method</a><br />
            2. Click <strong>Add new provider &rarr; Email/Password</strong>, toggle <strong>Enable</strong>, and click <strong>Save</strong>.<br />
            3. Or click <strong>Continue with Google</strong> below right now.
          </span>
        </div>
      `;
      return;
    }
    feedbackEl.innerHTML = `<div class="alert alert-error" style="margin-bottom:16px;">${escapeHtml(msg)}</div>`;
  };
  const clearFeedback = () => {
    if (feedbackEl) feedbackEl.innerHTML = '';
  };

  loginForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearFeedback();
    const email = document.getElementById('login-email')?.value || '';
    const password = document.getElementById('login-password')?.value || '';
    const submitBtn = document.getElementById('email-signin-btn');
    const original = submitBtn?.textContent || 'Sign In with Email';
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Signing in...';
    }
    try {
      const user = await signInWithEmailAccount(email, password);
      setSessionUser(user);
      if (user.email_verified === false) {
        showToast('Please verify your email address to unlock all store features.');
        window.location.href = `/verify-email.html?email=${encodeURIComponent(user.email)}&redirect=${encodeURIComponent(getSafeRedirect(user))}`;
        return;
      }
      showToast('Signed in successfully.');
      window.location.href = getSafeRedirect(user);
    } catch (err) {
      showError(err);
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = original;
      }
    }
  });

  registerForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearFeedback();
    const fullName = document.getElementById('register-name')?.value || '';
    const email = document.getElementById('register-email')?.value || '';
    const password = document.getElementById('register-password')?.value || '';
    const confirmPassword = document.getElementById('register-confirm-password')?.value || '';
    if (password !== confirmPassword) {
      showError('Passwords do not match.');
      return;
    }

    const submitBtn = document.getElementById('email-register-btn');
    const original = submitBtn?.textContent || 'Create Account with Email';
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Creating account...';
    }
    try {
      const user = await registerWithEmailAccount(fullName, email, password);
      setSessionUser(user);
      if (user.email_verified === false) {
        showToast('Account created! Please check your email inbox to verify your address.');
        window.location.href = `/verify-email.html?email=${encodeURIComponent(user.email)}&redirect=${encodeURIComponent(getSafeRedirect(user))}`;
        return;
      }
      showToast('Account created successfully.');
      window.location.href = getSafeRedirect(user);
    } catch (err) {
      showError(err);
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = original;
      }
    }
  });

  forgotForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearFeedback();
    const email = document.getElementById('forgot-email')?.value || '';
    const submitBtn = document.getElementById('forgot-submit-btn');
    const original = submitBtn?.textContent || 'Send Reset Link';
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Sending link...';
    }
    try {
      await sendPasswordResetAccount(email);
      if (feedbackEl) {
        feedbackEl.innerHTML = `<div class="alert alert-success" style="margin-bottom:16px;">Password reset instructions sent to <strong>${escapeHtml(email.trim())}</strong>. Check your inbox or spam folder.</div>`;
      }
      showToast('Password reset email sent.');
    } catch (err) {
      showError(err.message || 'Could not send password reset email.');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = original;
      }
    }
  });

  googleBtn?.addEventListener('click', async () => {
    clearFeedback();
    const labelSpan = googleBtn.querySelector('span');
    const original = labelSpan ? labelSpan.textContent : googleBtn.textContent;
    googleBtn.disabled = true;
    if (labelSpan) labelSpan.textContent = 'Connecting to Google...';
    else googleBtn.textContent = 'Connecting to Google...';
    try {
      const user = await signInWithGoogleAccount();
      setSessionUser(user);
      showToast('Signed in successfully.');
      window.location.href = getSafeRedirect(user);
    } catch (err) {
      showError(err.message || 'Sign-in cancelled or failed.');
      googleBtn.disabled = false;
      if (labelSpan) labelSpan.textContent = original;
      else googleBtn.textContent = original;
    }
  });
}

boot();
