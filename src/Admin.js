/* ===================== ADMIN ACTIONS ===================== */

function retryFailed() {
  withLock_(() => {
    rows_('Register').filter(d => d['Status'] === 'FAILED').forEach(d => update_('Register', 'Doc ID', d['Doc ID'], { 'Status': 'QUEUED', 'Attempts': '0' }));
    rows_('Requests').filter(r => r['Status'] === 'FAILED').forEach(r => update_('Requests', 'Request ID', r['Request ID'], { 'Status': 'APPROVED', 'Reason': '' }));
  });
  log_(Session.getActiveUser().getEmail(), 'RETRY_FAILED', '', '', '');
}

/** Cancels a document but keeps its number, so the number is never reused. */
function voidSelected() {
  const sh = SpreadsheetApp.getActiveSheet(), ui = SpreadsheetApp.getUi(), row = sh.getActiveRange().getRow();
  if (sh.getName() !== 'Register' || row < 2) { ui.alert('Select a row in the Register sheet first.'); return; }
  const id = String(sh.getRange(row, 1).getValue()), doc = rows_('Register').find(d => d['Doc ID'] === id);
  if (!doc || doc['Status'] !== 'DONE') { ui.alert('Only a finished document can be voided.'); return; }
  if (ui.alert('Void ' + doc['Numbering'] + '? The number will not be used again.', ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  update_('Register', 'Doc ID', id, { 'Status': 'VOID', 'Returned?': 'CANCEL' });
  log_(Session.getActiveUser().getEmail(), 'DOCUMENT_VOIDED', doc['Request ID'], id, doc['Numbering']);
}

