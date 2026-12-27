/**
 * AIESEC DOCUMENT ENGINE
 * Google Form -> validate -> (approve) -> number -> fill template -> PDF + DOCX -> Drive -> email -> log
 *
 * Works with the ready-made "AIESEC Document Engine" spreadsheet, or with an empty one (setup adds missing sheets).
 * FIRST RUN: choose "setup" in the toolbar and press Run. Everything else is configured in the sheets.
 * To add an LC, department, letter type or whole document type, edit the sheets, not this code.
 */

const SHEETS = {
  Settings: ['Key', 'Value', 'What it does'],
  LCs: ['LC', 'Code', 'Approver Emails', 'Allowed Requesters'],
  Departments: ['Dept / Project'],
  Documents: ['Document', 'Code', 'Template ID', 'Approval', 'Threshold', 'Send DOCX', 'Mode'],
  LetterTypes: ['Type of Letter', 'Code', 'Approval'],
  Fields: ['Document', 'Question', 'Placeholder', 'Type', 'Required', 'Help'],
  Requests: ['Request ID', 'Response ID', 'Created', 'Email', 'LC', 'Document', 'Type of Letter', 'Code', 'Dept / Project', 'PIC',
    'Signing Date', 'Status', 'Reason', 'Approver', 'Token Hash', 'Content Hash', 'Data'],
  Register: ['Doc ID', 'Request ID', 'LC', 'Type of Letter', 'Dept / Project', 'PIC', 'Subject', 'Signing Date', 'Numbering',
    'Status', 'PDF', 'DOCX', 'Returned?', 'Email', 'Attempts', 'Error'],
  Counters: ['Series', 'Last Number'],
  AuditLog: ['Time', 'Actor', 'Action', 'Request ID', 'Doc ID', 'Detail']
};

// Questions every document shares. Fields rows may not reuse these titles.
const Q = { lc: 'Local Committee (LC)', dept: 'Dept / Project', pic: 'PIC name', date: 'Signing date', doc: 'What document do you need?' };
const TZ = 'Asia/Jakarta';
const MAX_ATTEMPTS = 3;
const MAX_NAMES = 300;
const RUN_BUDGET_MS = 4 * 60 * 1000;   // stop well before Google's run-time limit
const LEASE_MS = 8 * 60 * 1000;        // a crashed worker frees itself after this
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/* ===================== SETUP ===================== */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Document Engine')
    .addItem('Rebuild form from sheets', 'rebuildForm')
    .addItem('Process queue now', 'processQueue')
    .addItem('Import missed form responses', 'importMissedResponses')
    .addItem('Retry failed documents', 'retryFailed')
    .addItem('Void selected Register row', 'voidSelected')
    .addToUi();
}

function setup() {
  const props = PropertiesService.getScriptProperties();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  props.setProperty('SHEET_ID', ss.getId());

  Object.keys(SHEETS).forEach(name => {
    if (ss.getSheetByName(name)) return;
    const sh = ss.insertSheet(name);
    sh.getRange(1, 1, sh.getMaxRows(), SHEETS[name].length).setNumberFormat('@');
    sh.getRange(1, 1, 1, SHEETS[name].length).setValues([SHEETS[name]]).setFontWeight('bold');
    sh.setFrozenRows(1);
  });

  const me = Session.getEffectiveUser().getEmail();
  let rootId = props.getProperty('ROOT_ID');
  if (!rootId) {
    rootId = DriveApp.createFolder('AIESEC Document Engine').getId();
    props.setProperty('ROOT_ID', rootId);
  }

  seed_('Settings', [
    ['ADMIN_EMAIL', me, 'Gets failure alerts, and approves when an LC has no other approver'],
    ['FORM_URL', '', 'Filled in by setup. This is the link to share with members'],
    ['WEB_APP_URL', '', 'Paste the web app URL (ends in /exec). Approval links need it'],
    ['ALLOW_SELF_APPROVAL', 'NO', 'YES lets a requester approve their own document. Testing only'],
    ['MAX_ATTACHMENTS', '10', 'Above this many documents, send a Drive folder link instead of attachments'],
    ['DUPLICATE_HOURS', '24', 'Block an identical request sent again within this many hours']
  ]);
  seed_('LCs', [['Surabaya', 'SBY', me, ''], ['Bandung', 'BDG', me, ''], ['Binus', 'BINUS', me, '']]);
  seed_('Departments', ['TM', 'TM.SLS', 'TM.JA', 'TM.NLC', 'FGL', 'ER', 'BD', 'BM', 'iGV', 'oGV', 'oGT', 'EwA', 'EwA.GV', 'EwA.YEP', 'EwA.YT'].map(d => [d]));
  seed_('LetterTypes', [
    ['Acceptance Letter', 'LA', 'NEVER'], ['Acknowledgement Letter', 'AL', 'NEVER'], ['Addendum', 'LOA.A', 'ALWAYS'],
    ['Asset Borrowing Letter', 'ABL', 'NEVER'], ['Audiensi', 'GL', 'NEVER'], ['Cease and Desist', 'CL', 'ALWAYS'],
    ['Confirmation Letter', 'CL', 'NEVER'], ['Contract', 'LOA', 'ALWAYS'], ['Engagement Letter', 'IEL', 'NEVER'],
    ['Government Letter', 'GL', 'NEVER'], ['Guarantor Letter', 'LG', 'ALWAYS'], ['Installment Letter', 'ISL', 'ALWAYS'],
    ['Intention Letter', 'SOI', 'NEVER'], ['Invitation Letter', 'IL', 'NEVER'], ['Permission Letter', 'PL', 'NEVER'],
    ['Proofing Letter', 'AL', 'NEVER'], ['Quotation', 'OFF', 'ALWAYS'], ['Statement Letter', 'SL', 'NEVER'],
    ['Surat Kuasa', 'POA', 'ALWAYS'], ['Termination Letter', 'TL', 'ALWAYS'], ['Warning Letter', 'WL', 'ALWAYS']
  ]);
  seed_('Fields', [
    ['LoA', 'Partner name', 'PARTNER_NAME', 'TEXT', 'YES', 'Full legal name'],
    ['LoA', 'Partner description', 'PARTNER_DETAIL', 'PARAGRAPH', 'YES', ''],
    ['LoA', 'Partner address', 'PARTNER_ADDRESS', 'PARAGRAPH', 'YES', ''],
    ['LoA', 'Partner representative', 'REP_NAME', 'TEXT', 'YES', 'The person who will sign'],
    ['LoA', 'Representative position', 'REP_POSITION', 'TEXT', 'YES', ''],
    ['LoA', 'Obligations of AIESEC', 'OBLIGATIONS_FIRST', 'PARAGRAPH', 'YES', 'One per line'],
    ['LoA', 'Obligations of the partner', 'OBLIGATIONS_SECOND', 'PARAGRAPH', 'YES', 'One per line'],
    ['LoA', 'Partnership end date', 'END_DATE', 'DATE', 'YES', ''],
    ['Invoice', 'Bill to', 'BILL_TO', 'TEXT', 'YES', 'Company or EP name'],
    ['Invoice', 'Billing address', 'BILL_ADDRESS', 'PARAGRAPH', 'NO', ''],
    ['Invoice', 'Invoice items', 'ITEMS', 'ITEMS', 'YES', 'One per line: description | quantity | unit price. Example: Sponsorship Gold | 1 | 2.500.000. The total is calculated for you.'],
    ['Invoice', 'Payment due date', 'DUE_DATE', 'DATE', 'YES', ''],
    ['Certificate', 'Recipient names', 'RECIPIENT', 'NAMES', 'YES', 'One name per line, spelled exactly as it should print. Up to ' + MAX_NAMES + '.'],
    ['Certificate', 'Recipient role', 'ROLE', 'TEXT', 'YES', 'For example: Participant, Speaker'],
    ['Certificate', 'Event name', 'EVENT_NAME', 'TEXT', 'YES', ''],
    ['Certificate', 'Event date', 'EVENT_DATE', 'DATE', 'YES', ''],
    ['Other letter', 'Type of Letter', 'TYPE_OF_LETTER', 'LETTER_TYPE', 'YES', ''],
    ['Other letter', 'Addressed to', 'ADDRESSEE', 'TEXT', 'YES', ''],
    ['Other letter', 'Subject', 'SUBJECT', 'TEXT', 'YES', ''],
    ['Other letter', 'Letter content', 'CONTENT', 'PARAGRAPH', 'YES', '']
  ]);
  seed_('Documents', [
    ['LoA', 'LOA', '', 'ALWAYS', '', 'YES', 'SINGLE'],
    ['Invoice', 'INV', '', 'ABOVE', '1000000', 'YES', 'SINGLE'],
    ['Certificate', 'CERTIFICATE', '', 'NEVER', '', 'YES', 'PER_NAME'],
    ['Other letter', '', '', 'NEVER', '', 'YES', 'SINGLE']
  ]);
  // Fill in only what is still blank, so running setup again never overwrites your settings.
  rows_('Documents').filter(d => !d['Template ID']).forEach(d => update_('Documents', 'Document', d['Document'], { 'Template ID': starterTemplate_(d['Document']) }));
  if (!settings_().ADMIN_EMAIL) update_('Settings', 'Key', 'ADMIN_EMAIL', { 'Value': me });

  let formId = props.getProperty('FORM_ID');
  if (!formId) {
    const form = FormApp.create('AIESEC Document Request');
    formId = form.getId();
    props.setProperty('FORM_ID', formId);
  }
  rebuildForm();
  update_('Settings', 'Key', 'FORM_URL', { 'Value': FormApp.openById(formId).getPublishedUrl() });

  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('onFormSubmitted').forForm(formId).onFormSubmit().create();
  ScriptApp.newTrigger('processQueue').timeBased().everyMinutes(1).create();

  ['Counters', 'AuditLog', 'Register', 'Requests'].forEach(n => {
    const sh = ss.getSheetByName(n);
    if (sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).length) return;
    const p = sh.protect().setDescription('Written by the script only');
    p.removeEditors(p.getEditors());
    if (p.canDomainEdit()) p.setDomainEdit(false);
  });
  log_(me, 'SETUP', '', '', 'Setup finished');
  Logger.log('Form to share: ' + FormApp.openById(formId).getPublishedUrl());
}

/** Rebuilds the form questions from the sheets. The form link stays the same. */
function rebuildForm() {
  const form = FormApp.openById(PropertiesService.getScriptProperties().getProperty('FORM_ID'));
  const docs = rows_('Documents'), fields = rows_('Fields');
  const reserved = Object.keys(Q).map(k => Q[k]), seen = {};
  fields.forEach(f => {
    if (seen[f['Question']] || reserved.indexOf(f['Question']) !== -1) throw new Error('Question used twice: "' + f['Question'] + '". Each question title must be unique.');
    seen[f['Question']] = true;
  });
  docs.forEach(d => { if (!fields.some(f => f['Document'] === d['Document'])) throw new Error('No Fields rows for document "' + d['Document'] + '".'); });

  // First to last: the branching question must go before the sections it points to.
  form.getItems().forEach(i => form.deleteItem(i));
  form.setCollectEmail(true).setAllowResponseEdits(false)
    .setDescription('Fill this in to receive your document as PDF and Word. The number and any totals are generated for you.')
    .setConfirmationMessage('Received. Check your email: you will get the document, an approval notice, or a list of what to fix.');
  form.addListItem().setTitle(Q.lc).setChoiceValues(rows_('LCs').map(r => r['LC'])).setRequired(true);
  form.addListItem().setTitle(Q.dept).setChoiceValues(rows_('Departments').map(r => r['Dept / Project'])).setRequired(true);
  form.addTextItem().setTitle(Q.pic).setRequired(true);
  form.addDateItem().setTitle(Q.date).setHelpText('The month and year in the document number come from this date.').setRequired(true);
  const picker = form.addListItem().setTitle(Q.doc).setRequired(true);

  const choices = docs.map((d, i) => {
    const page = form.addPageBreakItem().setTitle(d['Document'] + ' details');
    // This setting applies to whoever finishes the PREVIOUS section, so each section ends in submit.
    if (i > 0) page.setGoToPage(FormApp.PageNavigationType.SUBMIT);
    fields.filter(f => f['Document'] === d['Document']).forEach(f => {
      let item;
      if (f['Type'] === 'DATE') item = form.addDateItem();
      else if (f['Type'] === 'LETTER_TYPE') item = form.addListItem().setChoiceValues(rows_('LetterTypes').map(r => r['Type of Letter']));
      else if (['PARAGRAPH', 'ITEMS', 'NAMES'].indexOf(f['Type']) !== -1) item = form.addParagraphTextItem();
      else item = form.addTextItem();
      item.setTitle(f['Question']).setRequired(f['Required'] === 'YES');
      if (f['Help']) item.setHelpText(f['Help']);
    });
    return picker.createChoice(d['Document'], page);
  });
  picker.setChoices(choices);
  try { if (!form.isPublished()) form.setPublished(true); } // newer forms start unpublished
  catch (err) { Logger.log('Open the form and press Publish yourself: ' + err.message); }
}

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
  const contentHash = hash_(email + JSON.stringify(answers));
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

function validate_(a, email) {
  const errors = [], data = {};
  const lc = rows_('LCs').find(r => r['LC'] === a[Q.lc]);
  const doc = rows_('Documents').find(r => r['Document'] === a[Q.doc]);
  if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(email)) errors.push('Email address is missing or not valid');
  if (!lc) errors.push('Unknown LC');
  if (!doc) errors.push('Unknown document type');
  if (!rows_('Departments').some(r => r['Dept / Project'] === a[Q.dept])) errors.push('Unknown department or project');
  if (!a[Q.pic]) errors.push('PIC name is missing');
  if (lc && lc['Allowed Requesters']) {
    const allowed = emails_(lc['Allowed Requesters']);
    if (allowed.indexOf(email) === -1) errors.push('This email is not allowed to request documents for LC ' + lc['LC']);
  }
  const signing = parseDate_(a[Q.date]);
  if (!signing || Math.abs(signing - new Date()) > 366 * 86400000) errors.push('Signing date must be within one year of today');
  if (!doc) return { errors: errors, data: data, lc: lc, typeName: '', code: '' };

  let typeName = doc['Document'], code = doc['Code'], approval = doc['Approval'], total = 0;
  rows_('Fields').filter(f => f['Document'] === doc['Document']).forEach(f => {
    const v = clean_(a[f['Question']] || ''), key = f['Placeholder'];
    if (!v) { if (f['Required'] === 'YES') errors.push(f['Question'] + ' is missing'); data[key] = ''; return; }
    if (f['Type'] === 'DATE') {
      const d = parseDate_(v);
      if (!d) { errors.push(f['Question'] + ' is not a valid date'); return; }
      if (/^(END|DUE)_DATE$/.test(key) && signing && d < signing) errors.push(f['Question'] + ' is before the signing date');
      data[key] = dateText_(d, 'EN'); data[key + '_ID'] = dateText_(d, 'ID');
    } else if (f['Type'] === 'NAMES') {
      const names = v.split('\n').map(n => n.replace(/\s+/g, ' ').trim()).filter(String);
      const seen = {}, repeated = names.filter(n => { const k = n.toLowerCase(), hit = seen[k]; seen[k] = true; return hit; });
      if (repeated.length) errors.push('Repeated names: ' + repeated.join(', '));
      if (names.length > MAX_NAMES) errors.push('Too many names: ' + names.length + ' (maximum ' + MAX_NAMES + ')');
      data[key] = names;
    } else if (f['Type'] === 'ITEMS') {
      const lines = [];
      v.split('\n').filter(l => l.trim()).forEach((l, i) => {
        const p = l.split('|').map(x => x.trim()), qty = p.length === 3 ? parseAmount_(p[1]) : null, price = p.length === 3 ? parseAmount_(p[2]) : null;
        if (!p[0] || !qty || !price) { errors.push('Invoice line ' + (i + 1) + ' must be: description | quantity | unit price'); return; }
        total += qty * price;
        lines.push(p[0] + ' (' + qty + ' x ' + rupiah_(price) + ') = ' + rupiah_(qty * price));
      });
      data[key] = lines.join('\n'); data.TOTAL = rupiah_(total); data.TOTAL_WORDS = terbilang_(total) + ' rupiah';
      if (total >= 1e15) errors.push('Invoice total is too large');
    } else if (f['Type'] === 'LETTER_TYPE') {
      const t = rows_('LetterTypes').find(r => r['Type of Letter'] === v);
      if (!t) { errors.push('Unknown type of letter'); return; }
      typeName = v; code = t['Code']; approval = t['Approval']; data[key] = v;
    } else data[key] = v;
  });
  if (!code && !errors.length) errors.push('This document type has no code. Ask the admin to set it.');
  const needsApproval = approval === 'NEVER' ? false : approval === 'ABOVE' ? total > Number(doc['Threshold'] || 0) : true;
  return { errors: errors, data: data, lc: lc, typeName: typeName, code: code, needsApproval: needsApproval };
}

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

/* ===================== 3. NUMBERING ===================== */

/**
 * 001/SBY/ER/LOA/X/2026. Counts per LC + dept + letter code + month, like the Legality Tracker.
 * The last number is stored, not counted from rows, so deleting or editing rows cannot cause a duplicate.
 */
function assignNumber_(doc, request) {
  return withLock_(() => {
    const current = rows_('Register').find(r => r['Doc ID'] === doc['Doc ID']);
    if (current['Numbering']) return current['Numbering']; // a retry keeps its number
    const d = parseDate_(request['Signing Date']);
    const lcCode = rows_('LCs').find(r => r['LC'] === request['LC'])['Code'];
    const tail = [lcCode, request['Dept / Project'].toUpperCase(), request['Code'], roman_(d.getMonth() + 1), d.getFullYear()].join('/');
    const counter = rows_('Counters').find(r => r['Series'] === tail);
    const next = (counter ? Number(counter['Last Number']) : 0) + 1;
    if (!Number.isInteger(next)) throw new Error('Counter for ' + tail + ' is not a whole number');
    if (counter) update_('Counters', 'Series', tail, { 'Last Number': String(next) });
    else append_('Counters', { 'Series': tail, 'Last Number': String(next) });
    const full = String(next).padStart(3, '0') + '/' + tail;
    update_('Register', 'Doc ID', doc['Doc ID'], { 'Numbering': full });
    return full;
  });
}

/* ===================== 4. GENERATION QUEUE ===================== */

function queueDocuments_(requestId) { // call inside a lock
  const r = rows_('Requests').find(x => x['Request ID'] === requestId), data = JSON.parse(r['Data']);
  const mode = rows_('Documents').find(d => d['Document'] === r['Document'])['Mode'];
  const listKey = Object.keys(data).find(k => Array.isArray(data[k]));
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

function makeDocument_(doc, request) {
  const id = doc['Doc ID'], attempt = Number(doc['Attempts']) + 1;
  if (attempt > MAX_ATTEMPTS) { update_('Register', 'Doc ID', id, { 'Status': 'FAILED', 'Error': doc['Error'] || 'Stopped mid-way too many times' }); return; }
  update_('Register', 'Doc ID', id, { 'Attempts': String(attempt) }); // saved first, so a crash still counts
  let copy = null;
  try {
    const type = rows_('Documents').find(d => d['Document'] === request['Document']);
    if (!type || !type['Template ID']) throw new Error('No template is set for ' + request['Document']);
    const number = assignNumber_(doc, request);
    const name = (number.replace(/\//g, '-') + ' - ' + doc['Subject']).replace(/[\\/:*?"<>|\n]/g, ' ').slice(0, 140);
    const folder = folderFor_(request);

    copy = DriveApp.getFileById(type['Template ID']).makeCopy('WORKING ' + name, folder);
    fillTemplate_(copy.getId(), valuesFor_(doc, request, number));
    const out = { 'PDF': saveFile_(folder, exportDoc_(copy.getId(), 'pdf', MimeType.PDF), name + '.pdf'), 'DOCX': '' };
    if (type['Send DOCX'] === 'YES') out['DOCX'] = saveFile_(folder, exportDoc_(copy.getId(), 'docx', DOCX_MIME), name + '.docx');

    update_('Register', 'Doc ID', id, { 'Status': 'DONE', 'PDF': out.PDF, 'DOCX': out.DOCX, 'Error': '' });
    log_('system', 'DOCUMENT_CREATED', request['Request ID'], id, number);
  } catch (err) {
    const failed = attempt >= MAX_ATTEMPTS;
    update_('Register', 'Doc ID', id, { 'Status': failed ? 'FAILED' : 'QUEUED', 'Error': String(err.message || err) });
    log_('system', failed ? 'DOCUMENT_FAILED' : 'DOCUMENT_RETRY', request['Request ID'], id, String(err.message || err));
  } finally {
    if (copy) copy.setTrashed(true);
  }
}

function valuesFor_(doc, request, number) {
  const d = parseDate_(request['Signing Date']), data = JSON.parse(request['Data']), v = {};
  Object.keys(data).forEach(k => { v[k] = Array.isArray(data[k]) ? doc['Subject'] : data[k]; });
  return Object.assign(v, {
    NUMBER: number, LC: request['LC'], DEPT: request['Dept / Project'], PIC: request['PIC'], TYPE_OF_LETTER: request['Type of Letter'],
    SIGNING_DATE: dateText_(d, 'EN'), SIGNING_DATE_ID: dateText_(d, 'ID')
  });
}

function fillTemplate_(docId, values) {
  const doc = DocumentApp.openById(docId);
  const parts = [doc.getBody(), doc.getHeader(), doc.getFooter()].filter(Boolean);
  parts.forEach(part => {
    Object.keys(values).forEach(key => {
      const value = String(values[key]) || ' ';
      let hit;
      while ((hit = part.findText('\\{\\{' + key + '\\}\\}'))) {
        const text = hit.getElement().asText(), start = hit.getStartOffset(), end = hit.getEndOffsetInclusive();
        text.insertText(end + 1, value); // keeps the placeholder's formatting
        text.deleteText(start, end);
      }
    });
  });
  const left = parts.map(p => p.getText()).join('\n').match(/\{\{[^}]*\}\}/g);
  if (left) throw new Error('The template has placeholders with no matching field: ' + left.filter((x, i) => left.indexOf(x) === i).join(', '));
  doc.saveAndClose();
}

function exportDoc_(docId, format, mime) {
  for (let i = 0; ; i++) {
    const res = UrlFetchApp.fetch('https://docs.google.com/document/d/' + docId + '/export?format=' + format,
      { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    if (res.getResponseCode() === 200) return res.getBlob().setContentType(mime);
    if (i === 3) throw new Error(format.toUpperCase() + ' export failed (HTTP ' + res.getResponseCode() + ')');
    Utilities.sleep(2000 * Math.pow(2, i));
  }
}

function saveFile_(folder, blob, name) {
  const old = folder.getFilesByName(name); // left over from an interrupted attempt
  while (old.hasNext()) old.next().setTrashed(true);
  return folder.createFile(blob.setName(name)).getUrl();
}

/** AIESEC Document Engine / SBY / 2026 / LOA / REQ-XXXX */
function folderFor_(request) {
  const lcCode = rows_('LCs').find(r => r['LC'] === request['LC'])['Code'];
  let f = DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('ROOT_ID'));
  [lcCode, request['Signing Date'].slice(0, 4), request['Code'], request['Request ID']].forEach(n => {
    const it = f.getFoldersByName(n);
    f = it.hasNext() ? it.next() : f.createFolder(n);
  });
  return f;
}

/* ===================== 5. DELIVERY ===================== */

function deliverFinished_() {
  const docs = rows_('Register'), cfg = settings_();
  rows_('Requests').filter(r => r['Status'] === 'APPROVED').forEach(r => {
    const id = r['Request ID'], mine = docs.filter(d => d['Request ID'] === id);
    if (!mine.length || mine.some(d => d['Status'] === 'QUEUED')) return;
    const label = r['Type of Letter'] + ' (' + id + ')', failed = mine.filter(d => d['Status'] === 'FAILED');
    if (failed.length) {
      update_('Requests', 'Request ID', id, { 'Status': 'FAILED', 'Reason': failed.length + ' of ' + mine.length + ' documents failed' });
      log_('system', 'REQUEST_FAILED', id, '', failed[0]['Error']);
      mail_(cfg.ADMIN_EMAIL, 'Failed: ' + label, failed.length + ' of ' + mine.length + ' documents failed.\n\nFirst error: ' + failed[0]['Error'] + '\n\nFix the cause, then use Document Engine > Retry failed documents. Numbers already assigned are kept.');
      mail_(r['Email'], 'Delayed: ' + label, 'Something went wrong while making your document. The admin has been told, so please do not submit the form again.');
      return;
    }
    const ready = mine.filter(d => d['Status'] === 'DONE');
    if (!ready.length) return;
    if (MailApp.getRemainingDailyQuota() < 1) return; // stays APPROVED and is sent when quota returns
    const folder = folderFor_(r), numbers = ready[0]['Numbering'] + (ready.length > 1 ? ' to ' + ready[ready.length - 1]['Numbering'] : '');
    const note = '\n\nThe PDF is the official version. The Word file is for layout changes only: do not change the number, names, amounts or clauses. If those are wrong, submit a new request.';
    if (ready.length <= Number(cfg.MAX_ATTACHMENTS || 10)) {
      const files = [], it = folder.getFiles();
      while (it.hasNext()) files.push(it.next().getBlob());
      MailApp.sendEmail({ to: r['Email'], subject: 'Ready: ' + label, body: 'Your document is attached.\nNumber: ' + numbers + note, attachments: files, name: 'AIESEC Document Engine' });
    } else {
      folder.addViewer(r['Email']);
      MailApp.sendEmail({ to: r['Email'], subject: 'Ready: ' + label, body: ready.length + ' documents are ready.\nNumbers: ' + numbers + '\n\nDownload them here:\n' + folder.getUrl() + note, name: 'AIESEC Document Engine' });
    }
    update_('Requests', 'Request ID', id, { 'Status': 'DELIVERED' });
    log_('system', 'DELIVERED', id, '', ready.length + ' document(s)');
  });
}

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

/* ===================== STARTER TEMPLATES ===================== */

function starterTemplate_(name) {
  const text = {
    'LoA': ['LETTER OF AGREEMENT', 'No. {{NUMBER}}', '', 'This Letter of Agreement is made on {{SIGNING_DATE}} between:', '',
      'FIRST PARTY: AIESEC in {{LC}}, represented by {{PIC}} ({{DEPT}})', 'SECOND PARTY: {{PARTNER_NAME}}, {{PARTNER_DETAIL}}, at {{PARTNER_ADDRESS}}, represented by {{REP_NAME}} as {{REP_POSITION}}', '',
      'Obligations of the FIRST PARTY', '{{OBLIGATIONS_FIRST}}', '', 'Obligations of the SECOND PARTY', '{{OBLIGATIONS_SECOND}}', '',
      'This agreement is valid until {{END_DATE}}.', '', '[ REPLACE WITH YOUR APPROVED LEGAL CLAUSES ]', '', 'FIRST PARTY: {{PIC}}', 'SECOND PARTY: {{REP_NAME}}'],
    'Invoice': ['INVOICE', 'No. {{NUMBER}}', '', 'AIESEC in {{LC}}', 'Date: {{SIGNING_DATE}}', 'Due: {{DUE_DATE}}', '', 'Bill to: {{BILL_TO}}', '{{BILL_ADDRESS}}', '', '{{ITEMS}}', '', 'TOTAL: {{TOTAL}}', 'In words: {{TOTAL_WORDS}}', '', 'Issued by: {{PIC}} ({{DEPT}})'],
    'Certificate': ['CERTIFICATE', 'No. {{NUMBER}}', '', 'This certificate is presented to', '{{RECIPIENT}}', 'as {{ROLE}} in', '{{EVENT_NAME}}', '{{EVENT_DATE}}', '', 'AIESEC in {{LC}}', '{{SIGNING_DATE}}'],
    'Other letter': ['{{TYPE_OF_LETTER}}', 'No. {{NUMBER}}', '', '{{SIGNING_DATE}}', '', 'To: {{ADDRESSEE}}', 'Subject: {{SUBJECT}}', '', '{{CONTENT}}', '', 'AIESEC in {{LC}}', '{{PIC}}', '{{DEPT}}']
  }[name] || ['{{TYPE_OF_LETTER}}', 'No. {{NUMBER}}', '', '{{SIGNING_DATE}}', ''].concat(
    rows_('Fields').filter(f => f['Document'] === name).map(f => f['Question'] + ': {{' + f['Placeholder'] + '}}'), ['', 'AIESEC in {{LC}}', '{{PIC}} ({{DEPT}})']);
  const doc = DocumentApp.create('TEMPLATE - ' + name), body = doc.getBody();
  if (name === 'Certificate') body.setPageWidth(842).setPageHeight(595);
  text.forEach((line, i) => {
    const p = body.appendParagraph(line);
    if (i < 2 || name === 'Certificate') p.setAlignment(DocumentApp.HorizontalAlignment.CENTER);
    if (i === 0) p.setHeading(DocumentApp.ParagraphHeading.TITLE);
  });
  doc.saveAndClose();
  const root = DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('ROOT_ID'));
  const it = root.getFoldersByName('Templates');
  DriveApp.getFileById(doc.getId()).moveTo(it.hasNext() ? it.next() : root.createFolder('Templates'));
  return doc.getId();
}

/* ===================== HELPERS ===================== */

function book_() { return SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SHEET_ID')); }

function rows_(name) {
  const values = book_().getSheetByName(name).getDataRange().getValues(), head = values.shift();
  return values.filter(v => v.some(x => x !== '')).map(v => {
    const o = {};
    head.forEach((h, i) => { o[h] = String(v[i]).trim(); });
    return o;
  });
}

/** Stops text that starts like a formula from being run by Sheets. */
function cell_(v) { v = v === undefined || v === null ? '' : String(v); return /^[=+\-@]/.test(v) ? "'" + v : v; }

function append_(name, obj) { appendMany_(name, [obj]); }
function appendMany_(name, list) {
  if (!list.length) return;
  const sh = book_().getSheetByName(name), start = sh.getLastRow() + 1, short = start + list.length - 1 - sh.getMaxRows();
  if (short > 0) sh.insertRowsAfter(sh.getMaxRows(), short);
  sh.getRange(start, 1, list.length, SHEETS[name].length).setNumberFormat('@').setValues(list.map(o => SHEETS[name].map(h => cell_(o[h]))));
}

function update_(name, idCol, id, patch) { // finds the row by ID, so sorting the sheet is safe
  const sh = book_().getSheetByName(name), values = sh.getDataRange().getValues(), head = values[0], col = head.indexOf(idCol);
  const row = values.findIndex((v, i) => i > 0 && String(v[col]) === id);
  if (row === -1) throw new Error(id + ' was not found in ' + name);
  Object.keys(patch).forEach(k => sh.getRange(row + 1, head.indexOf(k) + 1).setValue(cell_(patch[k])));
}

function seed_(name, data) { if (!rows_(name).length) appendMany_(name, data.map(r => { const o = {}; SHEETS[name].forEach((h, i) => { o[h] = r[i]; }); return o; })); }
function settings_() { const o = {}; rows_('Settings').forEach(r => { o[r['Key']] = r['Value']; }); return o; }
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

function now_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss'); }
function clean_(s) { return String(s).replace(/\r/g, '').replace(/\{\{|\}\}/g, '').trim(); }
function esc_(s) { return String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'); }
function hash_(s) { return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)); }
function page_(html) {
  return HtmlService.createHtmlOutput('<style>body{font:16px Arial;max-width:640px;margin:32px auto;padding:0 16px}th{text-align:left;vertical-align:top;padding:6px 16px 6px 0}td{white-space:pre-wrap;padding:6px 0}button{font:inherit;padding:8px 20px}input{font:inherit;width:100%}</style>' + html).setTitle('Document approval');
}

function parseDate_(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return d.getMonth() === +m[2] - 1 && d.getDate() === +m[3] ? d : null;
}

function dateText_(d, lang) {
  const id = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  const en = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return d.getDate() + ' ' + (lang === 'ID' ? id : en)[d.getMonth()] + ' ' + d.getFullYear();
}

function roman_(n) { return ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'][n - 1]; }

/** Accepts 2500000, 2.500.000, 2,500,000 and Rp 2.500.000. Anything unclear, such as 2.5000, gives null. */
function parseAmount_(s) {
  const t = String(s).replace(/^rp\.?\s*/i, '').trim();
  return /^\d+$/.test(t) || /^\d{1,3}(\.\d{3})+$/.test(t) || /^\d{1,3}(,\d{3})+$/.test(t) ? Number(t.replace(/[.,]/g, '')) : null;
}

function rupiah_(n) { return 'Rp ' + String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }

function terbilang_(n) {
  const w = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];
  const say = x => {
    if (x < 12) return w[x];
    if (x < 20) return say(x - 10) + ' belas';
    if (x < 100) return say(Math.floor(x / 10)) + ' puluh ' + say(x % 10);
    if (x < 200) return 'seratus ' + say(x - 100);
    if (x < 1000) return say(Math.floor(x / 100)) + ' ratus ' + say(x % 100);
    if (x < 2000) return 'seribu ' + say(x - 1000);
    if (x < 1e6) return say(Math.floor(x / 1000)) + ' ribu ' + say(x % 1000);
    if (x < 1e9) return say(Math.floor(x / 1e6)) + ' juta ' + say(x % 1e6);
    if (x < 1e12) return say(Math.floor(x / 1e9)) + ' miliar ' + say(x % 1e9);
    return say(Math.floor(x / 1e12)) + ' triliun ' + say(x % 1e12);
  };
  return n === 0 ? 'nol' : say(n).replace(/\s+/g, ' ').trim();
}
