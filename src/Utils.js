function now_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss'); }
function clean_(s) { return String(s).replace(/\r/g, '').replace(/\{\{|\}\}/g, '').trim(); }
function esc_(s) { return String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'); }
function hash_(s) { return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)); }
function page_(html) {
  return HtmlService.createHtmlOutput('<style>body{font:16px Arial;max-width:640px;margin:32px auto;padding:0 16px}th{text-align:left;vertical-align:top;padding:6px 16px 6px 0}td{white-space:pre-wrap;padding:6px 0}button{font:inherit;padding:8px 20px}input{font:inherit;width:100%}</style>' + html).setTitle('Document approval');
}

function parseDate_(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return d.getMonth() === +m[2] - 1 && d.getDate() === +m[3] ? d : null;
}

function dateText_(d, lang) {
  const id = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  const en = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return d.getDate() + ' ' + (lang === 'ID' ? id : en)[d.getMonth()] + ' ' + d.getFullYear();
}

function roman_(n) { return ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'][n - 1]; }

/** Accepts 2500000, 2.500.000, 2,500,000 and Rp 2.500.000. Anything unclear, such as 2.5000, gives null. */
function parseAmount_(s) {
  const t = String(s).replace(/^rp\.?\s*/i, '').trim();
  return /^\d+$/.test(t) || /^\d{1,3}(\.\d{3})+$/.test(t) || /^\d{1,3}(,\d{3})+$/.test(t) ? Number(t.replace(/[.,]/g, '')) : null;
}

function rupiah_(n) { return 'Rp ' + String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }

function terbilang_(n) {
  const w = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];
  const say = x => {
    if (x < 12) return w[x];
    if (x < 20) return say(x - 10) + ' belas';
    if (x < 100) return say(Math.floor(x / 10)) + ' puluh ' + say(x % 10);
    if (x < 200) return 'seratus ' + say(x - 100);
    if (x < 1000) return say(Math.floor(x / 100)) + ' ratus ' + say(x % 100);
    if (x < 2000) return 'seribu ' + say(x - 1000);
    if (x < 1e6) return say(Math.floor(x / 1000)) + ' ribu ' + say(x % 1000);
    if (x < 1e9) return say(Math.floor(x / 1e6)) + ' juta ' + say(x % 1e6);
    if (x < 1e12) return say(Math.floor(x / 1e9)) + ' miliar ' + say(x % 1e9);
    return say(Math.floor(x / 1e12)) + ' triliun ' + say(x % 1e12);
  };
  return n === 0 ? 'nol' : say(n).replace(/\s+/g, ' ').trim();
}
