# Rencana Pengembangan: Manajemen Aset AC (Beli vs Sewa) & Laporan Pemeliharaan Pihak Ketiga

Dokumen ini merinci solusi untuk studi kasus **IPSRS**: mengelola banyak unit **AC milik sendiri (Beli)** maupun **AC Sewa**, serta memastikan setiap pekerjaan **pemeliharaan oleh pihak ketiga (vendor)** tercatat rapi lengkap dengan foto bukti, rincian tindakan, biaya/kontrak, dan tanda tangan serah terima.

---

## 1. Masalah & Solusi Utama
| Masalah Saat Ini | Solusi yang Dirancang |
| :--- | :--- |
| Aset sudah memiliki status `ownership_status` (Beli vs Sewa), namun belum terhubung ke data **Vendor / Rekanan** & **Masa Kontrak Sewa**. | Manfaatkan kolom `ownership_status` yang sudah ada pada `assets`, lalu lengkapi dengan relasi `vendor_id`, `lease_start_date`, `lease_end_date`, dan `monthly_lease_cost`. |
| Teknisi pihak ketiga (vendor AC) datang cuci/service AC, tetapi tidak ada laporan tertulis/foto yang masuk ke sistem. | Sediakan **Portal Laporan Vendor via Scan QR Aset** (`/public/assets/[id]`) dengan validasi PIN vendor, input foto **Before/After ke Google Drive** (seperti Inventaris Laporan), serta tanda tangan teknisi vendor. |
| Tidak ada kontrol verifikasi dari IPSRS terhadap klaim pekerjaan vendor (misal untuk tagihan sewa atau invoice cuci AC). | Tambahkan alur **Verifikasi IPSRS (`pending_verification` → `verified`)** lengkap dengan preview foto dari Google Drive dan TTD vendor. |

```mermaid
flowchart TD
    QR["Vendor scan QR pada unit AC (/public/assets/[id])"]
    FORM["Klik 'Laporkan Pemeliharaan Vendor' -> isi PIN/Kode Vendor"]
    INPUT["Isi Jenis Service (Cuci/Freon/Perbaikan), Nama Teknisi Vendor, Foto Before/After, Catatan, & TTD Vendor"]
    DB["Simpan ke asset_maintenance (status: pending_verification)"]
    IPSRS["Staff / Manager IPSRS cek & Verifikasi di /assets/maintenance"]
    REPORT["Tercatat di Riwayat Aset, Jadwal Service Berikutnya, & Rekap Tagihan Vendor"]

    QR --> FORM --> INPUT --> DB --> IPSRS --> REPORT
```

---

## 2. Perubahan Skema Database (`supabase/migrations/`)

### A. Tabel `vendors` (Master Pihak Ketiga / Rekanan)
- `id`: `UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- `unit_scope`: `TEXT NOT NULL DEFAULT 'ipsrs'`
- `name`: `TEXT NOT NULL` *(misal: CV Sejuk Mandiri, PT Jaya HVAC)*
- `pic_name`: `TEXT` — nama penanggung jawab vendor
- `phone`: `TEXT` — nomor WA/HP vendor
- `service_pin`: `TEXT` — kode PIN singkat (4–6 digit) untuk validasi vendor saat input laporan via QR
- `is_active`: `BOOLEAN NOT NULL DEFAULT true`

### B. Penambahan Kolom pada `assets` (Memanfaatkan `ownership_status` yang Sudah Ada)
Kolom `ownership_status` (`purchase` / `rent`) sudah tersedia pada tabel `assets`, sehingga tidak perlu membuat kolom kepemilikan ganda. Cukup tambahkan:
- `vendor_id`: `UUID REFERENCES public.vendors(id) ON DELETE SET NULL` — vendor penyedia/pemelihara (khususnya untuk aset berstatus Sewa)
- `lease_start_date`: `DATE` — tanggal mulai sewa
- `lease_end_date`: `DATE` — tanggal berakhir kontrak sewa (untuk pengingat perpanjangan/pengembalian)
- `monthly_lease_cost`: `DECIMAL(15,2) DEFAULT 0` — biaya sewa bulanan (opsional, untuk analisis biaya Beli vs Sewa)

### C. Penambahan Kolom pada `asset_maintenance`
- `vendor_id`: `UUID REFERENCES public.vendors(id) ON DELETE SET NULL`
- `executor_type`: `TEXT NOT NULL DEFAULT 'internal' CHECK (executor_type IN ('internal', 'vendor'))`
- `vendor_technician_name`: `TEXT` — nama teknisi pihak ketiga yang mengerjakan
- `before_photo_url`: `TEXT` & `before_photo_drive_id`: `TEXT` — foto kondisi sebelum service (tersimpan di **Google Drive**)
- `after_photo_url`: `TEXT` & `after_photo_drive_id`: `TEXT` — foto kondisi sesudah service (tersimpan di **Google Drive**)
- `vendor_signature_url`: `TEXT` — tanda tangan teknisi vendor
- `verification_status`: `TEXT NOT NULL DEFAULT 'verified' CHECK (verification_status IN ('pending_verification', 'verified', 'rejected'))`
- `verified_by`: `UUID REFERENCES public.profiles(id) ON DELETE SET NULL`
- `verified_at`: `TIMESTAMPTZ`
- `work_order_number`: `TEXT` — nomor SPK / nota service pihak ketiga

---

## 3. Alur & Fitur Aplikasi

### A. Manajemen Aset (`/assets`) — Integrasi Vendor & Kontrak pada `ownership_status`
1. **Form Tambah/Edit Aset**:
   - Memanfaatkan pilihan `ownership_status` yang sudah ada (**Beli** vs **Sewa**).
   - Saat dipilih **Sewa**, tampilkan field tambahan: **Vendor Penyewa**, **Periode Sewa (Mulai – Berakhir)**, dan **Biaya Sewa/Bulan**.
2. **Tabel & Dashboard IPSRS**:
   - Tampilkan nama vendor & sisa masa kontrak pada aset berstatus Sewa.
   - Kartu ringkasan di Dashboard IPSRS: perbandingan jumlah AC Beli vs AC Sewa, serta peringatan kontrak sewa yang akan berakhir (< 30 hari).

### B. Portal Input Laporan Pihak Ketiga via QR Code Aset & Google Drive
Memanfaatkan QR Code yang sudah ditempel di tiap unit AC (`/public/assets/[id]`):
1. Pada halaman publik QR aset (`/public/assets/[id]`), tambahkan tombol **"Input Laporan Service Vendor"**.
2. **Validasi Ringan Tanpa Akun Login**:
   - Vendor memilih nama perusahaannya dan memasukkan **PIN Vendor** (4–6 digit) yang diberikan IPSRS.
3. **Upload Foto Before & After langsung ke Google Drive** *(mengikuti pola Inventaris Laporan di `src/lib/google-drive/client.ts`)*:
   - Buat endpoint khusus `/api/public/assets/maintenance-drive/upload-session` & `/api/public/assets/maintenance-drive/finalize` (tervalidasi PIN vendor + ID aset) yang mengunggah foto langsung ke folder Google Drive `Pemeliharaan Vendor / <Tahun> / <Nama Aset atau Ruangan>` via **Resumable Upload Session**, lalu menjadikannya *viewable* dan menyimpan URL + `drive_file_id` ke `asset_maintenance`.
   - Tidak membebani storage Supabase maupun limit payload serverless Vercel.
4. **Form Mobile-Friendly untuk Teknisi Vendor**:
   - **Jenis Pemeliharaan**: Cuci AC (*Cleaning*), Isi Freon, Perbaikan (*Repair*), Pengecekan (*Inspection*).
   - **Nama Teknisi Vendor** & **No. SPK / Nota**.
   - **Foto Before & Foto After** (langsung buka kamera HP → upload ke Google Drive).
   - **Catatan Kondisi / Suku Cadang Diganti** & **Biaya** *(otomatis Rp0 / Ditanggung Kontrak jika `ownership_status` aset = Sewa)*.
   - **Jadwal Service Berikutnya** *(misal otomatis +3 bulan untuk cuci AC rutin)*.
   - **Tanda Tangan Teknisi Vendor** (memakai `SignaturePad` yang sudah ada).
5. Setelah submit, record masuk ke `asset_maintenance` dengan status **`pending_verification`** dan notifikasi muncul ke IPSRS.

### C. Verifikasi & Rekap di `/assets/maintenance`
1. **Tab / Badge "Menunggu Verifikasi Vendor"**:
   - Staff/Manager IPSRS dapat melihat foto *before/after*, tanda tangan vendor, dan catatan pekerjaan.
   - Klik **"Verifikasi Laporan"** (atau **Tolak** dengan alasan) agar sah masuk ke rekap pemeliharaan.
2. **Laporan Rekap Pemeliharaan Pihak Ketiga (Siap Cetak / Export)**:
   - Filter per **Vendor**, per **Kepemilikan (Beli / Sewa)**, dan per **Bulan**.
   - Berguna sebagai lampiran validasi pembayaran tagihan cuci AC atau sewa bulanan ke bagian Keuangan RS.

---

## 4. Tahapan Implementasi
- [ ] **Fase 1 — Migrasi Database & Master Vendor**
  - Buat migrasi tabel `vendors` + kolom `vendor_id`, `lease_*` pada `assets` + kolom laporan vendor, `before_photo_drive_id`, `after_photo_drive_id`, dan verifikasi pada `asset_maintenance`.
  - Buat halaman/dialog kelola Master Vendor di `/assets/maintenance` atau `/master/vendors`.
- [ ] **Fase 2 — Update Manajemen Aset (`/assets`)**
  - Hubungkan field **Vendor** dan **Masa Sewa** pada opsi `ownership_status` (Sewa) yang sudah ada di `/assets`.
- [ ] **Fase 3 — Portal Laporan Vendor via QR & Google Drive (`/public/assets/[id]`)**
  - Buat endpoint Drive upload session + finalize untuk foto before/after vendor (menggunakan `src/lib/google-drive/client.ts`).
  - Buat form mobile-first laporan pemeliharaan pihak ketiga (validasi PIN vendor, upload foto ke Google Drive, `SignaturePad`, auto `pending_verification`).
- [ ] **Fase 4 — Verifikasi IPSRS & Rekap Vendor (`/assets/maintenance`)**
  - Tambah UI preview foto/TTD vendor, tombol **Verifikasi / Tolak**, dan filter laporan per vendor & kepemilikan (Beli/Sewa).
