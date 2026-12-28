// Each request owns a frozen copy of the template and an ordered roster.
function certificateFields_() {
  return [
    ['Certificate','Certificate template (Google Slides URL)','SLIDES_URL','TEXT','YES',
      'One slide with <<RECIPIENT>> and <<NUMBER>>. Use your own file and share it with the automation account (viewer, copying enabled).'],
    ['Certificate','Recipient data (Google Sheets URL)','SHEETS_URL','TEXT','YES',
      'Share your own spreadsheet with the automation account. Tab Recipients: Name | Role in A1:B1. Up to 300 rows.']
  ];
}

// For the original PM form only. Reuse the two existing items, preserving all other sections.
function migrateCertificateForm() {
  if (rows_('Requests').some(r=>r.Document==='Certificate' && ['APPROVED','PENDING_APPROVAL','FAILED'].includes(r.Status)))
    throw Error('Finish outstanding certificates before migration.');
  const form=FormApp.openById(PropertiesService.getScriptProperties().getProperty('FORM_ID'));
  const sh=book_().getSheetByName('Fields'), rows=sh.getDataRange().getValues();
  const edits=certificateFields_().map((field,i)=>{
    const previous=['RECIPIENT','ROLE'][i];
    const matches=rows.map((r,j)=>r[0]==='Certificate' && [previous,field[2]].includes(r[2]) ? j : -1).filter(j=>j>0);
    const items=form.getItems().filter(x=>[['Recipient names','Recipient role'][i],field[1]].includes(x.getTitle()));
    if(matches.length!==1 || items.length!==1) throw Error('Unexpected Certificate fields. Check the PM schema.');
    const item=items[0].getType()===FormApp.ItemType.PARAGRAPH_TEXT ? items[0].asParagraphTextItem() : items[0].asTextItem();
    return {item,field,row:matches[0]+1};
  });
  edits.forEach(({item,field,row})=>{
    item.setTitle(field[1]).setHelpText(field[5]).setRequired(true);
    sh.getRange(row,1,1,6).setValues([field]);
  });
  update_('Documents','Document','Certificate',{'Send DOCX':'NO',Mode:'PER_NAME'});
  form.setDescription('Certificates are delivered as PDFs. Other document formats depend on the document type.');
}

function certificateFile_(url,kind,email) {
  const m=/^https:\/\/docs\.google\.com\/(presentation|spreadsheets)\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]+)(?:[/?#][^\s]*)?$/.exec(url);
  if (!m || m[1]!==kind) throw Error('Invalid Google '+kind+' link.');
  const mime=kind==='presentation'?MimeType.GOOGLE_SLIDES:MimeType.GOOGLE_SHEETS;
  try {
    const file=DriveApp.getFileById(m[2]);
    if (!file.isTrashed() && file.getMimeType()===mime && file.getOwner().getEmail().toLowerCase()===email) return file;
  } catch (_) {}
  throw Error('Check '+kind+' access. Submit your own My Drive file and share it with the automation account.');
}

function certificateRoster_(sheet) {
  if(!sheet || sheet.getLastRow()<2 || sheet.getLastRow()>MAX_NAMES+1)
    throw Error('Use tab Recipients with 1 to '+MAX_NAMES+' entries in rows 2–301.');
  const rows=sheet.getRange(1,1,sheet.getLastRow(),2).getDisplayValues();
  const [a,b]=rows.shift().map(v=>v.trim().toLowerCase());
  if(a!=='name'||b!=='role') throw Error('Expected Name and Role in A1:B1.');
  const RECIPIENT=[],ROLES=[],seen=new Set();
  rows.forEach((r,i)=>{
    const [name,role]=r.map(v=>v.trim().replace(/\s+/g,' '));
    if(!name&&!role)return;
    if(!name||!role||/<<|>>|[{}]/.test(name+role))throw Error('Check Name and Role in row '+(i+2));
    const key=(name+'|'+role).toLowerCase();
    if(seen.has(key))throw Error('Row '+(i+2)+' repeats '+name+' ('+role+').');
    seen.add(key);
    RECIPIENT.push(name); ROLES.push(role);
  });
  if(!RECIPIENT.length)throw Error('No recipients found.');
  return {RECIPIENT,ROLES};
}

function prepareCertificate_(doc,data,email) {
  if(doc.Mode!=='PER_NAME')throw Error('Certificate mode must be PER_NAME.');
  const source=certificateFile_(data.SLIDES_URL,'presentation',email);
  const list=certificateFile_(data.SHEETS_URL,'spreadsheets',email);
  const sheet=SpreadsheetApp.openById(list.getId()).getSheetByName('Recipients');
  const roster=certificateRoster_(sheet);
  const payload={...roster,SLIDES_ID:source.getId(),SLIDES_VERSION:source.getLastUpdated().getTime()};
  if(JSON.stringify({...data,...payload}).length>47000)throw Error('Split the list into smaller batches.');
  checkCertificateSlide_(SlidesApp.openById(source.getId()));
  Object.assign(data,payload);
}

// Called only after duplicate detection. Keep snapshots private for retries.
function freezeCertificate_(data,requestId) {
  const source=DriveApp.getFileById(data.SLIDES_ID);
  const snapshot=source.makeCopy('Certificate template '+requestId,DriveApp.getRootFolder());
  try {
    if(source.getLastUpdated().getTime()!==data.SLIDES_VERSION)throw Error('Template changed.');
    checkCertificateSlide_(SlidesApp.openById(snapshot.getId()));
    data.SNAPSHOT_ID=snapshot.getId();
  } catch (err) {snapshot.setTrashed(true);throw err;}
}

function certificateValues_(doc,data,v) {
  const i=Number(doc['Doc ID'].split('-').pop())-1;
  if(!data.RECIPIENT[i] || !data.ROLES[i])throw Error('Missing recipient or role.');
  v.RECIPIENT=data.RECIPIENT[i];
  v.ROLE=data.ROLES[i];
  for(const k of ['ROLES','SLIDES_ID','SLIDES_VERSION','SNAPSHOT_ID','SLIDES_URL','SHEETS_URL'])delete v[k];
}

function certificatePdf_(id, values) {
  fillCertificate_(id,values);
  return DriveApp.getFileById(id).getAs(MimeType.PDF);
}

function checkCertificateSlide_(deck) {
  const slides = deck.getSlides();
  if (slides.length!==1) throw Error('Use exactly one certificate slide.');
  if (slides[0].getGroups().length || slides[0].getTables().length)
    throw Error('Use an image background and ungrouped text boxes only.');
  const content = slides[0].getShapes().map(s=>s.getText().asString()).join('\n');
  const allowed = ['RECIPIENT','NUMBER','ROLE','EVENT_NAME','EVENT_DATE','SIGNING_DATE','LC','DEPT','PIC','EVENT_DATE_ID','SIGNING_DATE_ID'];
  if (/<<|>>|\{\{|\}\}/.test(content.replace(/<<[A-Z_]+>>/g,''))) throw Error('Malformed placeholder');
  for (const key of ['RECIPIENT','NUMBER']) if (!content.includes('<<'+key+'>>')) throw Error('Missing <<'+key+'>>');
  for (const tag of content.match(/<<[^<>]*>>/g)||[]) if (!allowed.includes(tag.slice(2,-2))) throw Error('Unsupported placeholder '+tag);
}

function fillCertificate_(id,values) {
  const deck=SlidesApp.openById(id);
  checkCertificateSlide_(deck);
  Object.keys(values).forEach(k=>{
    deck.replaceAllText('<<'+k+'>>',clean_(values[k]),true);
  });
  if (deck.getSlides()[0].getShapes().some(s=>s.getText().asString().includes('<<'))) throw Error('Unresolved placeholder');
  deck.saveAndClose();
}
