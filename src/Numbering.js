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

