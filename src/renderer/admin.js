'use strict';
(() => {
  const get = id => document.getElementById(id);
  let configured = false;
  let working = false;
  let lockTimer;
  let revision = 0;
  function clearSecrets() {
    get('admin-password-list').replaceChildren();
    for (const input of get('admin-dialog').querySelectorAll('input[type=password]')) input.value = '';
    for (const input of get('admin-change-form').querySelectorAll('input')) input.value = '';
    get('admin-otp').value = '';
  }
  function showLocked() {
    revision++;
    clearTimeout(lockTimer); clearSecrets();
    get('admin-unlocked').hidden = true;
    get('admin-page-actions').hidden = true;
    get('admin-page-locked').hidden = false;
    get('admin-change-panel').hidden = true;
    get('admin-change-toggle').setAttribute('aria-expanded', 'false');
    get('admin-page-status').textContent = 'Admin access is locked.';
    get('admin-login-form').hidden = !configured;
    get('admin-setup').hidden = configured;
    get('admin-status').textContent = configured ? 'Admin access is locked.' : 'Admin setup required.';
  }
  async function lock() { showLocked(); await window.ekrain.adminLock(); }
  async function action(work) {
    if (working) return;
    working = true; get('admin-error').hidden = true; get('admin-page-error').hidden = true;
    for (const button of document.querySelectorAll('#admin-dialog button:not(#close-admin), #admin-view button')) button.disabled = true;
    try { await work(); }
    catch (error) { const target = get('admin-dialog').open ? get('admin-error') : get('admin-page-error'); target.textContent = error.message; target.hidden = false; }
    finally {
      working = false;
      for (const button of document.querySelectorAll('#admin-dialog button, #admin-view button')) button.disabled = false;
    }
  }
  async function showVault(status) {
    configured = status.configured;
    const current = revision;
    const entries = await window.ekrain.adminList();
    if (revision !== current || !get('admin-dialog').open) return;
    clearSecrets();
    get('admin-setup').hidden = true; get('admin-login-form').hidden = true; get('admin-unlocked').hidden = false;
    get('admin-status').textContent = `Admin verified · ${status.mobile}`;
    get('admin-page-status').textContent = `Admin verified · ${status.mobile} · Passwords saved on this computer`;
    for (const id of ['compose-view', 'history-view', 'bulk-view']) get(id).hidden = true;
    get('admin-view').hidden = false;
    get('admin-page-actions').hidden = false;
    get('admin-page-locked').hidden = true;
    get('page-label').textContent = 'Backup passwords';
    get('admin-dialog').close('authenticated');
    get('admin-entry-count').textContent = `${entries.length} backups`;
    get('admin-empty').hidden = entries.length > 0;
    for (const entry of entries.reverse()) {
      const row = document.createElement('tr'); row.className = 'vault-entry';
      for (const text of [entry.fileName, new Date(entry.createdAt).toLocaleString(), entry.digest.slice(0, 12)]) {
        const cell = document.createElement('td'); cell.textContent = text; row.append(cell);
      }
      const label = document.createElement('td');
      const password = document.createElement('input'); password.type = 'password'; password.readOnly = true; password.value = entry.password; password.autocomplete = 'off';
      password.setAttribute('aria-label', `Password for ${entry.fileName}`);
      const reveal = document.createElement('button'); reveal.type = 'button'; reveal.className = 'text-button'; reveal.textContent = 'Show password';
      reveal.addEventListener('click', () => { password.type = password.type === 'password' ? 'text' : 'password'; reveal.textContent = password.type === 'password' ? 'Show password' : 'Hide password'; });
      const control = document.createElement('td'); control.append(reveal);
      label.append(password); row.append(label, control); get('admin-password-list').append(row);
    }
    clearTimeout(lockTimer);
    lockTimer = setTimeout(() => { lock().catch(() => {}); }, Math.max(0, status.sessionUntil - Date.now()));
  }
  function openLogin() { return action(async () => {
    if (busy || !(await flushEditor())) return;
    clearSecrets();
    get('admin-setup').hidden = true; get('admin-login-form').hidden = true; get('admin-unlocked').hidden = true;
    get('admin-status').textContent = 'Checking admin setup…';
    get('admin-dialog').returnValue = '';
    get('admin-dialog').showModal();
    const status = await window.ekrain.adminStatus(); configured = status.configured;
    showLocked();
    await window.ekrain.adminLock();
  }); }
  get('open-admin').addEventListener('click', openLogin);
  get('admin-unlock').addEventListener('click', openLogin);
  async function closePanel() {
    await lock();
    get('admin-dialog').close('cancel');
  }
  get('close-admin').addEventListener('click', () => { closePanel().catch(() => {}); });
  get('admin-dialog').addEventListener('cancel', event => { event.preventDefault(); closePanel().catch(() => {}); });
  get('admin-dialog').addEventListener('close', () => { if (get('admin-dialog').returnValue !== 'authenticated') lock().catch(() => {}); });
  get('admin-lock').addEventListener('click', () => action(lock));
  window.ekrain.onAdminLocked(showLocked);
  window.addEventListener('workspace-navigation', () => {
    get('admin-view').hidden = true;
    lock().catch(() => {});
  });
  function hideChange() {
    get('admin-change-panel').hidden = true;
    get('admin-change-toggle').setAttribute('aria-expanded', 'false');
    for (const input of get('admin-change-form').querySelectorAll('input')) input.value = '';
  }
  get('admin-change-toggle').addEventListener('click', () => {
    if (!get('admin-change-panel').hidden) { hideChange(); return; }
    get('admin-change-panel').hidden = false;
    get('admin-change-toggle').setAttribute('aria-expanded', 'true');
    get('admin-current').focus();
  });
  get('admin-change-cancel').addEventListener('click', hideChange);
  get('admin-setup-form').addEventListener('submit', event => {
    event.preventDefault();
    action(async () => {
      const input = { phone: get('admin-phone').value, password: get('admin-setup-password').value, confirmPassword: get('admin-setup-confirm').value };
      try {
        const result = await window.ekrain.adminSetupRequest(input);
        get('admin-status').textContent = result.message; get('admin-otp-form').hidden = false; get('admin-otp').focus();
      } finally { get('admin-setup-password').value = ''; get('admin-setup-confirm').value = ''; }
    });
  });
  get('admin-otp-form').addEventListener('submit', event => {
    event.preventDefault();
    action(async () => { const status = await window.ekrain.adminSetupVerify({ code: get('admin-otp').value }); get('admin-otp-form').hidden = true; await showVault(status); });
  });
  get('admin-login-form').addEventListener('submit', event => {
    event.preventDefault();
    action(async () => {
      try { await showVault(await window.ekrain.adminLogin({ password: get('admin-login-password').value })); }
      finally { get('admin-login-password').value = ''; }
    });
  });
  get('admin-change-form').addEventListener('submit', event => {
    event.preventDefault();
    action(async () => {
      try {
        await window.ekrain.adminChangePassword({ currentPassword: get('admin-current').value, password: get('admin-new').value, confirmPassword: get('admin-new-confirm').value });
        showLocked(); get('admin-status').textContent = 'Admin password changed. Sign in with the new password.';
        get('admin-dialog').returnValue = '';
        get('admin-dialog').showModal();
      } finally { get('admin-current').value = ''; get('admin-new').value = ''; get('admin-new-confirm').value = ''; }
    });
  });
})();
