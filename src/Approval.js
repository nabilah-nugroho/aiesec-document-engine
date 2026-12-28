/* ===================== 2. APPROVAL SHEETS ===================== */

/**
 * Each LC has its own spreadsheet file, shared only with that LC's approvers and the admins.
 * That file is an inbox, not the record: the script reads back only Decision and Reason.
 * Documents are always made from the Requests sheet, so nothing an approver sees can change a document.
 */

const APPROVAL_TAB = 'Approvals';
const APPROVAL_HEAD = ['Request ID', 'Submitted', 'Document', 'Dept / Project', 'PIC', 'Requested by', 'Signing Date', 'Details', 'Decision', 'Reason', 'Status'];
const APPROVAL_FIRST_ROW = 3; // row 1 instructions, row 2 headings
const ADMIN_ROUTE = 'Admin sheet';
const LC_ROUTE = 'LC sheet';

/** Run once after installing this version, and again after adding LCs. Safe to repeat. */
function setupApprovalSheets() {
  if (!PropertiesService.getScriptProperties().getProperty('SHEET_ID')) throw new Error('Run setup first.');
  const started = Date.now();
  repairHeaders_();
  installTriggers_();
  const ran = withWorker_(() => {
    const cfg = settings_();
    if (!cfg.ADMIN_APPROVAL_SHEET) {
      const url = createApprovalFile_('Admin approvals');
      if ('ADMIN_APPROVAL_SHEET' in cfg) update_('Settings', 'Key', 'ADMIN_APPROVAL_SHEET', { 'Value': url });
      else append_('Settings', { 'Key': 'ADMIN_APPROVAL_SHEET', 'Value': url, 'What it does': 'Filled in by the script. Requests that an LC cannot decide itself' });
    }
    for (const lc of rows_('LCs').filter(r => r['LC'] && r['Code'] && !r['Approval Sheet'])) {
      if (Date.now() - started > RUN_BUDGET_MS) { Logger.log('Not finished yet. Run setupApprovalSheets again to create the rest.'); break; }
      createLcFile_(lc);
    }
    syncAccess_(started);
  });
  if (!ran) throw new Error('The engine is busy. Wait a few minutes, then run this again.');
  const left = rows_('LCs').filter(r => r['LC'] && r['Code'] && !r['Approval Sheet']).length;
  Logger.log(left ? left + ' LC(s) still have no approval sheet. Run setupApprovalSheets again.' : 'All approval sheets are ready. Links are in LCs > Approval Sheet.');
}

function createLcFile_(lc) {
  const url = createApprovalFile_('Approvals - ' + lc['Code'] + ' - ' + lc['LC']);
  update_('LCs', 'LC', lc['LC'], { 'Approval Sheet': url });
  return url;
}

function createApprovalFile_(title) {
  const ss = SpreadsheetApp.create(title), sh = ss.getSheets()[0].setName(APPROVAL_TAB), n = APPROVAL_HEAD.length;
  sh.getRange(1, 1, sh.getMaxRows(), n).setNumberFormat('@').setVerticalAlignment('top').setWrap(true);
  sh.getRange(1, 1).setWrap(false).setFontWeight('bold').setValue('Choose APPROVE or REJECT in the Decision column. A rejection needs a reason, so type that first. Decisions are picked up within about 5 minutes and are then final.');
  sh.getRange(2, 1, 1, n).setValues([APPROVAL_HEAD]).setFontWeight('bold').setFontColor('#ffffff').setBackground('#037EF3');
  sh.setFrozenRows(2);
  [130, 140, 150, 110, 120, 200, 100, 420, 110, 240, 220].forEach((w, i) => sh.setColumnWidth(i + 1, w));
  sh.getRange(APPROVAL_FIRST_ROW, 9, sh.getMaxRows() - APPROVAL_FIRST_ROW + 1, 1)
    .setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['APPROVE', 'REJECT'], true).setAllowInvalid(false).build());
  const file = DriveApp.getFileById(ss.getId());
  file.moveTo(childFolder_(DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('ROOT_ID')), 'Approval sheets'));
  file.setShareableByEditors(false); // approvers cannot pass access on
  lockSheet_(sh, []);
  return ss.getUrl();
}

/** Approvers can type only in Decision and Reason, and only on rows that are still waiting. */
function lockSheet_(sh, openRows) {
  const p = sh.getProtections(SpreadsheetApp.ProtectionType.SHEET)[0] || sh.protect().setDescription('Only Decision and Reason can be edited');
  p.removeEditors(p.getEditors());
  if (p.canDomainEdit()) p.setDomainEdit(false);
  p.setUnprotectedRanges(openRows.map(row => sh.getRange(row, 9, 1, 2)));
}

/* ---------- who decides ---------- */

/** Gmail ignores dots and +tags, so compare addresses the way Google does. */
function emailKey_(e) {
  const p = String(e).trim().toLowerCase().split('@');
  return /^(gmail|googlemail)\.com$/.test(p[1]) ? p[0].split('+')[0].replace(/\./g, '') + '@gmail.com' : p.join('@');
}

/**
 * Normally the LC's approvers decide in the LC's file. The admins decide in the admin file when
 * the LC has no approver, or when the requester is one of its approvers and could approve their own request.
 */
function approvalRoute_(lc, requester, cfg) {
  const self = String(cfg.ALLOW_SELF_APPROVAL).toUpperCase() === 'YES';
  const own = emails_(lc['Approver Emails']), isMe = x => emailKey_(x) === emailKey_(requester);
  if (own.length && (self || !own.some(isMe))) return { route: LC_ROUTE, emails: own };
  const admins = emails_(cfg.ADMIN_EMAIL).filter(x => self || !isMe(x));
  return admins.length ? { route: ADMIN_ROUTE, emails: admins } : null;
}

/** Matches each file's sharing to LCs > Approver Emails. Files whose list has not changed are not opened. */
function syncAccess_(started) {
  const props = PropertiesService.getScriptProperties(), all = props.getProperties(), cfg = settings_(), admins = emails_(cfg.ADMIN_EMAIL);
  const files = rows_('LCs').filter(r => r['Approval Sheet']).map(r => ({ name: r['LC'], url: r['Approval Sheet'], emails: emails_(r['Approver Emails']).concat(admins) }));
  if (cfg.ADMIN_APPROVAL_SHEET) files.push({ name: 'Admin', url: cfg.ADMIN_APPROVAL_SHEET, emails: admins });
  files.forEach(f => {
    const key = 'ACCESS_' + fileId_(f.url), want = {};
    f.emails.forEach(e => { want[emailKey_(e)] = e; });
    const signature = Object.keys(want).sort().join(',');
    if (all[key] === signature || Date.now() - started > RUN_BUDGET_MS) return;
    const problems = [], attempt = (what, fn) => { try { fn(); } catch (err) { problems.push(what + ': ' + err.message); } };
    attempt('open file', () => {
      const file = DriveApp.getFileById(fileId_(f.url)), owner = emailKey_(file.getOwner().getEmail()), have = {};
      file.getEditors().forEach(u => { have[emailKey_(u.getEmail())] = true; });
      file.getEditors().filter(u => !want[emailKey_(u.getEmail())] && emailKey_(u.getEmail()) !== owner).forEach(u => attempt('remove ' + u.getEmail(), () => file.removeEditor(u)));
      file.getViewers().filter(u => !want[emailKey_(u.getEmail())] && emailKey_(u.getEmail()) !== owner).forEach(u => attempt('remove ' + u.getEmail(), () => file.removeViewer(u)));
      Object.keys(want).filter(k => !have[k] && k !== owner).forEach(k => attempt('add ' + want[k], () => file.addEditor(want[k])));
    });
    props.setProperty(key, signature); // saved even after a problem, so the admin gets one email instead of one every run
    log_('system', problems.length ? 'ACCESS_PROBLEM' : 'ACCESS_UPDATED', '', '', f.name + (problems.length ? ': ' + problems.join('; ') : ''));
    if (problems.length) mail_(cfg.ADMIN_EMAIL, 'Check access: ' + f.name + ' approval sheet', 'Sharing could not be fully updated:\n\n- ' + problems.join('\n- ') + '\n\nFix it with the Share button here:\n' + f.url);
  });
}

/* ---------- moving requests and decisions ---------- */

function syncApprovals_(force) {
  const waiting = rows_('Requests').filter(r => r['Status'] === 'PENDING_APPROVAL');
  if (!waiting.length) return;
  waiting.filter(r => [LC_ROUTE, ADMIN_ROUTE].indexOf(r['Approver']) === -1).forEach(r => {
    try { sendToApprover_(r); } catch (err) { flagRequest_(r, 'Could not reach the approval sheet: ' + err.message); }
  });

  const groups = {};
  waiting.filter(r => [LC_ROUTE, ADMIN_ROUTE].indexOf(r['Approver']) !== -1).forEach(r => { const u = approvalUrl_(r); (groups[u] = groups[u] || []).push(r); });
  Object.keys(groups).forEach(url => {
    try { readDecisions_(url, groups[url], force); } catch (err) { groups[url].forEach(r => flagRequest_(r, 'Could not read the approval sheet: ' + err.message)); }
  });
}

function approvalUrl_(r) {
  return r['Approver'] === ADMIN_ROUTE ? settings_().ADMIN_APPROVAL_SHEET : rows_('LCs').find(x => x['LC'] === r['LC'])['Approval Sheet'];
}

function sendToApprover_(r) {
  const cfg = settings_(), lc = rows_('LCs').find(x => x['LC'] === r['LC']);
  if (!lc) throw new Error('LC ' + r['LC'] + ' is not in the LCs sheet');
  const to = approvalRoute_(lc, r['Email'], cfg);
  if (!to) throw new Error('no one other than the requester can approve this');
  const url = to.route === ADMIN_ROUTE ? cfg.ADMIN_APPROVAL_SHEET : lc['Approval Sheet'] || createLcFile_(lc);
  if (!url) throw new Error('run setupApprovalSheets first');
  syncAccess_(Date.now());

  const sh = approvalTab_(url), ids = approvalIds_(sh);
  if (ids.indexOf(r['Request ID']) === -1) { // already there if an earlier run stopped half-way
    const row = Math.max(sh.getLastRow() + 1, APPROVAL_FIRST_ROW);
    if (row > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), 200);
    sh.getRange(row, 1, 1, APPROVAL_HEAD.length).setNumberFormat('@').setValues([[r['Request ID'], r['Created'], r['Type of Letter'], r['Dept / Project'], r['PIC'],
      r['Email'], r['Signing Date'], details_(r), '', '', 'Waiting for decision'].map(cell_)]);
  }
  refreshLocks_(sh);
  SpreadsheetApp.flush();
  update_('Requests', 'Request ID', r['Request ID'], { 'Approver': to.route, 'Reason': '', 'Token Hash': '' }); // also ends any old email link
  r['Approver'] = to.route;
  log_('system', 'SENT_TO_APPROVER', r['Request ID'], '', to.route + ' ' + r['LC']);
  mail_(to.emails.join(','), 'Approval needed: ' + r['Type of Letter'] + ' (' + r['Request ID'] + ')', r['Email'] + ' asked for a ' + r['Type of Letter'] + ' for LC ' + r['LC'] + ' (' + r['Dept / Project'] + ').\n\nReview it in your approval sheet:\n' + url + '\n\nFind ' + r['Request ID'] + ', then choose APPROVE or REJECT.');
}

function readDecisions_(url, requests, force) {
  const props = PropertiesService.getScriptProperties(), id = fileId_(url);
  const changed = String(DriveApp.getFileById(id).getLastUpdated().getTime());
  if (!force && props.getProperty('SEEN_' + id) === changed) return; // nobody has touched it since the last look
  const sh = approvalTab_(url), ids = approvalIds_(sh);
  requests.forEach(r => {
    const i = ids.indexOf(r['Request ID']);
    if (i === -1) { update_('Requests', 'Request ID', r['Request ID'], { 'Approver': '' }); return; } // row was lost, so send it again next run
    const row = i + APPROVAL_FIRST_ROW, input = sh.getRange(row, 9, 1, 2).getValues()[0];
    const decision = String(input[0]).trim().toUpperCase(), reason = clean_(input[1]).slice(0, 300);
    if (decision !== 'APPROVE' && decision !== 'REJECT') return;
    if (decision === 'REJECT' && !reason) { sh.getRange(row, 11).setValue('Add a reason to reject'); return; }
    const status = decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
    const saved = withLock_(() => {
      const now = rows_('Requests').find(x => x['Request ID'] === r['Request ID']);
      if (!now || now['Status'] !== 'PENDING_APPROVAL') return false;
      if (status === 'APPROVED' && !rows_('Register').some(d => d['Request ID'] === r['Request ID'])) queueDocuments_(r['Request ID']);
      update_('Requests', 'Request ID', r['Request ID'], { 'Status': status, 'Reason': reason });
      return true;
    });
    if (!saved) return;
    log_(r['Approver'] + ' ' + r['LC'], 'REQUEST_' + status, r['Request ID'], '', reason);
    if (status === 'REJECTED') mail_(r['Email'], 'Rejected: ' + r['Type of Letter'] + ' request ' + r['Request ID'], 'Reason: ' + reason + '\n\nNo document was made and no number was used.');
  });
  refreshLocks_(sh);
  props.setProperty('SEEN_' + id, changed); // the time from before reading, so a decision made meanwhile is still noticed
}

/** Writes the final status on decided rows and leaves only waiting rows editable. */
function refreshLocks_(sh) {
  const master = {}, open = [];
  rows_('Requests').forEach(r => { master[r['Request ID']] = r['Status']; });
  approvalIds_(sh).forEach((id, i) => {
    const row = i + APPROVAL_FIRST_ROW, status = master[id];
    if (!id) return;
    if (status === 'PENDING_APPROVAL') { open.push(row); return; }
    if (!/^(Approved|Rejected|Closed)/.test(String(sh.getRange(row, 11).getValue())))
      sh.getRange(row, 11).setValue((status === 'REJECTED' ? 'Rejected' : status ? 'Approved' : 'Closed') + ' on ' + now_());
  });
  lockSheet_(sh, open);
}

function approvalTab_(url) {
  const sh = SpreadsheetApp.openById(fileId_(url)).getSheetByName(APPROVAL_TAB);
  if (!sh) throw new Error('the tab "' + APPROVAL_TAB + '" is missing');
  return sh;
}

function approvalIds_(sh) {
  const n = sh.getLastRow() - APPROVAL_FIRST_ROW + 1;
  return n < 1 ? [] : sh.getRange(APPROVAL_FIRST_ROW, 1, n, 1).getValues().map(v => String(v[0]).trim());
}

/** What the approver reads: the form questions with their answers. */
function details_(r) {
  const data = JSON.parse(r['Data']), lines = [];
  rows_('Fields').filter(f => f['Document'] === r['Document'] && f['Type'] !== 'LETTER_TYPE').forEach(f => {
    const v = data[f['Placeholder']];
    if (v) lines.push(f['Question'] + ': ' + (Array.isArray(v) ? v.join(', ') : v));
  });
  if (data.TOTAL) lines.push('TOTAL: ' + data.TOTAL);
  if (Array.isArray(data.ROLES)) lines.push('Recipients (' + data.RECIPIENT.length + '):\n' + data.RECIPIENT.map((n, i) => n + ' - ' + data.ROLES[i]).join('\n'));
  const text = lines.join('\n');
  return text.length > 40000 ? text.slice(0, 40000) + '\n[ Too long to show in full. Ask the admin for the rest. ]' : text;
}

/** Shows a problem in Requests > Reason and tells the admin once. The request stays pending and is tried again. */
function flagRequest_(r, message) {
  if (r['Reason'] === message) return;
  update_('Requests', 'Request ID', r['Request ID'], { 'Reason': message });
  log_('system', 'APPROVAL_PROBLEM', r['Request ID'], '', message);
  mail_(settings_().ADMIN_EMAIL, 'Approval problem: ' + r['Request ID'], message + '\n\nThe request is still pending and will be tried again automatically.');
}

function fileId_(url) {
  const m = /\/d\/([a-zA-Z0-9_-]+)/.exec(String(url));
  if (!m) throw new Error('not a valid spreadsheet link: ' + url);
  return m[1];
}
