# Rencana Pengembangan: Berita Acara (BA) Penyelesaian Tiket & Tanda Tangan Pemohon

Dokumen ini merinci rencana fitur **Berita Acara (BA) Serah Terima / Penyelesaian Pekerjaan** yang muncul otomatis setelah tiket diselesaikan (baik melalui link mobile `/public/ticket-complete/[token]` maupun dari Web Dashboard), dilengkapi **tanda tangan digital pemohon** serta tampilan cetak BA resmi.

---

## 1. Tujuan & Alur Pengguna

Setelah teknisi menekan **"Selesaikan Tiket"**, sistem tidak langsung berhenti di pesan sukses biasa, melainkan langsung menampilkan **Berita Acara Penyelesaian Pekerjaan** yang siap ditandatangani oleh pemohon/user ruangan.

```mermaid
flowchart TD
    DONE["Teknisi klik Selesaikan Tiket (Mobile Link / Web)"]
    BA["Muncul Halaman / Modal Berita Acara (BA) Penyelesaian"]
    SIGN_OPT{"Cara Tanda Tangan Pemohon"}
    SIGN_NOW["1. Tanda Tangan Langsung di HP Teknisi (Serah Terima di Tempat)"]
    SIGN_WA["2. Kirim Link TTD via DM WhatsApp ke Pemohon (Jika Pemohon Tidak di Tempat)"]
    SAVE["Simpan Gambar TTD (Supabase Storage) + Nama Pemohon + Timestamp"]
    PRINT["Tampilan BA Resmi Siap Cetak / Download PDF (Cetak BA di /tickets & Link Publik)"]

    DONE --> BA --> SIGN_OPT
    SIGN_OPT -->|Pemohon ada di lokasi| SIGN_NOW --> SAVE --> PRINT
    SIGN_OPT -->|Pemohon sedang tidak di lokasi| SIGN_WA --> SAVE --> PRINT
```

---

## 2. Perubahan Database (`supabase/migrations/`)

Tambahkan kolom arsip Berita Acara pada tabel `public.tickets`:
- `ba_number`: `TEXT` — nomor surat BA otomatis, misal: `BA/IPSRS/2026/12/0042` (atau `BA/SIMRS/...` sesuai `unit_scope`)
- `requester_signed_name`: `TEXT` — nama terang pemohon/perawat/staf ruangan yang menandatangani BA
- `requester_signature_url`: `TEXT` — URL gambar PNG tanda tangan pemohon yang diunggah ke Supabase Storage bucket `images` (`ba_signatures/<ticket_id>_<ts>.png`)
- `requester_signed_at`: `TIMESTAMPTZ` — waktu resmi pemohon menandatangani BA
- `ba_sign_token_hash`: `TEXT` — hash token opsional apabila pemohon menandatangani BA secara terpisah lewat link DM WhatsApp (berlaku 7 hari, 1x pakai untuk TTD)

---

## 3. Desain Komponen & Halaman

### A. Komponen Canvas Tanda Tangan Ramah HP (`src/components/common/signature-pad.tsx`)
- Menggunakan HTML5 `<canvas>` dengan dukungan **Touch Events & Pointer Events** (`touch-action: none`) sehingga mulus digores dengan jari di layar HP maupun mouse di desktop.
- Fitur:
  - Input **Nama Terang Pemohon** (wajib diisi sebelum simpan TTD).
  - Tombol **Ulangi / Hapus** untuk mengosongkan kanvas.
  - Tombol **Simpan & Terbitkan BA**.

### B. Tampilan Berita Acara (BA) Setelah Tiket Selesai
1. **Pada Link Mobile (`/public/ticket-complete/[token]`)**:
   - Begitu form penyelesaian disubmit (`status = resolved`), halaman langsung beralih ke tampilan **Berita Acara (BA)** lengkap:
     - **Kop / Header BA**: Logo & Nama RS, Judul *"BERITA ACARA PENYELESAIAN PERBAIKAN & PEMELIHARAAN"*, Nomor BA, Tanggal & Jam.
     - **Detail Pekerjaan**: Kode Tiket, Unit/Ruangan (`location.name`), Pelapor, Keluhan Awal, Tindakan Perbaikan, Kategori & Tipe Perbaikan, Aset Terkait (jika ada), dan Tabel Sparepart/Material yang digunakan.
     - **Area Tanda Tangan**:
       - Kolom **Teknisi Pelaksana** (nama teknisi + status *"Diselesaikan secara elektronik"* + tanggal).
       - Kolom **Pemohon / Mengetahui Ruangan**:
         - Jika belum ditandatangani: muncul **Signature Pad** langsung di tempat + tombol alternatif **"Kirim Link TTD ke WA Pemohon"** (jika pemohon tidak ada di tempat).
         - Jika sudah ditandatangani: langsung tampilkan gambar tanda tangan pemohon, nama terang, dan waktu TTD, serta tombol **"Cetak / Simpan PDF (Print)"**.
2. **Halaman Cetak BA Khusus (`/public/ticket-ba/[id]` atau `/tickets/[id]/ba`)**:
   - Layout bersih A4 (`@media print` CSS) agar Admin/Manager atau pemohon bisa mencetak atau *Save as PDF* kapan saja dari tombol **"Lihat / Cetak BA"** pada detail tiket di Web Dashboard (`/tickets`).

---

## 4. API Endpoint Pendukung
1. **`POST /api/public/ticket-ba/sign`**:
   - Menerima `ticketId` + `token` (baik `completionToken` yang baru selesai maupun `baSignToken`), `signerName`, dan `signatureDataUrl` (PNG base64).
   - Mengunggah gambar PNG ke Supabase Storage (`images/ba_signatures/...`), mengupdate `requester_signature_url`, `requester_signed_name`, `requester_signed_at`, dan `ba_number` pada tabel `tickets`.
   - Mengirim pesan konfirmasi ringkas ke WA pemohon (jika ada nomor WA) bahwa Berita Acara telah ditandatangani & diterbitkan.
2. **Otomatis saat Kirim DM Selesai ke Pemohon**:
   - Pesan DM WhatsApp ke pemohon menyertakan tautan BA (`/public/ticket-ba/<ticketId>?sign=<baSignToken>` jika belum ditandatangani, atau link lihat BA jika sudah ditandatangani di tempat).

---

## 5. Tahapan Implementasi
- [ ] **Fase 1 — Migrasi Database BA**
  - Buat migrasi SQL untuk menambah `ba_number`, `requester_signed_name`, `requester_signature_url`, `requester_signed_at`, dan `ba_sign_token_hash` di tabel `tickets`.
- [ ] **Fase 2 — Komponen `SignaturePad` & Generator Nomor BA**
  - Buat `src/components/common/signature-pad.tsx` (ramah sentuh HP) dan helper `src/lib/tickets/ba-helper.ts`.
- [ ] **Fase 3 — Integrasi BA Setelah Selesai (Mobile Link + API Sign)**
  - Buat `POST /api/public/ticket-ba/sign` untuk simpan TTD pemohon.
  - Perbarui layar selesai pada `/public/ticket-complete/[token]` agar langsung memunculkan dokumen BA + area tanda tangan pemohon.
- [ ] **Fase 4 — Halaman Cetak BA & Tombol di Web `/tickets`**
  - Buat halaman `/public/ticket-ba/[token]` (atau `/tickets` detail modal) dengan layout cetak A4 resmi dan tombol **"Lihat / Cetak BA"** pada tiket berstatus `resolved`.
