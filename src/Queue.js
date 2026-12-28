/* ===================== 4. GENERATION QUEUE ===================== */

function queueDocuments_(requestId) { // call inside a lock
  const r = rows_('Requests').find(x => x['Request ID'] === requestId), data = JSON.parse(r['Data']);
  const mode = rows_('Documents').find(d => d['Document'] === r['Document'])['Mode'];
  const listKey = r.Document === 'Certificate' ? 'RECIPIENT' : Object.keys(data).find(k => Array.isArray(data[k]));
  const subjects = mode === 'PER_NAME' && listKey ? data[listKey] : [data.PARTNER_NAME || data.BILL_TO || data.SUBJECT || r['PIC']];
  appendMany_('Register', subjects.map((s, i) => ({
    'Doc ID': requestId + '-' + String(i + 1).padStart(3, '0'), 'Request ID': requestId, 'LC': r['LC'], 'Type of Letter': r['Type of Letter'],
    'Dept / Project': r['Dept / Project'], 'PIC': r['PIC'], 'Subject': s, 'Signing Date': r['Signing Date'], 'Status': 'QUEUED', 'Returned?': 'NO', 'Email': r['Email'], 'Attempts': '0'
  })));
}

/** Triggers pass an event. Running it from the menu passes nothing, which forces a fresh look at every approval sheet. */
function processQueue(e) {
  const started = Date.now();
  withWorker_(() => {
    try { syncAccess_(started); syncApprovals_(!e); }
    catch (err) { log_('system', 'APPROVAL_SYNC_FAILED', '', '', String(err.message || err)); } // never blocks approved work
    const requests = {};
    rows_('Requests').forEach(r => { requests[r['Request ID']] = r; });
    const queue = rows_('Register').filter(d => d['Status'] === 'QUEUED');
    for (const doc of queue) {
      if (Date.now() - started > RUN_BUDGET_MS) break; // the next run carries on; finished requests are still sent
      makeDocument_(doc, requests[doc['Request ID']]);
    }
    deliverFinished_();
  });
}
