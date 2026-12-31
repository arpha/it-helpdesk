# Rencana Pengembangan: Dashboard TV Antrian IPSRS

Dokumen ini merinci rencana implementasi fitur **Dashboard TV Antrian IPSRS** (*Queue Display / Kiosk Mode*) yang menampilkan informasi tiket layanan **IPSRS (Sarana & Prasarana RS)** secara *real-time* untuk status **Masuk (`open`)**, **Proses (`in_progress`)**, dan **Selesai (`resolved`)**.

---

## 1. Tujuan & Konteks Arsitektur
- Sistem telah memisahkan data operasional **SIMRS** dan **IPSRS** menggunakan kolom `unit_scope` (`'simrs' | 'ipsrs'`).
- Halaman TV Antrian ini secara eksklusif memfilter data `unit_scope = 'ipsrs'` agar siap ditampilkan di layar TV ruang kerja IPSRS atau area pemantauan internal RS.
- Rute publik layar TV mengikuti pola halaman publik yang sudah ada (`src/app/public/...`) tanpa sidebar/header dashboard agar tampilan bersih 16:9.

```mermaid
flowchart LR
    subgraph DB["Supabase (PostgreSQL)"]
        T["tickets (unit_scope = 'ipsrs')"]
        TC["ticket_categories (unit_scope = 'ipsrs')"]
        L["locations"]
        P["profiles (Teknisi IPSRS)"]
    end

    subgraph API["Backend / Data Layer"]
        R["GET /api/public/ipsrs-queue"]
        RT["Supabase Realtime (postgres_changes)"]
    end

    subgraph UI["Frontend"]
        TV["/public/ipsrs-queue (Layar TV 3 Kolom)"]
        DASH["/dashboard (Tombol Buka Layar TV saat unitScope = ipsrs)"]
    end

    T --> R
    TC --> R
    L --> R
    P --> R
    R --> TV
    T -.-> RT -.-> TV
    DASH --> TV
```

---

## 2. Rute & Akses
1. **Rute Layar TV Publik (Full-Screen / Kiosk)**:
   - Path: `/public/ipsrs-queue` (`src/app/public/ipsrs-queue/page.tsx`)
   - Bebas dari chrome dashboard (tanpa sidebar & navbar).
   - **Keamanan & Privasi**: Hanya mengekspose data non-sensitif (ID/kode singkat tiket, judul keluhan, nama lokasi/ruangan, kategori, prioritas, nama teknisi, dan timestamp). Nomor telepon/WA pelapor dan catatan internal tidak ditampilkan.
2. **Integrasi di Dashboard IPSRS**:
   - Pada `src/app/(dashboard)/dashboard/page.tsx`, saat `unitScope === "ipsrs"`, tampilkan tombol **"Buka Layar TV Antrian"** di area header yang membuka `/public/ipsrs-queue` pada tab baru.
   - Opsional: Tambahkan item menu shortcut **"Layar TV Antrian"** di `src/components/dashboard/sidebar.tsx` khusus ketika `unitScope === "ipsrs"`.

---

## 3. Desain Tata Letak Layar TV (16:9 Full HD / 4K)
Menggunakan tema gelap kontras tinggi (*dark slate*) dengan tipografi besar agar mudah terbaca dari jarak 3–5 meter:

### A. Top Header Bar
- **Judul & Identitas**: `IPSRS — Antrian Layanan Sarana & Prasarana RS`
- **Ringkasan Counter Cepat**:
  - Total **Masuk** (`open`)
  - Total **Proses** (`in_progress`)
  - Total **Selesai Hari Ini** (`resolved`)
  - Indikator peringatan jika terdapat tiket berprioritas **Urgent** yang belum tertangani.
- **Status & Waktu**: Indikator status koneksi (`Live` / `Syncing`) + jam & tanggal digital *real-time* (WIB).

### B. Board 3 Kolom Utama
| Kolom | Filter Status | Urutan Tampil | Informasi per Kartu |
| :--- | :--- | :--- | :--- |
| **1. Tiket Masuk** *(Aksen Amber/Merah)* | `open` | Prioritas (`urgent` → `high` → `medium` → `low`), lalu terlama (`created_at ASC`) | Badge prioritas, kategori (`Kelistrikan`, `HVAC`, `Plumbing`, `Sipil`, `Gas Medis`, dll.), lokasi/ruangan, judul singkat, durasi tunggu & indikator SLA |
| **2. Sedang Diproses** *(Aksen Biru)* | `in_progress` | Prioritas tertinggi lalu terlama | Lokasi/ruangan, judul singkat, kategori, **nama teknisi IPSRS** (`assigned_to`), durasi penanganan berjalan & sisa SLA |
| **3. Selesai Hari Ini** *(Aksen Hijau/Emerald)* | `resolved` (`resolved_at >= 00:00` hari ini) | Terbaru selesai (`resolved_at DESC`) | Lokasi/ruangan, judul singkat, nama teknisi penyelesai, jam selesai, dan total waktu penyelesaian |

### C. Fitur Pendukung Layar TV
- **Auto-Paging per Kolom**: Jika jumlah kartu di satu kolom melebihi kapasitas tinggi layar (misal > 5 kartu), kolom berganti halaman otomatis setiap 8–10 detik dengan indikator `Hal X/Y`.
- **Highlight Kartu Baru / Berubah**: Animasi *pulse/glow* sementara saat ada tiket baru masuk atau berpindah status.
- **Bottom Ticker (Opsional)**: Teks berjalan untuk informasi SLA (`SLA_CONFIG`) dan tag pelaporan `#puntenIPSRS`.
- **Notifikasi Suara (Opsional, Toggleable)**: Tombol *Mute/Unmute* di sudut layar untuk bunyi chime singkat saat tiket `urgent` baru masuk.

---

## 4. Mekanisme Real-Time & Sinkronisasi
1. **Primary (Supabase Realtime)**:
   - Subscribe ke `postgres_changes` pada tabel `tickets` dengan filter `unit_scope=eq.ipsrs` untuk event `INSERT` dan `UPDATE`.
   - Saat event diterima, state board diperbarui langsung atau memicu *re-fetch* ringan ke API.
2. **Fallback (Polling Berkala)**:
   - `setInterval` setiap **20–30 detik** memanggil `GET /api/public/ipsrs-queue` agar layar TV tetap sinkron jika koneksi WebSocket di browser Smart TV terputus.

---

## 5. Kontrak Data & Struktur File

### A. Struktur File yang Direncanakan
```text
src/
├── app/
│   ├── api/
│   │   └── public/
│   │       └── ipsrs-queue/
│   │           └── route.ts                 # Endpoint JSON antrian IPSRS
│   ├── public/
│   │   └── ipsrs-queue/
│   │       ├── page.tsx                     # Server Component (initial SSR data)
│   │       └── _components/
│   │           ├── ipsrs-tv-board.tsx       # Client Component (3 kolom, realtime, auto-paging, jam)
│   │           └── ticket-queue-card.tsx    # Komponen kartu tiket ramah TV
│   └── (dashboard)/
│       └── dashboard/
│           └── page.tsx                     # Tambah tombol "Buka Layar TV Antrian" (khusus ipsrs)
```

### B. Ringkasan Payload `GET /api/public/ipsrs-queue`
- `updatedAt`: ISO timestamp server
- `summary`: `{ openCount, inProgressCount, resolvedTodayCount, urgentOpenCount }`
- `categories`: mapping `{ slug, name, color }` dari `ticket_categories` (`unit_scope = 'ipsrs'`)
- `queues`:
  - `incoming`: array tiket `open` (maks. 30 item)
  - `inProgress`: array tiket `in_progress` (maks. 30 item)
  - `resolvedToday`: array tiket `resolved` hari ini (maks. 15 item terbaru)

---

## 6. Tahapan Implementasi

- [ ] **Fase 1 — Backend & Data Layer**
  - Buat `src/app/api/public/ipsrs-queue/route.ts` menggunakan `createAdminClient()` dengan filter `unit_scope = 'ipsrs'`.
  - Pastikan hanya field publik yang dikembalikan dan hitung status SLA berdasarkan `SLA_CONFIG`.
- [ ] **Fase 2 — UI Layar TV (`/public/ipsrs-queue`)**
  - Buat `page.tsx` (SSR initial load) dan `ipsrs-tv-board.tsx` dengan layout 3 kolom responsif untuk layar 1080p/4K.
  - Buat `ticket-queue-card.tsx` dengan tipografi besar, badge prioritas/kategori, nama ruangan, dan nama teknisi.
  - Implementasikan jam digital real-time dan auto-paging per kolom.
- [ ] **Fase 3 — Real-Time, Fallback & Integrasi Dashboard**
  - Pasang Supabase Realtime subscription + polling fallback 20–30 detik.
  - Tambahkan efek highlight untuk tiket baru/berubah status dan tombol mute/unmute audio chime opsional.
  - Tambahkan tombol **"Buka Layar TV Antrian"** pada `src/app/(dashboard)/dashboard/page.tsx` saat `unitScope === "ipsrs"`.
- [ ] **Fase 4 — Pengujian**
  - Uji tampilan pada resolusi 1920x1080 (Full HD TV) dan kondisi banyak tiket (> 10 per kolom).
  - Uji perpindahan kartu secara *real-time* saat tiket dibuat (`open`), ditugaskan (`in_progress`), dan diselesaikan (`resolved`).
