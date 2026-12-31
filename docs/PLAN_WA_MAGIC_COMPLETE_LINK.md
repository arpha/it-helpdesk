# Rencana Pengembangan: Link Sekali Pakai Penyelesaian Tiket via `#mangga` WhatsApp

Dokumen ini merinci rencana alur **Magic Link Sekali Pakai (One-Time Completion Link)** ketika teknisi membalas `#mangga` di WhatsApp: bot otomatis mengirim pesan pribadi (DM) ke teknisi berisi detail tiket beserta tautan khusus untuk menyelesaikan tiket dan menginput sparepart **tanpa perlu login**.

---

## 1. Alur Sistem (End-to-End)

```mermaid
sequenceDiagram
    participant T as Teknisi (WA Grup)
    participant W as Webhook WA (/api/whatsapp/webhook)
    participant DB as Supabase (tickets & ticket_action_tokens)
    participant DM as WhatsApp Pribadi Teknisi
    participant UI as Halaman Publik (/public/ticket-complete/[token])
    participant U as WhatsApp User / Pemohon

    T->>W: Balas "#mangga 2712847316"
    W->>DB: Update tiket -> assigned_to = teknisi, status = in_progress
    W->>DB: Generate & simpan token sekali pakai (expires 48 jam)
    W-->>DM: Kirim DM ke Teknisi saja: Detail Tiket + Link Sekali Pakai (tanpa balas grup)
    T->>UI: Klik link dari HP (tanpa login)
    UI->>DB: Validasi token (belum dipakai & belum expired)
    T->>UI: Isi catatan perbaikan, kategori, & sparepart/beli dadakan
    T->>UI: Klik "Selesaikan Tiket"
    UI->>DB: Jalankan completeTicketCore + tandai token used_at = NOW()
    UI-->>U: Kirim DM konfirmasi selesai ke User / Pemohon
```

---

## 2. Desain Keamanan & Database (`ticket_action_tokens`)

Agar link tetap aman meski diakses tanpa login:
1. **Tabel Baru `public.ticket_action_tokens`**:
   - `id`: `UUID PRIMARY KEY DEFAULT gen_random_uuid()`
   - `token_hash`: `TEXT UNIQUE NOT NULL` — hash SHA-256 dari token acak 32-byte (`crypto.randomBytes(32).toString("hex")`)
   - `ticket_id`: `UUID NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE`
   - `technician_id`: `UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE`
   - `expires_at`: `TIMESTAMPTZ NOT NULL` *(default 48 jam sejak `#mangga`)*
   - `used_at`: `TIMESTAMPTZ` *(NULL = belum digunakan)*
   - `created_at`: `TIMESTAMPTZ NOT NULL DEFAULT NOW()`
2. **Aturan Validasi Ketat**:
   - **Sekali Pakai (Atomic Lock)**: Saat form disubmit, token dikunci secara atomik (`used_at IS NULL AND expires_at > NOW()`). Setelah berhasil diselesaikan, link langsung hangus dan tidak bisa dibuka/disubmit ulang.
   - **Terikat Identitas Teknisi**: Halaman hanya bisa menyelesaikan 1 tiket tersebut atas nama `technician_id` yang melakukan `#mangga`, dan hanya menampilkan barang (`atk_items`) serta kategori (`ticket_categories`) milik `unit_scope` tiket tersebut.
   - **Tanpa Ekspos Data Sensitif**: Tidak membuka akses ke daftar tiket lain, daftar user, atau menu admin.

---

## 3. Perubahan pada Handler `#mangga` (`src/app/api/whatsapp/webhook/route.ts`)
Saat teknisi membalas `#mangga [ID]`:
1. Update tiket (`assigned_to = techProfile.id`, `status = "in_progress"`). **Tidak perlu membalas ke grup WA** agar grup tidak penuh notifikasi.
2. Buat token sekali pakai di `ticket_action_tokens` (berlaku **48 jam**).
3. Kirim **pesan WhatsApp pribadi (DM)** ke teknisi (`techProfile.whatsapp_phone`, atau fallback ke nomor pengirim `senderPhone` jika di profil kosong) berisi detail tiket dan link sekali pakai:
   ```text
   🛠️ *TUGAS TIKET UNTUK ANDA*

   🆔 *ID Tiket:* 2712847316
   📌 *Judul:* [WA] AC Ruang Melati tidak dingin
   📍 *Lokasi:* Ruang Melati Lt. 2
   👤 *Pelapor:* Ns. Rina
   📝 *Kendala:* AC menetes air dan tidak dingin

   👉 *Klik link berikut untuk menyelesaikan & input sparepart (Tanpa Login, berlaku 1x pakai / 48 jam):*
   https://it-helpdesk-sage.vercel.app/public/ticket-complete/<token>
   ```

---

## 4. Halaman Publik Mobile-First (`/public/ticket-complete/[token]`)
Lokasi: `src/app/public/ticket-complete/[token]/page.tsx`

### A. Tampilan Saat Token Tidak Valid / Sudah Dipakai / Kedaluwarsa
- Menampilkan kartu informasi yang jelas:
  - *"Link sudah digunakan — Tiket telah diselesaikan"* atau *"Link tidak valid / kedaluwarsa, silakan balas #mangga ulang di grup WA atau selesaikan melalui aplikasi."*

### B. Form Penyelesaian Tiket (Ramah Layar HP)
1. **Ringkasan Tiket (Read-only)**:
   - Kode tiket, judul, lokasi/ruangan, detail keluhan, dan nama teknisi penanggung jawab.
2. **Input Penyelesaian**:
   - **Catatan Solusi / Tindakan Perbaikan** *(wajib/opsional)*
   - **Kategori Tiket** (dinamis dari `ticket_categories` sesuai `unit_scope` tiket: SIMRS atau IPSRS)
   - **Tipe Perbaikan** (otomatis menyesuaikan kategori SIMRS / IPSRS)
   - **Aset Terkait** *(opsional, dropdown pencarian aset milik unit tersebut)*
   - **Suku Cadang / Sparepart Digunakan** *(opsional)*:
     - Pilih barang dari `atk_items` milik `unit_scope` tiket + jumlah.
     - Mendukung **Pembelian Dadakan** otomatis jika stok `0`/kurang atau tombol **+ Beli Dadakan (Baru)** jika barang belum ada di gudang.
3. **Aksi Submit (`POST /api/public/ticket-complete`)**:
   - Validasi ulang token (`used_at IS NULL`, `expires_at > NOW()`).
   - Jika ada sparepart kurang / barang baru, panggil `createEmergencyPurchaseForTicket`.
   - Panggil `completeTicketCore` dengan `performedByUserId = tokenRow.technician_id`.
   - Set `used_at = NOW()` pada `ticket_action_tokens`.
   - Kirim **DM konfirmasi selesai ke User / Pemohon** (mengambil nomor WA dari profil `requester_id` / `created_by`, atau dari baris `Pengirim (WA): +62...` di deskripsi tiket bila pelapor berasal dari aduan WA Group) berisi ringkasan solusi dan teknisi penyelesai.

---

## 5. Tahapan Implementasi
- [ ] **Fase 1 — Migrasi Tabel `ticket_action_tokens`**
  - Buat migrasi SQL untuk tabel `ticket_action_tokens` beserta index pada `token_hash` dan `ticket_id`.
- [ ] **Fase 2 — Helper Token & Integrasi `#mangga` WA**
  - Buat `src/lib/tickets/action-token.ts` (`createTicketActionToken`, `verifyTicketActionToken`, `consumeTicketActionToken`).
  - Update handler `#mangga` di `src/app/api/whatsapp/webhook/route.ts` untuk membuat token dan mengirim DM WA ke teknisi.
- [ ] **Fase 3 — API & Halaman Publik `/public/ticket-complete/[token]`**
  - Buat API `POST /api/public/ticket-complete` untuk memproses penyelesaian tiket + sparepart/pembelian dadakan.
  - Buat UI mobile-first `src/app/public/ticket-complete/[token]/page.tsx` dan komponen form-nya.
- [ ] **Fase 4 — Pengujian**
  - Uji alur: balas `#mangga` → terima DM berisi link → buka link di mode Incognito (tanpa login) → isi catatan + sparepart → submit → pastikan tiket jadi `resolved`, stok tercatat, dan saat link dibuka ulang muncul status *"Link sudah digunakan"*.
