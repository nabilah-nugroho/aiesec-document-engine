/* ===================== 2. APPROVAL (web app) ===================== */

function doGet(e) {
  const r = findByToken_(e.parameter);
  if (!r) return page_('<p>This approval link is not valid, or a decision was already made.</p>');
  const data = JSON.parse(r['Data']);
  const facts = { 'Requested by': r['Email'], 'LC': r['LC'], 'Document': r['Type of Letter'], 'Dept / Project': r['Dept / Project'], 'PIC': r['PIC'], 'Signing date': r['Signing Date'] };
  Object.keys(data).forEach(k => { facts[k] = Array.isArray(data[k]) ? data[k].join('\n') : data[k]; });
  const table = Object.keys(facts).map(k => '<tr><th>' + esc_(k) + '</th><td>' + esc_(facts[k]) + '</td></tr>').join('');
  return page_('<h2>' + esc_(r['Request ID']) + '</h2><table>' + table + '</table><form method="post" target="_top" action="' + esc_(webAppUrl_(settings_())) + '">' +
    '<input type="hidden" name="id" value="' + esc_(e.parameter.id) + '"><input type="hidden" name="t" value="' + esc_(e.parameter.t) + '">' +
    '<p><label>Reason (needed to reject)<br><input name="reason" maxlength="300"></label></p>' +
    '<button name="decision" value="APPROVED">Approve</button> <button name="decision" value="REJECTED">Reject</button></form>');
}

function doPost(e) {
  const p = e.parameter, approve = p.decision === 'APPROVED', reason = clean_(p.reason || '');
  if (!approve && p.decision !== 'REJECTED') return page_('<p>Unknown decision.</p>');
  if (!approve && !reason) return page_('<p>Please go back and give a reason for rejecting.</p>');
  const r = withLock_(() => {
    const hit = findByToken_(p);
    if (!hit) return null;
    update_('Requests', 'Request ID', p.id, { 'Status': p.decision, 'Reason': reason, 'Approver': 'Approval link', 'Token Hash': '' });
    if (approve) queueDocuments_(p.id);
    return hit;
  });
  if (!r) return page_('<p>This approval link is not valid, or a decision was already made.</p>');
  log_('approval link', 'REQUEST_' + p.decision, p.id, '', reason);
  if (!approve) mail_(r['Email'], 'Rejected: ' + r['Type of Letter'] + ' request ' + p.id, 'Reason: ' + reason + '\n\nNo document was made and no number was used.');
  return page_('<p>' + esc_(p.id) + ' was ' + p.decision.toLowerCase() + '. You can close this page.</p>');
}

function findByToken_(p) {
  if (!p || !p.id || !p.t) return null;
  return rows_('Requests').find(r => r['Request ID'] === p.id && r['Status'] === 'PENDING_APPROVAL' && r['Token Hash'] === hash_(p.t)) || null;
}

function approversFor_(lc, requester, cfg) {
  const self = String(cfg.ALLOW_SELF_APPROVAL).toUpperCase() === 'YES';
  const ok = list => list.filter(x => self || x !== requester);
  const own = ok(emails_(lc['Approver Emails']));
  return own.length ? own : ok(emails_(cfg.ADMIN_EMAIL));
}

