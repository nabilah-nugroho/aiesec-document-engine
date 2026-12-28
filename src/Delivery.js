/* ===================== 5. DELIVERY ===================== */

function deliverFinished_() {
  const docs = rows_('Register'), cfg = settings_();
  rows_('Requests').filter(r => r['Status'] === 'APPROVED').forEach(r => {
    const id = r['Request ID'], mine = docs.filter(d => d['Request ID'] === id);
    if (!mine.length || mine.some(d => d['Status'] === 'QUEUED')) return;
    const label = r['Type of Letter'] + ' (' + id + ')', failed = mine.filter(d => d['Status'] === 'FAILED');
    if (failed.length) {
      update_('Requests', 'Request ID', id, { 'Status': 'FAILED', 'Reason': failed.length + ' of ' + mine.length + ' documents failed' });
      log_('system', 'REQUEST_FAILED', id, '', failed[0]['Error']);
      mail_(cfg.ADMIN_EMAIL, 'Failed: ' + label, failed.length + ' of ' + mine.length + ' documents failed.\n\nFirst error: ' + failed[0]['Error'] + '\n\nFix the cause, then use Document Engine > Retry failed documents. Numbers already assigned are kept.');
      mail_(r['Email'], 'Delayed: ' + label, 'Something went wrong while making your document. The admin has been told, so please do not submit the form again.');
      return;
    }
    const ready = mine.filter(d => d['Status'] === 'DONE');
    if (!ready.length) return;
    if (MailApp.getRemainingDailyQuota() < 1) return; // stays APPROVED and is sent when quota returns
    const folder = folderFor_(r), numbers = ready[0]['Numbering'] + (ready.length > 1 ? ' to ' + ready[ready.length - 1]['Numbering'] : '');
    const note = r.Document === 'Certificate' ? '\nCertificates are provided as PDFs.' : '\n\nThe PDF is the official version. The Word file is for layout changes only: do not change the number, names, amounts or clauses. If those are wrong, submit a new request.';
    if (ready.length <= Number(cfg.MAX_ATTACHMENTS || 10)) {
      const files = [], it = folder.getFiles();
      while (it.hasNext()) files.push(it.next().getBlob());
      MailApp.sendEmail({ to: r['Email'], subject: 'Ready: ' + label, body: 'Your document is attached.\nNumber: ' + numbers + note, attachments: files, name: 'AIESEC Document Engine' });
    } else {
      folder.addViewer(r['Email']);
      MailApp.sendEmail({ to: r['Email'], subject: 'Ready: ' + label, body: ready.length + ' documents are ready.\nNumbers: ' + numbers + '\n\nDownload them here:\n' + folder.getUrl() + note, name: 'AIESEC Document Engine' });
    }
    update_('Requests', 'Request ID', id, { 'Status': 'DELIVERED' });
    log_('system', 'DELIVERED', id, '', ready.length + ' document(s)');
  });
}
