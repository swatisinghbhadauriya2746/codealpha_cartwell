import {
  escapeHtml,
  getEmailAppProvider,
  setSessionUser,
  showToast,
} from './api.js';
import { initStorefrontPage } from './layout.js';
import {
  getCurrentUser,
  refreshEmailVerificationStatus,
  resendVerificationEmailAccount,
  signOutAccount,
  syncGuestCartToUser,
  verifyEmailWithActionCode,
} from './store.js';

let pollTimer = null;
let resendCooldownTimer = null;
let resendCooldownRemaining = 0;
let isChecking = false;

function getSafeRedirect() {
  const raw = new URLSearchParams(window.location.search).get('redirect');
  if (
    raw &&
    raw.startsWith('/') &&
    !raw.startsWith('//') &&
    raw !== '/verify-email.html' &&
    raw !== '/login.html' &&
    raw !== '/register.html'
  ) {
    return raw;
  }
  return '/index.html';
}

function getMailSvg() {
  return `<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>`;
}

function getCheckSvg() {
  return `<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>`;
}

function getExternalSvg() {
  return `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>`;
}

function renderVerifiedCelebration(card, user, redirectUrl) {
  if (pollTimer) clearInterval(pollTimer);
  if (resendCooldownTimer) clearInterval(resendCooldownTimer);

  card.innerHTML = `
    <div class="verify-badge-wrap">
      <div class="verify-badge-icon is-verified">
        ${getCheckSvg()}
      </div>
    </div>
    <h1 style="font-family:var(--font-display);font-size:1.6rem;margin:0 0 8px;color:#16a34a;">
      Email Verified Successfully!
    </h1>
    <p style="color:var(--text-secondary);margin:0 0 20px;font-size:0.95rem;">
      Thank you for verifying <strong>${escapeHtml(user?.email || 'your email')}</strong>. Your Cartwell account is now fully active.
    </p>
    <div style="display:inline-flex;align-items:center;gap:8px;font-size:0.88rem;color:var(--text-muted);margin-bottom:16px;">
      <span class="verify-auto-dot"></span>
      <span>Redirecting you to your shopping destination...</span>
    </div>
    <div>
      <a href="${escapeHtml(redirectUrl)}" class="btn btn-primary">Continue Now</a>
    </div>
  `;

  setTimeout(() => {
    window.location.href = redirectUrl;
  }, 1200);
}

async function boot() {
  const card = document.getElementById('verify-card-mount');
  if (!card) return;

  await initStorefrontPage();

  const urlParams = new URLSearchParams(window.location.search);
  const oobCode = urlParams.get('oobCode');
  const redirectUrl = getSafeRedirect();

  // If URL has action code from verification email link
  if (oobCode) {
    card.innerHTML = `
      <div class="verify-badge-wrap">
        <span class="verify-pulse"></span>
        <div class="verify-badge-icon">${getMailSvg()}</div>
      </div>
      <h1 style="font-family:var(--font-display);font-size:1.45rem;margin:0 0 8px;">Verifying your email...</h1>
      <p style="color:var(--text-secondary);font-size:0.9rem;">Applying confirmation code to your Cartwell account.</p>
    `;
    try {
      const verifiedUser = await verifyEmailWithActionCode(oobCode);
      if (verifiedUser) setSessionUser(verifiedUser);
      showToast('Email verified successfully.');
      renderVerifiedCelebration(card, verifiedUser, redirectUrl);
      return;
    } catch (err) {
      card.innerHTML = `
        <div class="alert alert-error" style="margin-bottom:16px;text-align:left;">
          <strong>Verification link error:</strong> ${escapeHtml(err.message || 'The verification link may have expired or already been used.')}
        </div>
        <a href="/login.html" class="btn btn-primary btn-sm">Sign in to Cartwell</a>
      `;
      return;
    }
  }

  const currentUser = await getCurrentUser();
  const rawEmail = urlParams.get('email') || currentUser?.email || '';

  if (currentUser && currentUser.email_verified === true) {
    renderVerifiedCelebration(card, currentUser, redirectUrl);
    return;
  }

  const email = String(rawEmail || '').trim();
  const provider = getEmailAppProvider(email);

  card.innerHTML = `
    <div class="verify-badge-wrap">
      <span class="verify-pulse"></span>
      <div class="verify-badge-icon">${getMailSvg()}</div>
    </div>

    <h1 style="font-family:var(--font-display);font-size:1.55rem;margin:0 0 8px;">
      Check your email to verify
    </h1>

    <p style="color:var(--text-secondary);margin:0;font-size:0.95rem;">
      We sent a verification link to:
    </p>

    <div>
      <div class="verify-email-display">
        <span>${escapeHtml(email || 'your email address')}</span>
      </div>
    </div>

    <div class="verify-step-list">
      <ol>
        <li>Click <strong>${escapeHtml(provider.buttonLabel)}</strong> below to go to your inbox.</li>
        <li>Open the email from <strong>Cartwell / Firebase</strong> with subject <em>&ldquo;Verify your email&rdquo;</em> (if you don&rsquo;t see it in your primary inbox, please also check your <strong>Spam / Junk</strong> folder).</li>
        <li>Click the <strong>Verify your email</strong> link inside the message.</li>
        <li>Switch back to this window &mdash; your account will be <strong>activated automatically</strong>.</li>
      </ol>
    </div>

    <div id="verify-feedback"></div>

    <div class="verify-action-stack">
      <a href="${escapeHtml(provider.webUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-email-app" id="open-webmail-btn">
        <span>${escapeHtml(provider.buttonLabel)}</span>
        ${getExternalSvg()}
      </a>

      ${
        provider.provider !== 'default' && provider.mobileUrl
          ? `
        <a href="${escapeHtml(provider.mobileUrl)}" class="btn btn-secondary btn-email-app" id="open-native-mail-btn" style="font-size:0.88rem;">
          <span>Open Native Mail App</span>
        </a>
      `
          : ''
      }

      <button type="button" class="btn btn-secondary" id="check-verification-btn" style="min-height:42px;">
        I&rsquo;ve Clicked the Verification Link &mdash; Check Status
      </button>

      <div style="display:flex;align-items:center;justify-content:center;gap:12px;margin-top:6px;flex-wrap:wrap;">
        <button type="button" class="btn btn-ghost btn-sm" id="resend-verification-btn">
          Resend verification email
        </button>
        <span style="color:var(--border-color);">&bull;</span>
        <button type="button" class="btn btn-ghost btn-sm" id="signout-switch-btn" style="color:var(--text-muted);">
          Change email / Sign out
        </button>
      </div>
    </div>

    <div class="verify-auto-note">
      <span class="verify-auto-dot"></span>
      <span>Listening for verification &mdash; switches automatically when verified</span>
    </div>
  `;

  const checkStatus = async ({ showManualFeedback = false } = {}) => {
    if (isChecking) return;
    isChecking = true;
    const checkBtn = document.getElementById('check-verification-btn');
    if (showManualFeedback && checkBtn) {
      checkBtn.disabled = true;
      checkBtn.textContent = 'Checking verification status...';
    }

    try {
      const refreshed = await refreshEmailVerificationStatus();
      if (refreshed?.email_verified) {
        setSessionUser(refreshed);
        await syncGuestCartToUser().catch(() => {});
        showToast('Email verified successfully!');
        renderVerifiedCelebration(card, refreshed, redirectUrl);
      } else if (showManualFeedback) {
        showToast('Email is not verified yet. Please check your inbox and click the verification link.', 'error');
      }
    } catch (err) {
      if (showManualFeedback) {
        showToast(err.message, 'error');
      }
    } finally {
      isChecking = false;
      if (showManualFeedback && checkBtn) {
        checkBtn.disabled = false;
        checkBtn.textContent = "I\u2019ve Clicked the Verification Link \u2014 Check Status";
      }
    }
  };

  document.getElementById('check-verification-btn')?.addEventListener('click', () => {
    checkStatus({ showManualFeedback: true });
  });

  const resendBtn = document.getElementById('resend-verification-btn');
  resendBtn?.addEventListener('click', async () => {
    if (resendCooldownRemaining > 0) return;
    const fb = document.getElementById('verify-feedback');
    if (fb) fb.innerHTML = '';
    resendBtn.disabled = true;
    resendBtn.textContent = 'Sending...';

    try {
      await resendVerificationEmailAccount();
      showToast('Verification email resent! Check your inbox or spam folder.');
      if (fb) {
        fb.innerHTML = `<div class="alert alert-success" style="margin-bottom:14px;">A fresh verification link has been sent to <strong>${escapeHtml(email)}</strong>.</div>`;
      }
      resendCooldownRemaining = 60;
      resendBtn.textContent = `Resend in ${resendCooldownRemaining}s`;
      resendCooldownTimer = setInterval(() => {
        resendCooldownRemaining -= 1;
        if (resendCooldownRemaining <= 0) {
          clearInterval(resendCooldownTimer);
          resendBtn.disabled = false;
          resendBtn.textContent = 'Resend verification email';
        } else {
          resendBtn.textContent = `Resend in ${resendCooldownRemaining}s`;
        }
      }, 1000);
    } catch (err) {
      resendBtn.disabled = false;
      resendBtn.textContent = 'Resend verification email';
      if (fb) {
        fb.innerHTML = `<div class="alert alert-error" style="margin-bottom:14px;">${escapeHtml(err.message)}</div>`;
      }
      showToast(err.message, 'error');
    }
  });

  document.getElementById('signout-switch-btn')?.addEventListener('click', async () => {
    try {
      await signOutAccount();
      setSessionUser(null);
      showToast('Signed out.');
      window.location.href = '/register.html';
    } catch {
      window.location.href = '/register.html';
    }
  });

  // Automatically check when user switches back to this browser tab from their email app!
  window.addEventListener('focus', () => checkStatus());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      checkStatus();
    }
  });

  // Auto-poll in background every 3.5s
  pollTimer = setInterval(() => checkStatus(), 3500);
}

boot();
