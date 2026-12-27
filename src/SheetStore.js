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
