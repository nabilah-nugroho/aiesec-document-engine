function validate_(a, email) {
  const errors = [], data = {};
  const lc = rows_('LCs').find(r => r['LC'] === a[Q.lc]);
  const doc = rows_('Documents').find(r => r['Document'] === a[Q.doc]);
  if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(email)) errors.push('Email address is missing or not valid');
  if (!lc) errors.push('Unknown LC');
  if (!doc) errors.push('Unknown document type');
  if (!rows_('Departments').some(r => r['Dept / Project'] === a[Q.dept])) errors.push('Unknown department or project');
  if (!a[Q.pic]) errors.push('PIC name is missing');
  if (lc && lc['Allowed Requesters']) {
    const allowed = emails_(lc['Allowed Requesters']);
    if (allowed.indexOf(email) === -1) errors.push('This email is not allowed to request documents for LC ' + lc['LC']);
  }
  const signing = parseDate_(a[Q.date]);
  if (!signing || Math.abs(signing - new Date()) > 366 * 86400000) errors.push('Signing date must be within one year of today');
  if (!doc) return { errors: errors, data: data, lc: lc, typeName: '', code: '' };

  let typeName = doc['Document'], code = doc['Code'], approval = doc['Approval'], total = 0;
  rows_('Fields').filter(f => f['Document'] === doc['Document']).forEach(f => {
    const v = clean_(a[f['Question']] || ''), key = f['Placeholder'];
    if (!v) { if (f['Required'] === 'YES') errors.push(f['Question'] + ' is missing'); data[key] = ''; return; }
    if (f['Type'] === 'DATE') {
      const d = parseDate_(v);
      if (!d) { errors.push(f['Question'] + ' is not a valid date'); return; }
      if (/^(END|DUE)_DATE$/.test(key) && signing && d < signing) errors.push(f['Question'] + ' is before the signing date');
      data[key] = dateText_(d, 'EN'); data[key + '_ID'] = dateText_(d, 'ID');
    } else if (f['Type'] === 'NAMES') {
      const names = v.split('\n').map(n => n.replace(/\s+/g, ' ').trim()).filter(String);
      const seen = {}, repeated = names.filter(n => { const k = n.toLowerCase(), hit = seen[k]; seen[k] = true; return hit; });
      if (repeated.length) errors.push('Repeated names: ' + repeated.join(', '));
      if (names.length > MAX_NAMES) errors.push('Too many names: ' + names.length + ' (maximum ' + MAX_NAMES + ')');
      data[key] = names;
    } else if (f['Type'] === 'ITEMS') {
      const lines = [];
      v.split('\n').filter(l => l.trim()).forEach((l, i) => {
        const p = l.split('|').map(x => x.trim()), qty = p.length === 3 ? parseAmount_(p[1]) : null, price = p.length === 3 ? parseAmount_(p[2]) : null;
        if (!p[0] || !qty || !price) { errors.push('Invoice line ' + (i + 1) + ' must be: description | quantity | unit price'); return; }
        total += qty * price;
        lines.push(p[0] + ' (' + qty + ' x ' + rupiah_(price) + ') = ' + rupiah_(qty * price));
      });
      data[key] = lines.join('\n'); data.TOTAL = rupiah_(total); data.TOTAL_WORDS = terbilang_(total) + ' rupiah';
      if (total >= 1e15) errors.push('Invoice total is too large');
    } else if (f['Type'] === 'LETTER_TYPE') {
      const t = rows_('LetterTypes').find(r => r['Type of Letter'] === v);
      if (!t) { errors.push('Unknown type of letter'); return; }
      typeName = v; code = t['Code']; approval = t['Approval']; data[key] = v;
    } else data[key] = v;
  });
  if (!code && !errors.length) errors.push('This document type has no code. Ask the admin to set it.');
  if (!errors.length && doc.Document === 'Certificate') {
    try { prepareCertificate_(doc,data,email); }
    catch (err) { errors.push(err.message); }
  }
  const needsApproval = approval === 'NEVER' ? false : approval === 'ABOVE' ? !total || total > Number(doc['Threshold'] || 0) : true;
  return { errors: errors, data: data, lc: lc, typeName: typeName, code: code, needsApproval: needsApproval };
}
