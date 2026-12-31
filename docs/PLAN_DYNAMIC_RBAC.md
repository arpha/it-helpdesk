# Rencana Pengembangan: Manajemen Hak Akses Role Dinamis (Dynamic RBAC)

Dokumen ini merinci rencana implementasi fitur **Pengaturan Role & Hak Akses Dinamis** agar **Admin** dapat membuat role baru, mengubah nama/deskripsi role, serta mengatur izin akses menu, halaman, dan aksi untuk setiap role langsung dari UI tanpa mengubah kode.

---

## 1. Kondisi Saat Ini & Masalah
- Saat ini, pembatasan akses masih *hardcoded* di beberapa tempat (terutama di `src/components/dashboard/sidebar.tsx`, `src/middleware.ts`, dan pengecekan `role` pada Server Actions).
- Setiap kali ada perubahan kebijakan (misalnya: *staff_ipsrs boleh mengakses Inventaris Laporan atau tidak*, *user biasa boleh akses QR Generator atau tidak*, *manager_it boleh hapus aset atau hanya lihat*), developer harus mengubah kode dan melakukan *deploy* ulang.

```mermaid
flowchart LR
    subgraph DB["Supabase (PostgreSQL)"]
        RL["roles (Role Bawaan & Role Kustom Baru)"]
        P["permissions (Katalog Fitur & Menu)"]
        RP["role_permissions (Mapping Role ↔ Permission)"]
        PR["profiles (role TEXT -> roles.slug)"]
    end

    subgraph Guard["Lapisan Enforcement"]
        UI["Sidebar & Tombol UI (usePermissions)"]
        MW["Middleware / Layout Route Guard"]
        SA["Server Actions (requirePermission)"]
    end

    subgraph Admin["Halaman Admin"]
        PAGE["/master/roles (Kelola Role + Matriks Permission)"]
        USERS["/master/users (Pilih Role Dinamis dari tabel roles)"]
    end

    Admin --> RL
    Admin --> RP
    P --> RP
    RL --> RP
    PR --> Guard
    RP --> Guard
```

---

## 2. Desain Database (`supabase/migrations/`)

### A. Tabel `roles` (Master Role Bawaan & Kustom)
Menyimpan daftar role secara dinamis agar Admin bisa menambah role baru (misal: `kepala_ruangan`, `gudang_atk`, `teknisi_elektromedis`, `auditor`):
- `id`: `UUID PRIMARY KEY`
- `slug`: `TEXT UNIQUE NOT NULL` — kode unik role (contoh: `admin`, `staff_ipsrs`, `gudang_atk`)
- `name`: `TEXT NOT NULL` — nama tampilan (contoh: `"Admin Gudang ATK"`)
- `description`: `TEXT` — keterangan tugas role
- `default_unit_scope`: `TEXT CHECK (default_unit_scope IN ('simrs', 'ipsrs'))` — opsional, mengunci unit atau `NULL` (fleksibel)
- `is_system`: `BOOLEAN NOT NULL DEFAULT false` — `true` untuk 6 role bawaan (`admin`, `user`, `staff_it`, `manager_it`, `staff_ipsrs`, `manager_ipsrs`) agar tidak terhapus
- `is_active`: `BOOLEAN NOT NULL DEFAULT true`
- `created_at` / `updated_at`: `TIMESTAMPTZ`

### B. Penyesuaian `profiles.role` (Enum → `TEXT` FK ke `roles.slug`)
- Saat ini `profiles.role` bertipe PostgreSQL `ENUM public.user_role`, sehingga tidak bisa menerima nama role baru secara dinamis dari aplikasi.
- Migrasi mengubah kolom `profiles.role` dari `user_role` menjadi `TEXT` dengan *foreign key* `REFERENCES public.roles(slug) ON UPDATE CASCADE` (mempertahankan seluruh data user yang sudah ada tanpa hilang).

### C. Tabel `permissions` (Katalog Hak Akses)
Menyimpan daftar izin granular yang tersedia di sistem:
- `id`: `UUID PRIMARY KEY`
- `code`: `TEXT UNIQUE NOT NULL` — identifier stabil (contoh: `menu.dashboard`, `tickets.view`, `tickets.create`, `tickets.edit`, `tickets.delete`, `tickets.complete`, `atk.purchase.approve`, `master.users.manage`, `master.roles.manage`)
- `name`: `TEXT NOT NULL` — label ramah pengguna (contoh: `"Lihat Semua Tiket"`)
- `module`: `TEXT NOT NULL` — pengelompokan modul (`Dashboard`, `Helpdesk`, `Inventaris & ATK`, `Manajemen Aset`, `Inventaris Laporan`, `SOP & Knowledge Base`, `Master Data`)
- `route_pattern`: `TEXT` — opsional, path URL terkait (contoh: `"/tickets"`, `"/atk/purchase"`) untuk proteksi rute otomatis
- `sort_order`: `INTEGER DEFAULT 0`

### D. Tabel `role_permissions` (Mapping Role ↔ Permission)
- `id`: `UUID PRIMARY KEY`
- `role_slug`: `TEXT NOT NULL REFERENCES public.roles(slug) ON UPDATE CASCADE ON DELETE CASCADE`
- `permission_code`: `TEXT NOT NULL REFERENCES public.permissions(code) ON DELETE CASCADE`
- `is_allowed`: `BOOLEAN NOT NULL DEFAULT false`
- `updated_by`: `UUID REFERENCES public.profiles(id)`
- `updated_at`: `TIMESTAMPTZ DEFAULT NOW()`
- `UNIQUE (role_slug, permission_code)`

### E. Seed Awal (Default Presets)
- Mengisi `roles` dengan 6 role bawaan (`is_system = true`) dan `role_permissions` awal sesuai aturan yang saat ini berjalan agar perilaku sistem tidak berubah saat migrasi pertama kali dijalankan.
- Role **`admin`** selalu memiliki akses penuh (*bypass* / terkunci aktif) pada modul pengaturan role agar Admin tidak pernah terkunci dari sistem (*anti-lockout*).

---

## 3. Arsitektur Aplikasi

### A. Helper Server & Client
1. **Server Helper (`src/lib/rbac-server.ts`)**:
   - `getPermissionsForRole(role)` — mengambil daftar `permission_code` yang diizinkan (dengan caching ringan / `unstable_cache` yang di-`revalidateTag("rbac")` setiap kali Admin menyimpan perubahan).
   - `hasPermission(permissionCode)` & `requirePermission(permissionCode)` — dipakai di Server Components dan Server Actions untuk validasi keamanan di sisi server.
2. **Client Hook (`src/hooks/api/use-permissions.ts`)**:
   - Menyediakan `can(permissionCode): boolean` dan `canAccessRoute(href): boolean` untuk menyembunyikan/menampilkan menu di `sidebar.tsx` serta tombol aksi (Tambah, Edit, Hapus, Approve) di halaman terkait.

### B. Halaman Pengaturan Admin (`/master/roles`) & Integrasi `/master/users`
Lokasi: `src/app/(dashboard)/master/roles/page.tsx` (khusus `admin`):
1. **Manajemen Role (Tambah / Edit / Nonaktifkan Role Baru)**:
   - Tombol **"+ Tambah Role Baru"** (isi Nama Role, Slug otomatis, Deskripsi, dan Default Unit Scope opsional `SIMRS` / `IPSRS` / `Fleksibel`, atau duplikasi izin dari role yang sudah ada sebagai template).
   - Role kustom (`is_system = false`) dapat diubah namanya atau dihapus (jika tidak sedang dipakai oleh user).
2. **Matriks Role × Hak Akses**:
   - Daftar/tab seluruh role aktif (bawaan maupun kustom baru).
   - Dikelompokkan per Modul (`Helpdesk`, `Aset`, `ATK & Pembelian`, `Laporan`, `SOP & KB`, `Master Data`).
   - Switch / Checkbox per hak akses + tombol **"Aktifkan Semua di Modul"** / **"Reset Default"**.
3. **Dropdown Role Dinamis di `/master/users`**:
   - Form Tambah/Edit User di `src/app/(dashboard)/master/users/` mengambil daftar pilihan role secara dinamis dari tabel `roles` sehingga role baru langsung bisa dipasangkan ke user.
4. **Audit Trail**:
   - Catat siapa dan kapan terakhir kali konfigurasi hak akses diubah.

---

## 4. Integrasi Bertahap pada Modul yang Ada
1. **Sidebar (`src/components/dashboard/sidebar.tsx`)**:
   - Mengganti logika `if (role === ...)` yang hardcoded menjadi pengecekan `can(item.permissionCode)` (tetap mempertahankan isolasi `unitScope` antara SIMRS & IPSRS).
2. **Proteksi Rute (`src/app/(dashboard)/layout.tsx` / `middleware.ts`)**:
   - Memeriksa `route_pattern` terhadap izin role aktif saat halaman diakses langsung melalui URL.
3. **Tombol Aksi & Server Actions**:
   - Modul utama (`tickets`, `assets`, `atk/items`, `atk/purchase`, `atk/requests`, `reports`, `master/users`) menggunakan `can(...)` di UI dan `requirePermission(...)` di Server Actions.

---

## 5. Tahapan Implementasi
- [ ] **Fase 1 — Skema Database & Seed RBAC**
  - Buat migrasi tabel `roles`, ubah `profiles.role` ke `TEXT` FK `roles(slug)` (aman bagi RLS & data eksisting), buat `permissions` + `role_permissions` beserta seed role & izin awal.
- [ ] **Fase 2 — Core RBAC Helper & Hook**
  - Update tipe `UserRole` menjadi dinamis (`string`), buat `src/lib/rbac.ts`, `src/lib/rbac-server.ts`, dan `src/hooks/api/use-permissions.ts`.
- [ ] **Fase 3 — Halaman Admin `/master/roles` & `/master/users`**
  - Bangun UI CRUD Role Baru + Matriks Pengaturan Hak Akses di `/master/roles`.
  - Perbarui dropdown role pada `/master/users` agar membaca daftar role dinamis dari tabel `roles`.
  - Tambahkan menu **"Role & Hak Akses"** di grup **Master Data** pada `sidebar.tsx` (khusus `admin`).
- [ ] **Fase 4 — Migrasi Sidebar, Route Guard & Modul Utama**
  - Hubungkan `sidebar.tsx`, proteksi rute dashboard, dan aksi-aksi utama ke sistem RBAC dinamis.
- [ ] **Fase 5 — Pengujian**
  - Uji skenario: matikan akses menu/aksi pada role tertentu (misal `staff_ipsrs` atau `user`), pastikan menu hilang dari sidebar, URL langsung diblokir, dan Server Action menolak eksekusi.
