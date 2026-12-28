# AIESEC Document Engine

Tim LC bisa mengajukan surat, invoice, atau sertifikat lewat satu Google Form. Engine memeriksa data, meminta persetujuan jika perlu, memberi nomor, lalu mengirim hasilnya ke email pengaju.

**Contoh** — Panitia mengirim satu desain Google Slides dan daftar 30 peserta. Engine membuat 30 PDF dengan nama, peran, dan nomor masing-masing. Panitia menerima satu tautan folder Drive dan membagikan sertifikat kepada peserta.

| Saya ingin… | Mulai di sini |
|---|---|
| Membuat sertifikat untuk acara | [Panduan panitia](#panduan-panitia) |
| Mencoba engine di akun sendiri | [Setup untuk developer](#setup-untuk-developer) |
| Mengecek pengajuan yang bermasalah | [Panduan admin](#panduan-admin) |
| Mengubah kode | [Peta kode](#peta-kode) |

## Alur dokumen

| Jenis di Form | Persetujuan awal | Hasil |
|---|---|---|
| LoA | Selalu | PDF dan DOCX |
| Invoice | Jika total **lebih dari** Rp1.000.000 | PDF dan DOCX |
| Certificate | Otomatis setelah validasi | Satu PDF per baris peserta |
| Other letter | Sesuai jenis di tab `LetterTypes` | PDF dan DOCX |

Admin dapat mengubah aturan awal di tab `Documents` dan `LetterTypes`. Pengajuan yang tidak valid tidak memakai nomor dokumen.

## Panduan panitia

### 1. Siapkan desain di Google Slides

Gunakan **satu slide**. Kalau desain dibuat di Canva, ekspor sebagai PNG tanpa nama dan nomor, lalu pasang sebagai latar slide. Tambahkan kotak teks biasa di atasnya. Jangan gabungkan objek dalam grup atau gunakan tabel.

Ketik penanda berikut persis seperti contoh. Engine akan mengganti teksnya pada salinan desain.

| Penanda | Diisi dengan |
|---|---|
| `{{RECIPIENT}}` **wajib** | Nama peserta |
| `{{NUMBER}}` **wajib** | Nomor sertifikat otomatis |
| `{{ROLE}}` | Peran peserta |
| `{{EVENT_NAME}}` | Nama acara |
| `{{EVENT_DATE}}` atau `{{EVENT_DATE_ID}}` | Tanggal acara dalam bahasa Inggris atau Indonesia |
| `{{SIGNING_DATE}}` atau `{{SIGNING_DATE_ID}}` | Tanggal tanda tangan dalam bahasa Inggris atau Indonesia |
| `{{LC}}`, `{{DEPT}}`, `{{PIC}}` | LC, departemen atau proyek, dan penanggung jawab |

Sisakan ruang untuk nama terpanjang. Teks yang sudah menyatu dengan gambar tidak bisa diganti.

### 2. Siapkan daftar di Google Sheets

Beri nama tab **Recipients**. Isi judul kolom di A1 dan B1 seperti contoh berikut.

| Name | Role |
|---|---|
| Dita Putri | Speaker |
| Raka Aditya | Participant |
| Dita Putri | Committee |

Contoh ini menghasilkan tiga PDF. Setiap baris yang terisi harus memiliki nama dan peran, meskipun desain tidak memakai `{{ROLE}}`. Baris kosong dilewati. Periksa duplikat karena dua baris identik juga menghasilkan dua sertifikat.

Gunakan baris 2 sampai 301 untuk maksimal 300 peserta. Jika data terlalu panjang, bagi daftar menjadi beberapa pengajuan.

### 3. Kirim dua tautan lewat Form

1. Gunakan akun Google yang memiliki kedua file di My Drive. Untuk file milik tim, buat salinan sendiri terlebih dahulu.
2. Bagikan kedua file kepada akun Google yang menjalankan otomatisasi. Minta alamatnya dari admin LC. Beri akses **Viewer** dan izinkan penyalinan Slides.
3. Buka Form dari admin, isi data LC, departemen, PIC, dan tanggal tanda tangan. Pilih **Certificate**.
4. Tempel tautan Slides di **Certificate template** dan tautan Sheets di **Recipient data**. Isi nama dan tanggal acara, lalu kirim.

Engine menyimpan daftar peserta dan salinan template saat pengajuan diterima. Perubahan pada file asli setelah itu tidak memperbarui antrean. Hubungi admin sebelum mengirim ulang agar nomor tidak terbit dua kali.

**Penerima email adalah pengaju.** Secara default, sampai 10 dokumen dikirim sebagai lampiran. Di atas itu, pengaju menerima tautan folder Drive.

## Setup untuk developer

Gunakan spreadsheet kosong dan project Apps Script khusus pengujian. Siapkan Git, Node.js, dan akun Google. Aktifkan [Google Apps Script API](https://script.google.com/home/usersettings).

### 1. Siapkan repo lokal

Jika repo sudah ada, buka foldernya dan lewati dua perintah pertama. Instal clasp hanya jika belum tersedia.

```powershell
git clone https://github.com/nabilah-nugroho/aiesec-document-engine.git
cd aiesec-document-engine
npm install -g @google/clasp
clasp login
```

### 2. Hubungkan ke project pengujian

Di spreadsheet kosong, buka **Extensions → Apps Script → Project Settings** dan salin **Script ID**. Di root repo, buat file lokal `.clasp.json` berisi konfigurasi berikut.

```json
{
  "scriptId": "GANTI_DENGAN_SCRIPT_ID_TEST",
  "rootDir": "src"
}
```

> Jika `.clasp.json` sudah ada, periksa targetnya sebelum melanjutkan. `clasp push` menulis kode ke project Google yang ditunjuk file ini. Gunakan folder repo terpisah jika konfigurasi yang ada mengarah ke project bersama. Simpan kredensial dan konfigurasi lokal di luar Git.

```powershell
clasp status
clasp push
```

### 3. Jalankan instalasi awal

1. Di editor Apps Script pengujian, pilih fungsi `setup`, klik **Run**, lalu izinkan akses. Jalankan sekali pada instalasi baru. Fungsi ini membuat tab, template, Form, dan trigger.
2. Muat ulang spreadsheet. Buka tab `Settings` untuk melihat `FORM_URL`. Periksa daftar LC dan departemen yang tersedia.
3. Di editor Google Form, atur **Settings → Responses → Collect email addresses → Verified**. Engine menggunakan email ini untuk memeriksa pemilik file. Periksa lagi setelah Form dibangun ulang.
4. Coba **Certificate** dengan dua baris peserta fiktif dan alamat sendiri. Pengujian ini tidak memerlukan deployment web app.
5. Periksa satu baris di `Requests` dan dua baris di `Register`. Tunggu antrean atau pilih **Document Engine → Process queue now**. Pastikan kedua PDF memiliki nomor berbeda, peran yang benar, dan desain asli tetap utuh.

**Upgrade dari Form lama** — Jika Form masih memakai kolom Recipient names dan Recipient role, selesaikan antrean sertifikat, hentikan sementara pengajuan, lalu cadangkan Form dan spreadsheet. Jalankan `migrateCertificateForm()` sekali untuk mengganti dua pertanyaan lama. Hindari menjalankan ulang `setup()` karena fungsi itu membangun ulang pertanyaan Form.

## Panduan admin

| Kebutuhan | Tempat mengecek |
|---|---|
| Alamat admin, URL Form, batas lampiran | `Settings` |
| Email approver dan pengaju yang diizinkan | `LCs` |
| Pilihan departemen, jenis surat, dan pertanyaan | `Departments`, `LetterTypes`, `Fields` |
| Template, aturan approval, dan format hasil | `Documents`. Certificate memakai link dari Form. |
| Status satu pengajuan | `Requests` → Status dan Reason |
| Nomor, file, dan error per dokumen | `Register` → Numbering, PDF, DOCX, Error |
| Riwayat proses dan nomor terakhir | `AuditLog` dan `Counters` |

### Jika proses berhenti

| Status | Tindakan |
|---|---|
| `INVALID` | Baca Reason. Periksa pemilik file, izin salin, nama tab, dan penanda wajib. Setelah diperbaiki, kirim ulang. |
| `DUPLICATE` | Cari ID pengajuan pertama di Reason dan cek statusnya. |
| `PENDING_APPROVAL` | Minta approver LC memeriksa emailnya. |
| `QUEUED` | Periksa trigger `processQueue` yang dijadwalkan tiap menit. |
| `FAILED` | Periksa Error di Register. Setelah penyebabnya diperbaiki, pilih **Document Engine → Retry failed documents** untuk memakai kembali nomor yang sudah terbit. |
| `DELIVERED` | Periksa inbox dan spam akun pengaju. |

### Sebelum dipakai bersama

- Untuk dokumen yang memerlukan approval, isi email approver di `LCs` dan URL web app berakhiran `/exec` di `Settings → WEB_APP_URL`.
- **Tautan approval memberi akses untuk mengambil keputusan.** Versi ini belum memverifikasi identitas orang yang membuka tautan. Manifest mengatur akses anonim dan eksekusi sebagai pemilik deployment. Tinjau pengaturan ini bersama admin sebelum deployment untuk data nyata. Jangan teruskan tautan approval.
- Batasi akses spreadsheet engine kepada admin tepercaya. Data peserta tersimpan di `Requests`. Salinan template bernama `Certificate template REQ-...` tersimpan di My Drive akun otomatisasi. Bersihkan sesuai kebijakan LC setelah proses pemeriksaan dan retry selesai.

## Peta kode

Semua modul berada di [src/](src/). Mulai dari file yang sesuai dengan perubahan yang ingin dibuat.

| Bagian | File |
|---|---|
| Konfigurasi dan instalasi | [Config.js](src/Config.js), [Setup.js](src/Setup.js) |
| Pertanyaan dan respons Form | [Form.js](src/Form.js), [Intake.js](src/Intake.js) |
| Validasi dan keputusan | [Validation.js](src/Validation.js), [Approval.js](src/Approval.js) |
| Template Slides dan daftar peserta | [Certificate.js](src/Certificate.js) |
| Antrean dan penomoran | [Queue.js](src/Queue.js), [Numbering.js](src/Numbering.js) |
| Template awal, pembuatan file, dan email | [StarterTemplates.js](src/StarterTemplates.js), [DocumentGenerator.js](src/DocumentGenerator.js), [Delivery.js](src/Delivery.js) |
| Operasi admin, penyimpanan, dan fungsi pendukung | [Admin.js](src/Admin.js), [SheetStore.js](src/SheetStore.js), [Runtime.js](src/Runtime.js), [Utils.js](src/Utils.js) |
