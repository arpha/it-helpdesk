# Rencana Desain Mobile-First: Form Penyelesaian Tiket (`/public/ticket-complete/[token]`)

Dokumen ini merinci rencana desain antarmuka (*UI/UX*) yang ramah handphone (layar 360px–430px) untuk halaman penyelesaian tugas teknisi agar mudah diisi dengan satu tangan di lapangan.

---

## 1. Prinsip Desain Mobile-First
1. **Ukuran Sentuh Nyaman (*Thumb-Friendly*)**:
   - Semua tombol, pilihan kategori, dan input memiliki tinggi minimal **44–48px**.
   - Ukuran font input minimal **16px (`text-base`)** agar Safari/Chrome di iPhone & Android tidak otomatis melakukan *zoom-in* saat mengetik.
2. **Bottom Sheet Picker untuk Daftar Panjang**:
   - Dropdown panjang (daftar **Sparepart/Barang Gudang** dan **Aset Terkait**) sebaiknya dibuka sebagai **Bottom Sheet** (muncul dari bawah setinggi ~75% layar) dengan kotak pencarian di atas, bukan dropdown kecil yang terpotong keyboard HP.
3. **Sticky Bottom Action Bar**:
   - Tombol utama **"Selesaikan Tiket"** menempel di bagian bawah layar (*sticky footer* dengan `safe-area-inset-bottom`) sehingga teknisi tidak perlu scroll bolak-balik untuk submit.
4. **Ringkas & Bertahap (*Progressive Disclosure*)**:
   - Detail aduan panjang di awal disembunyikan dalam akordeon ringkas (*"Lihat detail keluhan"*), sehingga fokus layar langsung ke tindakan perbaikan.
   - Bagian **Aset Terkait** & **Sparepart** bersifat opsional dan ringkas, baru melebar saat teknisi mengetuk **+ Tambah Barang** atau **+ Beli Dadakan**.

---

## 2. Tata Letak Layar HP (Wireframe)

```text
+------------------------------------------+
|  [SI-MANTAP]   #2712847316   [IPSRS]     |  <- Compact Sticky Header
+------------------------------------------+
|  📍 Ruang Melati Lt. 2                   |
|  [WA] AC Ruang Melati tidak dingin       |  <- Kartu Ringkas Tiket
|  👷 Budi Santoso  •  ▾ Lihat detail      |
+------------------------------------------+
|  KATEGORI PEKERJAAN                      |
|  [Kelistrikan] [AC & HVAC] [Plumbing]    |  <- Chip / Pill sentuh cepat
|  [Bangunan]    [Gas Medis] [Lainnya]     |     (horizontal scroll / grid 2 kol)
+------------------------------------------+
|  TIPE PERBAIKAN                          |
|  [ Cuci AC & Pembersihan Filter     ▾ ]  |  <- Select besar 48px
+------------------------------------------+
|  CATATAN TINDAKAN *                      |
|  +------------------------------------+  |
|  | [Cepat] Cuci filter & cek freon    |  |  <- Chip template cepat (1-tap)
|  | [Cepat] Ganti komponen rusak       |  |
|  |                                    |  |
|  | Ketik tindakan yang dilakukan...   |  |  <- Textarea 16px
|  +------------------------------------+  |
+------------------------------------------+
|  SPAREPART / MATERIAL (Opsional)         |
|  +------------------+ +----------------+ |
|  | + Pilih Gudang   | | + Beli Dadakan | |  <- 2 Tombol besar sejajar
|  +------------------+ +----------------+ |
|  ┌────────────────────────────────────┐  |
|  │ Kapasitor AC 35uF     [-] 1 [+] 🗑️ │  |  <- Stepper - / + ramah jari
|  │ Stok: 0 → Beli Dadakan  Rp [85000] │  |
|  └────────────────────────────────────┘  |
+------------------------------------------+
|  [ ▾ Aset Terkait (Opsional) ]           |  <- Opsional collapsible
+------------------------------------------+
|  [     ✓  SELESAIKAN TIKET NOW      ]    |  <- Sticky Bottom Bar
+------------------------------------------+
```

---

## 3. Detail Peningkatan UX

### A. Quick-Tap Chips untuk Catatan & Kategori
- **Kategori** tampil sebagai tombol pill 2 kolom (atau chip) sehingga teknisi cukup **1x tap** tanpa membuka dropdown.
- **Template Catatan Cepat** di atas textarea (misal: *"Pengecekan & pengetesan fungsi normal"*, *"Perbaikan & pembersihan unit"*, *"Penggantian komponen rusak"*) — tap sekali langsung mengisi teks dan masih bisa diedit.

### B. Stepper Kuantitas (`-` `1` `+`)
- Mengganti input angka kecil yang susah diketik di HP menjadi tombol **`-` [angka] `+`** berukuran 40×40px per tombol agar mudah menambah/mengurangi jumlah barang dengan jempol.

### C. Bottom Sheet Pencarian Barang & Aset
- Saat mengetuk **+ Pilih Gudang** atau **Aset Terkait**, muncul *Bottom Sheet* penuh layar bawah dengan:
  - Input pencarian otomatis fokus (*16px*), tombol clear (`×`), dan daftar item berjarak lega (`py-3`) dengan info stok yang jelas (`Stok: 5 pcs` vs `Stok: 0 • Beli Dadakan`).

### D. Feedback & Konfirmasi Jelas
- Sebelum kirim jika ada **Beli Dadakan**, tampilkan ringkasan estimasi biaya total tepat di atas tombol submit.
- Setelah sukses, tampilkan layar sukses penuh dengan ringkasan tiket, daftar sparepart tercatat, dan status konfirmasi WA ke pemohon.

---

## 4. Tahapan Implementasi
- [ ] **Tahap 1 — Header, Ringkasan Akordeon & Sticky Submit Bar**
  - Rapikan kartu tiket menjadi ringkas + toggle detail, dan pindahkan tombol **Selesaikan Tiket** ke *sticky bottom bar* dengan dukungan `pb-safe`.
- [ ] **Tahap 2 — Kategori Pill, Template Catatan Cepat & Stepper Qty**
  - Ganti select kategori menjadi grid tombol pill sentuh cepat, tambah chip template catatan, dan ubah input qty sparepart menjadi tombol stepper `-` / `+`.
- [ ] **Tahap 3 — Bottom Sheet Searchable Picker**
  - Ubah `SearchableSelect` di mobile menjadi *Bottom Sheet Modal* agar tidak terpotong oleh keyboard virtual HP.
- [ ] **Tahap 4 — Uji Tampilan Layar HP (360px – 430px)**
  - Pastikan tidak ada horizontal overflow, font input ≥ 16px, dan seluruh alur nyaman dipakai dengan satu tangan.
