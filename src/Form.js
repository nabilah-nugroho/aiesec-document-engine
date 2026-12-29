// A large form takes longer to build than one Apps Script run may last, and Google Forms sometimes fails
// partway. So it is built one section at a time, and a timed trigger carries on where the last run stopped.
const LOADED_AT = Date.now();
const MAX_BUILD_FAILURES = 5;

/** Rebuilds the form questions from the sheets. The form link stays the same. Returns false if it has to carry on later. */
function rebuildForm() { return buildForm_(true); }

function continueFormBuild() { buildForm_(false); }

function buildForm_(fresh) {
  const lock = LockService.getUserLock();
  if (!lock.tryLock(1000)) {
    if (fresh) throw new Error('The form is already being rebuilt. Try again in a few minutes.');
    return false;
  }
  try {
    const props = PropertiesService.getScriptProperties();
    const state = fresh ? { next: -1, failures: 0 } : JSON.parse(props.getProperty('FORM_BUILD') || 'null');
    if (!state) { scheduleBuild_(0); return true; }
    const docs = rows_('Documents'), fields = rows_('Fields');
    checkFields_(docs, fields);
    const form = FormApp.openById(props.getProperty('FORM_ID'));
    const save = () => props.setProperty('FORM_BUILD', JSON.stringify(state));
    save();
    scheduleBuild_(7 * 60 * 1000); // still resumes if Google stops this run outright
    try {
      try { form.setAcceptingResponses(false); } catch (_) {} // an unpublished form cannot be closed
      if (!buildSteps_(form, docs, fields, state, save)) return buildLater_();
    } catch (err) {
      state.failures++;
      save();
      log_('system', 'FORM_BUILD_ERROR', '', '', String(err.message || err));
      if (state.failures < MAX_BUILD_FAILURES) return buildLater_();
      props.deleteProperty('FORM_BUILD');
      scheduleBuild_(0);
      mail_(settings_().ADMIN_EMAIL, 'The request form could not be rebuilt', 'It is closed and incomplete. Run "Rebuild form from sheets" again.\n\n' + err.message);
      throw err;
    }
    props.deleteProperty('FORM_BUILD');
    scheduleBuild_(0);
    log_('system', 'FORM_BUILT', '', '', '');
    return true;
  } finally {
    lock.releaseLock();
  }
}

/** Replaces any pending continuation. A delay of 0 only removes it. */
function scheduleBuild_(ms) {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'continueFormBuild').forEach(t => ScriptApp.deleteTrigger(t));
  if (ms) ScriptApp.newTrigger('continueFormBuild').timeBased().after(ms).create();
}

function buildLater_() {
  scheduleBuild_(60 * 1000);
  try { SpreadsheetApp.getActive().toast('The form is still being built. It carries on by itself and stays closed until done.'); } catch (_) {}
  return false;
}

function checkFields_(docs, fields) {
  const reserved = Object.keys(Q).map(k => Q[k]), seen = {};
  fields.forEach(f => {
    const key = f['Document'] + '\n' + f['Question'];
    if (seen[key] || reserved.indexOf(f['Question']) !== -1) throw new Error('Question used twice for ' + f['Document'] + ': "' + f['Question'] + '".');
    seen[key] = true;
  });
  docs.forEach(d => { if (!fields.some(f => f['Document'] === d['Document'])) throw new Error('No Fields rows for document "' + d['Document'] + '".'); });
}

/** state.next is -1 while the old questions are removed, then the number of document sections already built. */
function buildSteps_(form, docs, fields, state, save) {
  const outOfTime = () => Date.now() - LOADED_AT > RUN_BUDGET_MS;
  const title = d => d['Document'] + ' details';

  if (state.next < 0) {
    // First to last: the branching question must go before the sections it points to.
    for (const item of form.getItems()) {
      if (outOfTime()) return false;
      form.deleteItem(item);
    }
    form.setCollectEmail(true).setAllowResponseEdits(false)
      .setDescription('Certificates are delivered as PDFs. Other formats depend on the document type.')
      .setConfirmationMessage('Received. Check your email: you will get the document, an approval notice, or a list of what to fix.');
    form.addListItem().setTitle(Q.lc).setChoiceValues(rows_('LCs').map(r => r['LC'])).setRequired(true);
    form.addListItem().setTitle(Q.dept).setChoiceValues(rows_('Departments').map(r => r['Dept / Project'])).setRequired(true);
    form.addTextItem().setTitle(Q.pic).setRequired(true);
    form.addDateItem().setTitle(Q.date).setHelpText('The month and year in the document number come from this date.').setRequired(true);
    form.addListItem().setTitle(Q.doc).setRequired(true);
    state.next = 0;
    save();
  }

  while (state.next < docs.length) {
    if (outOfTime()) return false;
    const i = state.next, d = docs[i];
    const items = form.getItems();
    const half = items.findIndex(x => x.getType() === FormApp.ItemType.PAGE_BREAK && x.getTitle() === title(d));
    if (half !== -1) items.slice(half).reverse().forEach(x => form.deleteItem(x)); // left by a run that stopped mid-section

    const page = form.addPageBreakItem().setTitle(title(d));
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
    state.next = i + 1;
    state.failures = 0;
    save();
  }

  const pages = form.getItems(FormApp.ItemType.PAGE_BREAK).map(x => x.asPageBreakItem());
  const picker = form.getItems(FormApp.ItemType.LIST).find(x => x.getTitle() === Q.doc).asListItem();
  picker.setChoices(docs.map(d => picker.createChoice(d['Document'], pages.find(p => p.getTitle() === title(d)))));
  try { form.setEmailCollectionType(FormApp.EmailCollectionType.VERIFIED); } // ownership and self-approval checks rely on this
  catch (err) { Logger.log('Set Settings > Responses > Collect email addresses to Verified yourself: ' + err.message); }
  try { if (!form.isPublished()) form.setPublished(true); } // newer forms start unpublished
  catch (err) { Logger.log('Open the form and press Publish yourself: ' + err.message); }
  form.setAcceptingResponses(true);
  return true;
}
