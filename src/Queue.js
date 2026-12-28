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

function processQueue() {
  const props = PropertiesService.getScriptProperties(), started = Date.now();
  const mine = withLock_(() => {
    if (Number(props.getProperty('WORKER_LEASE') || 0) > Date.now()) return false;
    props.setProperty('WORKER_LEASE', String(Date.now() + LEASE_MS));
    return true;
  });
  if (!mine) return;
  try {
    const requests = {};
    rows_('Requests').forEach(r => { requests[r['Request ID']] = r; });
    const queue = rows_('Register').filter(d => d['Status'] === 'QUEUED');
    for (const doc of queue) {
      if (Date.now() - started > RUN_BUDGET_MS) return; // the next run carries on
      makeDocument_(doc, requests[doc['Request ID']]);
    }
    deliverFinished_();
  } finally {
    props.deleteProperty('WORKER_LEASE');
  }
}
