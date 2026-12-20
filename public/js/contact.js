import { escapeHtml, showToast } from './api.js';
import { initStorefrontPage } from './layout.js';
import { submitContactMessage } from './store.js';

async function boot() {
  const user = await initStorefrontPage();
  if (user) {
    document.getElementById('contact-name').value = user.full_name;
    document.getElementById('contact-email').value = user.email;
  }

  const form = document.getElementById('contact-form');
  const fb = document.getElementById('contact-feedback');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    fb.innerHTML = '';
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      await submitContactMessage({
        name: document.getElementById('contact-name').value.trim(),
        email: document.getElementById('contact-email').value.trim(),
        subject: document.getElementById('contact-subject').value.trim(),
        message: document.getElementById('contact-message').value.trim(),
      });
      fb.innerHTML = `<div class="alert alert-success">Thank you. Your inquiry has been sent to Cartwell Support.</div>`;
      showToast('Message received.');
      document.getElementById('contact-subject').value = '';
      document.getElementById('contact-message').value = '';
    } catch (err) {
      fb.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
    } finally {
      btn.disabled = false;
    }
  });
}

boot();
