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
    .setDescription('Certificates are delivered as PDFs. Other formats depend on the document type.')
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
  try { form.setEmailCollectionType(FormApp.EmailCollectionType.VERIFIED); } // ownership and self-approval checks rely on this
  catch (err) { Logger.log('Set Settings > Responses > Collect email addresses to Verified yourself: ' + err.message); }
  try { if (!form.isPublished()) form.setPublished(true); } // newer forms start unpublished
  catch (err) { Logger.log('Open the form and press Publish yourself: ' + err.message); }
}
