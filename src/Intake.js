/* ===================== 1. INTAKE ===================== */

function onFormSubmitted(e) { handleResponse_(e.response); }

function importMissedResponses() {
  const form = FormApp.openById(PropertiesService.getScriptProperties().getProperty('FORM_ID'));
  const known = {};
  rows_('Requests').forEach(r => { known[r['Response ID']] = true; });
  form.getResponses().filter(r => !known[r.getId()]).forEach(handleResponse_);
}

function handleResponse_(response) {
  const responseId = response.getId();
  const email = String(response.getRespondentEmail() || '').trim().toLowerCase();
  const answers = {};
  response.getItemResponses().forEach(ir => { answers[ir.getItem().getTitle()] = String(ir.getResponse() || '').trim(); });

  const checked = validate_(answers, email);
  const cfg = settings_();
  const requestId = 'REQ-' + Utilities.getUuid().slice(0, 8).toUpperCase();
  const token = Utilities.getUuid() + Utilities.getUuid();
  const contentHash = hash_(email + JSON.stringify(answers) + (checked.data.SLIDES_ID ? JSON.stringify(checked.data) : ''));
  let status, reason = '', approvers = [];

  const isNew = withLock_(() => {
    const existing = rows_('Requests');
    if (existing.some(r => r['Response ID'] === responseId)) return false; // the trigger fired twice

    const since = Date.now() - Number(cfg.DUPLICATE_HOURS || 24) * 3600000;
    const twin = existing.find(r => r['Content Hash'] === contentHash && ['INVALID', 'REJECTED', 'DUPLICATE', 'FAILED'].indexOf(r['Status']) === -1 &&
      new Date(r['Created'].replace(' ', 'T') + '+07:00').getTime() > since);

    if (checked.errors.length) { status = 'INVALID'; reason = checked.errors.join(' | '); }
    else if (twin) { status = 'DUPLICATE'; reason = 'Same as ' + twin['Request ID']; }
    else if (checked.needsApproval) {
      approvers = approversFor_(checked.lc, email, cfg);
      if (!approvers.length) { status = 'INVALID'; reason = 'No one other than the requester can approve this. Ask the admin to add an approver for this LC.'; }
      else if (!webAppUrl_(cfg)) { status = 'INVALID'; reason = 'Approvals are not switched on yet. Ask the admin to set WEB_APP_URL, then submit again.'; }
      else status = 'PENDING_APPROVAL';
    } else status = 'APPROVED';

    if (checked.data.SLIDES_ID && ['APPROVED','PENDING_APPROVAL'].includes(status)) {
      try { freezeCertificate_(checked.data,requestId); }
      catch (_) { status='INVALID'; reason='Could not copy the template. Check copying permissions and resubmit.'; }
    }
    append_('Requests', {
      'Request ID': requestId, 'Response ID': responseId, 'Created': now_(), 'Email': email, 'LC': answers[Q.lc], 'Document': answers[Q.doc],
      'Type of Letter': checked.typeName, 'Code': checked.code, 'Dept / Project': answers[Q.dept], 'PIC': answers[Q.pic], 'Signing Date': answers[Q.date],
      'Status': status, 'Reason': reason, 'Approver': status === 'APPROVED' ? 'Not required' : '',
      'Token Hash': status === 'PENDING_APPROVAL' ? hash_(token) : '', 'Content Hash': contentHash, 'Data': JSON.stringify(checked.data)
    });
    if (status === 'APPROVED') queueDocuments_(requestId);
    return true;
  });
  if (!isNew) { log_('system', 'DUPLICATE_TRIGGER_IGNORED', '', '', responseId); return; }
  log_(email, 'REQUEST_' + status, requestId, '', status === 'INVALID' ? checked.errors.length + ' problem(s)' : reason);

  const label = (checked.typeName || 'document') + ' request ' + requestId;
  if (status === 'INVALID') mail_(email, 'Please fix your ' + label, 'No document was made and no number was used. Please submit the form again after fixing this:\n\n- ' + reason.split(' | ').join('\n- '));
  if (status === 'DUPLICATE') mail_(email, 'Duplicate: ' + label, 'You already sent this exact request, so it was not processed again. ' + reason + '.');
  if (status === 'PENDING_APPROVAL') {
    const link = webAppUrl_(cfg) + '?id=' + encodeURIComponent(requestId) + '&t=' + encodeURIComponent(token);
    mail_(approvers.join(','), 'Approval needed: ' + label, email + ' asked for a ' + checked.typeName + ' for LC ' + answers[Q.lc] + ' (' + answers[Q.dept] + ').\n\nReview it here:\n' + link + '\n\nDo not forward this email. Anyone with the link can decide.');
    mail_(email, 'Waiting for approval: ' + label, 'Your request was sent to the approver. The document and its number are created once it is approved.');
  }
}
