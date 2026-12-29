/* ===================== SETUP ===================== */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Document Engine')
    .addItem('Import letter templates from a Drive folder', 'importTemplates')
    .addItem('Sync form questions from templates', 'syncFields')
    .addItem('Rebuild form from sheets', 'rebuildForm')
    .addItem('Check approvals and process queue now', 'runNow')
    .addItem('Create or update approval sheets', 'setupApprovalSheets')
    .addItem('Import missed form responses', 'importMissedResponses')
    .addItem('Retry failed documents', 'retryFailed')
    .addItem('Void selected Register row', 'voidSelected')
    .addToUi();
}

function runNow() { processQueue(); }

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

  repairHeaders_();

  const me = Session.getEffectiveUser().getEmail();
  let rootId = props.getProperty('ROOT_ID');
  if (!rootId) {
    rootId = DriveApp.createFolder('AIESEC Document Engine').getId();
    props.setProperty('ROOT_ID', rootId);
  }

  seed_('Settings', [
    ['ADMIN_EMAIL', me, 'Gets failure alerts, and approves when an LC has no other approver'],
    ['FORM_URL', '', 'Filled in by setup. This is the link to share with members'],
    ['ADMIN_APPROVAL_SHEET', '', 'Filled in by the script. Requests that an LC cannot decide itself'],
    ['ALLOW_SELF_APPROVAL', 'NO', 'YES lets a requester approve their own document. Testing only'],
    ['MAX_ATTACHMENTS', '10', 'Above this many documents, send a Drive folder link instead of attachments'],
    ['DUPLICATE_HOURS', '24', 'Block an identical request sent again within this many hours']
  ]);
  seed_('LCs', [['Surabaya', 'SBY'], ['Bandung', 'BDG'], ['Binus', 'BINUS']]);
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
    ...certificateFields_(),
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
    ['Certificate', 'CERTIFICATE', '', 'NEVER', '', 'NO', 'PER_NAME'],
    ['Other letter', '', '', 'NEVER', '', 'YES', 'SINGLE']
  ]);
  // Fill in only what is still blank, so running setup again never overwrites your settings.
  rows_('Documents').filter(d => d.Document !== 'Certificate' && !d['Template ID']).forEach(d => update_('Documents', 'Document', d['Document'], { 'Template ID': starterTemplate_(d['Document']) }));
  if (!settings_().ADMIN_EMAIL) update_('Settings', 'Key', 'ADMIN_EMAIL', { 'Value': me });

  let formId = props.getProperty('FORM_ID');
  if (!formId) {
    const form = FormApp.create('AIESEC Document Request');
    formId = form.getId();
    props.setProperty('FORM_ID', formId);
  }
  rebuildForm();
  update_('Settings', 'Key', 'FORM_URL', { 'Value': FormApp.openById(formId).getPublishedUrl() });

  ['Counters', 'AuditLog', 'Register', 'Requests'].forEach(n => {
    const sh = ss.getSheetByName(n);
    if (sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).length) return;
    const p = sh.protect().setDescription('Written by the script only');
    p.removeEditors(p.getEditors());
    if (p.canDomainEdit()) p.setDomainEdit(false);
  });
  setupApprovalSheets(); // also installs the triggers
  log_(me, 'SETUP', '', '', 'Setup finished');
  Logger.log('Form to share: ' + FormApp.openById(formId).getPublishedUrl());
}

function installTriggers_() {
  const formId = PropertiesService.getScriptProperties().getProperty('FORM_ID');
  ScriptApp.getProjectTriggers().filter(t => ['onFormSubmitted','processQueue'].includes(t.getHandlerFunction())).forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('onFormSubmitted').forForm(formId).onFormSubmit().create();
  ScriptApp.newTrigger('processQueue').timeBased().everyMinutes(5).create(); // new requests start at once; this picks up decisions and long batches
}
