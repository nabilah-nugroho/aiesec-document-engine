function webAppUrl_(cfg) { return /^https:\/\/script\.google\.com\/.+\/exec$/.test(cfg.WEB_APP_URL) ? cfg.WEB_APP_URL : ''; }
function emails_(s) { return String(s || '').toLowerCase().split(/[,;\s]+/).filter(String); }

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000); // throws if it cannot get the lock, so nothing is skipped silently
  try { const out = fn(); SpreadsheetApp.flush(); return out; } finally { lock.releaseLock(); }
}

/** Audit log. Never put passport numbers or other personal data in "detail". */
function log_(actor, action, requestId, docId, detail) {
  withLock_(() => append_('AuditLog', { 'Time': now_(), 'Actor': actor, 'Action': action, 'Request ID': requestId, 'Doc ID': docId, 'Detail': detail }));
}

/** A notice that cannot be sent is logged. It never stops the request itself. */
function mail_(to, subject, body) {
  try { MailApp.sendEmail({ to: to, subject: subject, body: body, name: 'AIESEC Document Engine' }); }
  catch (err) { log_('system', 'EMAIL_FAILED', '', '', subject + ': ' + err.message); }
}

