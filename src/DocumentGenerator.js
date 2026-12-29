function makeDocument_(doc, request) {
  const id = doc['Doc ID'], attempt = Number(doc['Attempts']) + 1;
  if (attempt > MAX_ATTEMPTS) { update_('Register', 'Doc ID', id, { 'Status': 'FAILED', 'Error': doc['Error'] || 'Stopped mid-way too many times' }); return; }
  update_('Register', 'Doc ID', id, { 'Attempts': String(attempt) }); // saved first, so a crash still counts
  let copy = null;
  try {
    const type = rows_('Documents').find(d => d['Document'] === request['Document']);
    const certificate = request.Document === 'Certificate';
    const templateId = certificate ? JSON.parse(request.Data).SNAPSHOT_ID : type && type['Template ID'];
    if (!templateId) throw new Error('No template is set for ' + request['Document']);
    const number = assignNumber_(doc, request);
    const name = (number.replace(/\//g, '-') + ' - ' + doc['Subject']).replace(/[\\/:*?"<>|\n]/g, ' ').slice(0, 140);
    const folder = folderFor_(request);

    copy = DriveApp.getFileById(templateId).makeCopy('WORKING ' + name, folder);
    const values = valuesFor_(doc, request, number);
    let pdf;
    if (certificate) {
      pdf = certificatePdf_(copy.getId(), values);
    } else {
      fillTemplate_(copy.getId(), values);
      pdf = exportDoc_(copy.getId(), 'pdf', MimeType.PDF);
    }
    const out = { PDF: saveFile_(folder, pdf, name + '.pdf'), DOCX: '' };
    if (!certificate && type['Send DOCX'] === 'YES') out['DOCX'] = saveFile_(folder, exportDoc_(copy.getId(), 'docx', DOCX_MIME), name + '.docx');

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
  if (request.Document === 'Certificate') certificateValues_(doc,data,v);
  const signed = { Date: dateText_(d, 'EN'), Date_ID: dateText_(d, 'ID'), LC_Full_Name: request['LC'] };
  Object.keys(signed).forEach(k => { if (!(k in v)) v[k] = signed[k]; }); // a Fields row of the same name wins
  return Object.assign(v, {
    NUMBER: number, LC: request['LC'], DEPT: request['Dept / Project'], PIC: request['PIC'], TYPE_OF_LETTER: request['Type of Letter'],
    SIGNING_DATE: dateText_(d, 'EN'), SIGNING_DATE_ID: dateText_(d, 'ID')
  });
}

function fillTemplate_(docId, values) {
  const doc = DocumentApp.openById(docId);
  const parts = [doc.getBody(), doc.getHeader(), doc.getFooter()].filter(Boolean);
  const own = ownNumber_((parts.map(p => p.getText()).join('\n').match(/<<[^<>]*>>/g) || []).map(t => t.slice(2, -2)));
  if (own && !(own in values)) values = Object.assign({ [own]: values.NUMBER }, values);
  parts.forEach(part => {
    Object.keys(values).forEach(key => {
      const value = String(values[key]) || ' ';
      let hit;
      const pattern = '<<' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '>>'; // findText takes a regex
      while ((hit = part.findText(pattern))) {
        const text = hit.getElement().asText(), start = hit.getStartOffset(), end = hit.getEndOffsetInclusive();
        text.insertText(end + 1, value); // keeps the placeholder's formatting
        text.deleteText(start, end);
      }
    });
  });
  const left = parts.map(p => p.getText()).join('\n').match(/<<[^<>]*>>|\{\{[^}]*\}\}/g);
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
    f = childFolder_(f, n);
  });
  return f;
}

function childFolder_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}
