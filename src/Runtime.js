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

/** Lets one worker run at a time. Returns false if another one is busy. */
function withWorker_(fn) {
  const props = PropertiesService.getScriptProperties();
  const mine = withLock_(() => {
    if (Number(props.getProperty('WORKER_LEASE') || 0) > Date.now()) return false;
    props.setProperty('WORKER_LEASE', String(Date.now() + LEASE_MS));
    return true;
  });
  if (!mine) return false;
  try { fn(); return true; } finally { props.deleteProperty('WORKER_LEASE'); }
}
