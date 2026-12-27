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

