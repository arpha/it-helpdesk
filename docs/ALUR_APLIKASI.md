# 📘 Dokumen Alur Aplikasi SI-Mantap (IT Helpdesk & Asset Management)

> Dokumentasi resmi alur kerja (*workflow*), hak akses (*role*), integrasi eksternal, dan arsitektur modul aplikasi **SI-Mantap**.

---

## 1. Gambaran Umum Arsitektur

- **Frontend & Backend**: Next.js 16 (App Router, Server Actions, API Routes) + TypeScript + Tailwind CSS + shadcn/ui
- **Database, Auth, Storage, & Realtime**: Supabase (PostgreSQL, Row Level Security, Storage buckets, Realtime subscriptions)
- **Integrasi Eksternal**:
  - **WhatsApp (Fonnte)** — Bot interaktif tiket/peminjaman aset & notifikasi otomatis
  - **Google Drive API (OAuth2)** — Penyimpanan utama file lampiran *Inventaris Laporan* (fallback otomatis ke Supabase Storage)
  - **AI (Gemini / Groq & TTS)** — Asisten tiket, knowledge base, chat widget, dan text-to-speech
  - **Vercel Cron** — Penjadwalan otomatis harian (generate laporan rutin & pengingat deadline WA)

---

## 2. Alur Autentikasi & Hak Akses per Role

### Alur Login & Proteksi Route

```mermaid
flowchart TD
    A[User mengakses halaman] --> B{Route /public/* ?}
    B -- Ya --> C[Akses bebas tanpa login]
    B -- Tidak --> D{Sudah login Supabase Auth?}
    D -- Belum --> E[Redirect ke /login]
    D -- Sudah --> F[Cek profiles.role di Middleware]
    F --> G{Role === 'user' ?}
    G -- Tidak: admin / staff_it / manager_it --> H[Akses penuh sesuai fitur]
    G -- Ya: user --> I{Path diizinkan?}
    I -- /dashboard, /qr-generator, /reports/*, /settings/* --> J[Izinkan akses]
    I -- /master, /atk, /assets, /tickets, /sop, /knowledge-base --> K[Redirect ke /dashboard]
```

### Matriks Akses Menu Sidebar

| Grup Menu / Halaman | `admin` | `manager_it` | `staff_it` | `user` |
|---|:---:|:---:|:---:|:---:|
| **Dashboard** (`/dashboard`) | ✅ | ✅ | ✅ | ✅ |
| **Helpdesk → Semua Tiket** (`/tickets`) | ✅ | ✅ | ✅ | ❌ |
| **Helpdesk → QR Generator** (`/qr-generator`) | ✅ | ✅ | ✅ | ✅ |
| **Helpdesk → Konversi OCR** (`/tools/convert`) | ✅ | ✅ | ✅ | ❌ |
| **SOP & Pedoman** (`/sop`, `/knowledge-base`) | ✅ | ✅ | ✅ | ❌ |
| **Inventaris Laporan** (`/reports`, `/reports/schedules`, `/reports/calendar`) | ✅ | ✅ | ✅ | ✅ *(dengan Audit Log)* |
| **Master Data** (`/master/users`, `/master/locations`, `/master/fingerprints`, `/master/server-logbook`) | ✅ | ✅ | ✅ | ❌ |
| **Inventaris & ATK** (`/atk/*`) | ✅ | ✅ | ✅ | ❌ |
| **Manajemen Aset IT** (`/assets/*`) | ✅ | ✅ | ✅ | ❌ |

> **Sumber kode proteksi**: `src/lib/supabase/middleware.ts` & `src/components/dashboard/sidebar.tsx`.

---

## 3. Alur Executive Dashboard (`/dashboard`)

Halaman utama (`src/app/(dashboard)/dashboard/page.tsx`) menampilkan ringkasan *real-time* untuk pengambilan keputusan:
1. **SLA Legend Banner** — Panduan batas waktu penanganan tiket bagi teknisi.
2. **Action Center** — Daftar tiket *overdue*, barang stok habis (`0`), dan item menunggu persetujuan.
3. **Helpdesk Insights** — Analitik kinerja tiket & akar masalah (*root cause*).
4. **Asset Lifecycle** — Pemantauan masa pakai aset & perencanaan penggantian (*Capex*).
5. **Procurement Recommendations** — Estimasi anggaran pengadaan ulang ATK/sparepart dan tombol cepat **Buat Pengajuan PO** (otomatis membuat draft di `/atk/purchase`).

---

## 4. Alur Helpdesk & Tiket (`/tickets` + WhatsApp Bot)

### 4.1 Alur Tiket Web & Penugasan Otomatis

```mermaid
stateDiagram-v2
    [*] --> Open : Buat tiket (jika belum ada teknisi aktif)
    [*] --> InProgress : Buat tiket → Round Robin pilih teknisi IT
    Open --> InProgress : Assign ke teknisi (+ Notif WA)
    InProgress --> Resolved : Teknisi selesaikan (+ catatan & sparepart)
    Resolved --> Closed : Tiket ditutup
```

1. **Pembuatan Tiket**: Pelapor atau admin membuat tiket pada `/tickets` (atau via WhatsApp Webhook).
2. **Penugasan Round Robin** (`getRoundRobinTechnician` di `src/app/(dashboard)/tickets/actions.ts`):
   - Sistem mencari teknisi aktif (`staff_it` / `admin`) yang paling lama tidak mendapat giliran tiket, lalu langsung menugaskan dan mengubah status menjadi `in_progress`.
3. **Penggunaan Sparepart**:
   - Jika perbaikan memakai komponen (`ticket_parts`), sistem menyinkronkan otomatis ke `atk_requests` (status `approved`) agar stok dan histori barang keluar tetap tercatat akurat.
4. **Alat Bantu Helpdesk**:
   - **QR Generator** (`/qr-generator`): membuat, memberi tema/logo, dan mencetak QR Code kustom.
   - **Konversi OCR** (`/tools/convert`): mengekstrak teks dari Gambar atau PDF (maks. 5 halaman) via `tesseract.js` + `pdfjs-dist` dan mengekspornya ke `.docx`.

### 4.2 Alur Bot WhatsApp (`/api/whatsapp/webhook`)

Pegawai yang nomor WhatsApp-nya terdaftar di `profiles.whatsapp_phone` dapat mengirim pesan ke bot Fonnte:
- **Menu 1 (Buat Ticket Baru)** → Pilih Kategori (`hardware` / `software` / `data` / `network`) → Pilih Prioritas → Ketik Deskripsi → Tiket dibuat & notifikasi dikirim ke teknisi (dengan pengecekan jadwal jaga/shift di `shouldSendTechnicianNotification`).
- **Menu 2 (Cek Status Ticket)** → Menampilkan daftar tiket aktif milik pengirim.
- **Menu 3 (Pinjam Asset)** → Cari aset yang dapat dipinjam (`is_borrowable = true`) → Pilih lokasi peminjaman → Buat pengajuan peminjaman.
- **Menu 4 (Bantuan)** → Panduan perintah singkat bot.

---

## 5. Alur Inventaris Laporan (`/reports`)

> Fokus utama: **arsip terpusat** (agar tidak tercecer) dan **pengingat deadline** (agar tepat waktu), **tanpa alur review/revisi**.

### 5.1 Alur Status & Kelengkapan File

```mermaid
stateDiagram-v2
    [*] --> BelumSelesai : Dibuat manual / Auto-generate Jadwal Rutin
    BelumSelesai --> SedangDikerjakan : Opsional (masih menyusun)
    BelumSelesai --> Terlambat : Melewati deadline (otomatis di UI)
    SedangDikerjakan --> Terlambat : Melewati deadline (otomatis di UI)
    BelumSelesai --> Selesai : Review kelengkapan file (min. 1 file) → Tandai Selesai ✅
    SedangDikerjakan --> Selesai : Review kelengkapan file (min. 1 file) → Tandai Selesai ✅
    Terlambat --> Selesai : Upload file → Konfirmasi & Tandai Selesai ✅
```

1. **Pembuatan Laporan**: Semua role (termasuk `user`) dapat membuat laporan, menentukan kategori, prioritas, deadline, dan memilih PIC melalui **searchable combobox**.
2. **Upload Multi-File & Google Drive**:
   - Mendukung upload banyak file sekaligus (PDF, Word, Excel, PowerPoint, CSV, Gambar, maks. 50 MB/file).
   - File diunggah **langsung dari browser ke Google Drive** via Resumable Upload (`/api/reports/drive/upload-session` & `/api/reports/drive/finalize`), otomatis dirapikan ke folder `Root / Tahun / Kategori`.
   - Jika konfigurasi Google Drive belum diisi, sistem otomatis **fallback ke Supabase Storage** (`reports` bucket).
3. **Pratinjau Tanpa Download** (`ReportFilePreviewDialog`):
   - File Google Drive dibuka lewat native Google Drive preview; file Supabase Storage dirender sesuai format (PDF iframe, Zoomable Image, Tabel Excel via `xlsx`, atau Office/Google Docs Viewer untuk Word/PPT).
4. **Konfirmasi Kelengkapan Sebelum Selesai** (`ReportCompleteDialog`):
   - Saat menekan **Tandai Selesai**, sistem wajib memverifikasi minimal **1 file** telah diunggah. Jika kosong, sistem memblokir penyelesaian dan mengarahkan untuk upload file terlebih dahulu.
5. **Audit Trail Keamanan** (`report_logs`):
   - Setiap pembuatan, pengeditan (termasuk saat `user` mengedit laporan orang lain — disertai alasan wajib & JSON diff `before → after`), upload/hapus file, dan penandaan selesai direkam permanen beserta waktu dan IP address.

### 5.2 Alur Jadwal Laporan Rutin (`/reports/schedules`) & Otomasi Harian

1. Cukup mendaftarkan template laporan rutin sekali saja dengan pilihan frekuensi & batas waktu auto-generate default:
   - **Bulanan** (`monthly`): **H-28** sebelum deadline
   - **Triwulanan** (`quarterly`): **H-84** sebelum deadline
   - **Semesteran** (`semiannual`): **H-168** sebelum deadline
   - **Tahunan** (`yearly`): **H-336** sebelum deadline
2. **Vercel Cron Harian** (`/api/cron/report-reminders` — terjadwal di `vercel.json` pukul `01:00 UTC` / `08:00 WIB`):
   - **Langkah 1 (Auto-Generate)**: Membuat baris laporan baru di `reports` untuk jadwal aktif yang memasuki jendela `H-N` (anti-duplikat via kunci unik `schedule_id + period_key`).
   - **Langkah 2 (Notifikasi WA via Fonnte)**: Mengirim pesan WhatsApp ke PIC berdasarkan `profiles.whatsapp_phone` untuk laporan yang belum selesai pada titik:
     - **H-7** sebelum deadline (1×)
     - **H-3** sebelum deadline (1×)
     - **Sudah lewat deadline / Overdue** (1× saja per deadline)
   - Seluruh pengiriman dicatat di `report_reminder_logs` agar tidak terkirim ganda.
3. **Kalender Deadline (`/reports/calendar`)**: Tampilan kalender bulanan dengan indikator warna urgensi deadline per tanggal.

---

## 6. Alur Inventaris & ATK (`/atk/*`)

1. **Daftar Barang (`/atk/items`)**: Master item bertipe `consumable` atau `sparepart` (stok saat ini, `min_stock`, satuan, harga, status aktif, analitik 30/90 hari, serta prediksi stok).
2. **Permintaan Barang (`/atk/requests`)**:
   ```
   Pending ──▶ Approved (Notif WA ke pemohon) ──▶ Completed (Tanda tangan digital, stok berkurang, catat atk_stock_history OUT, terbit nomor surat SPB/YYYY/MM/XXXX)
          └──▶ Rejected (Notif WA + alasan)
   ```
   Surat pengeluaran barang dapat dicetak pada `/atk/requests/[id]/document`.
3. **Pengadaan Barang (`/atk/purchase`)**:
   ```
   Draft (bisa edit/hapus) ──▶ Process ──▶ Success (Input qty diterima, stok bertambah, catat atk_stock_history IN)
   ```
   Tersedia **Export Excel** (mencantumkan **Stok Tersedia Saat Ini**, **Pemakaian 30 Hari Terakhir**, jumlah pengajuan, dan total biaya) serta cetak surat pengajuan.
4. **Stock In / Stock Out** (`/atk/stock-in`, `/atk/stock-out`): Pencatatan manual barang masuk/keluar di luar alur pengajuan.
5. **Stock Opname (`/atk/stock-opname`)**: Membuat sesi (`SO-YYYY-XXXX`), input stok fisik vs sistem (selisih dihitung otomatis), lalu penyesuaian stok akhir.
6. **Laporan Pemakaian (`/atk/reports`)**: Grafik tren keluar/masuk, item teratas, pemakaian per lokasi, dan ekspor Excel multi-sheet.

---

## 7. Alur Manajemen Aset IT (`/assets/*`)

1. **Daftar & Kategori Aset** (`/assets`, `/assets/categories`): Pendataan kode aset, kategori, spesifikasi JSONB, kepemilikan (`purchase`/`rent`), status (`active`/`maintenance`/`damage`/`disposed`), penempatan (`locations`), QR code, status cetak stiker (`not_printed`/`printed`/`installed`), serta cetak massal (`/assets/print`). Halaman publik info aset tersedia di `/public/assets/[id]`.
2. **Pemeliharaan Aset (`/assets/maintenance`)**: Pencatatan riwayat servis (`repair`, `upgrade`, `cleaning`, `inspection`), biaya, teknisi pelaksana, dan jadwal pemeliharaan berikutnya.
3. **Peminjaman Aset (`/assets/borrowing`)**: Pengajuan peminjaman aset dengan `is_borrowable = true` (via web atau bot WA), pengecekan bentrok peminjaman aktif, notifikasi WA ke admin/staff IT, persetujuan, serah terima, dan pengembalian ke lokasi asal.
4. **Distribusi Aset (`/assets/distribution`)**: Pembuatan berita acara distribusi beberapa aset (`Baru`/`Bekas`) ke lokasi & penerima tertentu, disertai dokumen cetak serah terima (`/assets/distribution/[id]/document` atau `/distribution/[id]/document`) dengan penomoran otomatis (`SBBK-YYYYMM-XXX`).
5. **Laporan Aset (`/assets/reports`)**: Rekapitulasi dan laporan kondisi/distribusi aset IT.

---

## 8. Alur SOP, Knowledge Base, & Master Data

### SOP & Knowledge Base
- **Dokumen SOP (`/sop`)**: Unggah, kelola, dan pratinjau PDF SOP & pedoman kerja (`sop_documents` + bucket Storage `documents`).
- **Knowledge Base (`/knowledge-base`)**: Artikel panduan penanganan masalah IT (`knowledge_base_articles`), dapat dibuat manual atau dikonversi dari penyelesaian tiket, lengkap dengan modal bantuan AI (`/api/ai/knowledge-base`) dan log defleksi AI (`ai_deflection_logs`).

### Master Data & Halaman Publik
- **Data Pengguna (`/master/users`)**: Kelola profil, role, username, status aktif, nomor WhatsApp (`whatsapp_phone`), impor massal Excel, serta pengaturan suara kustom pada `/settings/profile`.
- **Lokasi & Unit (`/master/locations`)**: Master unit/ruangan rumah sakit (`locations`).
- **Mesin Fingerprint (`/master/fingerprints` & `/public/fingerprint/[machine]`)**:
  - Admin mengelola daftar mesin (`fingerprint_machines`) dan pemetaan pegawai.
  - Pegawai dapat mendaftar mandiri lewat QR Code / link publik `/public/fingerprint/[machine]` (mendapat ID acak tersedia & melihat daftar terdaftar dengan nama disensor untuk privasi).
- **Logbook Ruang Server (`/master/server-logbook` & `/public/server-logbook`)**:
  - Petugas IT atau vendor melakukan **Check-In / Check-Out** via QR Code di pintu ruang server (`/public/server-logbook`, mencatat suhu ruangan & tujuan akses).
  - Admin memantau statistik kunjungan aktif, rata-rata suhu, mencetak QR check-in, dan ekspor Excel di `/master/server-logbook`.

---

## 9. Ringkasan Endpoint API & Penjadwalan

| Endpoint / Route | Fungsi Utama |
|---|---|
| `/api/whatsapp/webhook` | Bot interaktif Fonnte (tiket, cek status, pinjam aset) |
| `/api/whatsapp/send` | Pengiriman pesan WA internal (dilindungi `INTERNAL_API_KEY`) |
| `/api/ai/ticket-assistant` | Asisten AI rekomendasi solusi & pencarian tiket terkait |
| `/api/ai/escalate-ticket` | Eskalasi percakapan chat widget menjadi tiket helpdesk |
| `/api/ai/knowledge-base` | Asisten AI penyusunan/pencarian Knowledge Base |
| `/api/ai/tts` | Konversi teks ke suara (*Text-to-Speech*) |
| `/api/assets/qr` & `/api/assets/[id]` | Generate QR & detail data aset |
| `/api/reports/drive/upload-session` & `/api/reports/drive/finalize` | Sesi Resumable Upload & aktivasi link Google Drive untuk laporan |
| `/api/cron/report-reminders` | Cron harian (`08:00 WIB`): generate jadwal laporan rutin & kirim WA pengingat deadline |
