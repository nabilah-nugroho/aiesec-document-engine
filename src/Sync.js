/* ===================== FORM QUESTIONS FROM TEMPLATES ===================== */

// A letter's own number. Only the first one found is filled automatically; a later one
// refers to another document (an addendum's contract number), so the form asks for it.
const OWN_NUMBERS = ['Letter_Number', 'Addendum_Number', 'Contract_Number', 'Invoice_Number'];
// Filled by the engine, so the form never asks for these.
const AUTO_TAGS = ['NUMBER', 'LC', 'DEPT', 'PIC', 'TYPE_OF_LETTER', 'SIGNING_DATE', 'SIGNING_DATE_ID', 'Date', 'Date_ID', 'LC_Full_Name'];
const DATE_TAG = /(date|deadline)$/i;
const PARAGRAPH_TAG = /address|terms|description|content|points|notes|obligations|actions|list|wording|reason|scope|agenda|deliverables|clause|objective|purpose|return/i;

function ownNumber_(tags) { return tags.indexOf('NUMBER') === -1 ? OWN_NUMBERS.find(k => tags.indexOf(k) !== -1) : undefined; }

/** Placeholder names in a template, in reading order, without repeats. */
function templateTags_(docId) {
  const doc = DocumentApp.openById(docId);
  const text = [doc.getHeader(), doc.getBody(), doc.getFooter()].filter(Boolean).map(p => p.getText()).join('\n');
  return Array.from(new Set((text.match(/<<[^<>]*>>/g) || []).map(t => t.slice(2, -2))));
}

/** The Fields rows one document needs. Rows that already exist are kept as the admin left them. */
function fieldsFor_(name, tags, old) {
  const existing = new Map(old.map(f => [f['Placeholder'], f]));
  const out = new Map();
  old.filter(f => f['Type'] === 'LETTER_TYPE').forEach(f => out.set(f['Placeholder'], f)); // also sets the number code
  const own = ownNumber_(tags);
  const items = tags.some(t => existing.has(t) ? existing.get(t)['Type'] === 'ITEMS' : /^items$/i.test(t));

  tags.forEach(tag => {
    // <<X_ID>> is the Indonesian form of date X, so both share one question.
    const base = tag.replace(/_ID$/, '');
    const isDate = existing.has(base) ? existing.get(base)['Type'] === 'DATE' : DATE_TAG.test(base);
    const key = base !== tag && isDate ? base : tag;
    if (existing.has(key)) { out.set(key, existing.get(key)); return; }
    if (AUTO_TAGS.indexOf(key) !== -1 || key === own || (items && (key === 'TOTAL' || key === 'TOTAL_WORDS'))) return;
    out.set(key, {
      'Document': name, 'Question': key.replace(/_/g, ' ').trim(), 'Placeholder': key,
      'Type': /^items$/i.test(key) ? 'ITEMS' : DATE_TAG.test(key) ? 'DATE' : PARAGRAPH_TAG.test(key) ? 'PARAGRAPH' : 'TEXT',
      'Required': /notes|attachment/i.test(key) ? 'NO' : 'YES', 'Help': ''
    });
  });
  return Array.from(out.values());
}

/** Rewrites the Fields rows from the <<placeholders>> in each template, then rebuilds the form. */
function syncFields() {
  importMissedResponses(); // rebuilding the form loses answers that were not imported yet
  const old = rows_('Fields'), synced = new Map(), problems = [];
  rows_('Documents').filter(d => d['Document'] !== 'Certificate' && d['Template ID']).forEach(d => {
    const name = d['Document'];
    try {
      const tags = templateTags_(d['Template ID']);
      if (!tags.length) { problems.push(name + ': no <<placeholders>> found, so its questions were not changed.'); return; }
      synced.set(name, fieldsFor_(name, tags, old.filter(f => f['Document'] === name)));
    } catch (err) {
      problems.push(name + ': could not read the template, so its questions were not changed. ' + err.message);
    }
  });

  const next = old.filter(f => !synced.has(f['Document'])).concat(...synced.values());
  const sh = book_().getSheetByName('Fields');
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).clearContent();
  appendMany_('Fields', next);
  const finished = rebuildForm();

  const message = 'Read ' + synced.size + ' template(s). ' +
    (finished ? 'The form is updated.' : 'The form is still being built. It carries on by itself and stays closed until done.') + (problems.length ? '\n\n' + problems.join('\n') : '');
  log_(Session.getActiveUser().getEmail(), 'SYNC_FIELDS', '', '', message);
  try { SpreadsheetApp.getUi().alert(message); } catch (_) { Logger.log(message); } // no dialog when run from the editor
}

/* ===================== LETTERS FROM A DRIVE FOLDER ===================== */

/** "12. Installment Letter Template.docx" -> "Installment Letter" */
function letterName_(fileName) {
  return fileName.replace(/\.docx$/i, '').replace(/^\s*\d+\.\s*/, '').replace(/\s*template\s*$/i, '').trim();
}

/** The LetterTypes row for a name, ignoring words such as "Letter" and "Surat". */
function letterType_(name, types) {
  const plain = s => s.toLowerCase().replace(/proofing/g, 'proof').replace(/\b(letter|surat)\b/g, '').replace(/\s+/g, ' ').trim();
  return types.find(t => plain(t['Type of Letter']) === plain(name));
}

/** Converts every letter in a Drive folder to a Google Doc and points its Documents row at it. */
function importTemplates() {
  const ui = SpreadsheetApp.getUi();
  const answer = ui.prompt('Import letter templates', 'Paste the link of the Drive folder that holds your letters.', ui.ButtonSet.OK_CANCEL);
  if (answer.getSelectedButton() !== ui.Button.OK) return;
  const link = answer.getResponseText().trim();
  const source = DriveApp.getFolderById((/folders\/([\w-]+)/.exec(link) || [null, link])[1]);
  const target = childFolder_(DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('ROOT_ID')), 'Templates');

  const files = [];
  const it = source.getFiles();
  while (it.hasNext()) {
    const f = it.next();
    if (f.getMimeType() === MimeType.GOOGLE_DOCS || f.getMimeType() === DOCX_MIME) files.push(f);
  }
  files.sort((a, b) => a.getName().localeCompare(b.getName(), 'en', { numeric: true }));

  const types = rows_('LetterTypes'), known = new Set(rows_('Documents').map(d => d['Document'])), done = new Set(), noCode = [];
  let added = 0, updated = 0;
  files.forEach(file => {
    const name = letterName_(file.getName());
    if (done.has(name)) return; // the folder has both the .docx and its Google Docs copy
    done.add(name);

    let id = file.getId();
    if (file.getMimeType() === DOCX_MIME) {
      const title = 'LETTER - ' + name, copies = target.getFilesByName(title); // reused, so edits made to it are kept
      id = copies.hasNext() ? copies.next().getId()
        : Drive.Files.create({ name: title, mimeType: MimeType.GOOGLE_DOCS, parents: [target.getId()] }, file.getBlob()).id;
    }

    if (known.has(name)) { update_('Documents', 'Document', name, { 'Template ID': id }); updated++; return; }
    const type = letterType_(name, types);
    if (!type) noCode.push(name);
    append_('Documents', { 'Document': name, 'Code': type ? type['Code'] : '', 'Template ID': id,
      'Approval': type ? type['Approval'] : 'ALWAYS', 'Threshold': '', 'Send DOCX': 'YES', 'Mode': 'SINGLE' });
    added++;
  });

  ui.alert('Added ' + added + ' and updated ' + updated + ' row(s) in Documents.' +
    (noCode.length ? '\n\nType a Code for: ' + noCode.join(', ') : '') +
    '\n\nCheck the Code and Approval columns, then run "Sync form questions from templates".');
}
