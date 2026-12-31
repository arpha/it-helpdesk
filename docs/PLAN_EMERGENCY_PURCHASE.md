# Rencana Pengembangan: Pembelian Dadakan Saat Stok Kosong

Dokumen ini merinci rencana penanganan **pembelian dadakan (emergency purchase)** apabila sparepart/material yang dibutuhkan saat menangani tiket (via **WhatsApp `#selesai`** maupun **Web**) ternyata **stoknya kosong (`0` / kurang)** atau **belum terdaftar di gudang (`atk_items`)**.

---

## 1. Masalah yang Diselesaikan
Saat teknisi di lapangan harus segera memperbaiki kerusakan (misalnya AC ruang rawat atau panel listrik), sering kali:
1. Barang yang dibutuhkan **stok sistemnya `0` / kurang** sehingga teknisi membeli langsung secara dadakan.
2. Barang yang dibeli **belum pernah terdaftar** di tabel `atk_items`.
3. Tanpa pencatatan pembelian dadakan, stok sistem menjadi tidak akurat/minus, pengeluaran dadakan tidak tercatat di `/atk/purchase`, dan riwayat biaya perbaikan aset terlewat.

```mermaid
flowchart TD
    START["Teknisi selesaikan tiket (#selesai / Web) dengan sparepart"]
    CHECK{"Stok di atk_items cukup?"}
    NORMAL["Alur Normal: catat ticket_parts + atk_requests (approved)"]
    BELI{"Pembelian dadakan?"}
    NEWITEM["Jika barang belum ada di atk_items: buat item baru (opsional/auto)"]
    PR["Buat atk_purchase_requests (status: 'success' / 'pending', tag: Pembelian Dadakan)"]
    STOCKIN["Catat stok masuk (atk_stock_history: 'in') sejumlah kekurangan"]
    STOCKOUT["Catat pemakaian tiket (ticket_parts + atk_requests approved)"]

    START --> CHECK
    CHECK -->|Stok >= qty| NORMAL
    CHECK -->|Stok < qty / Kosong / Baru| BELI
    BELI --> NEWITEM --> PR --> STOCKIN --> STOCKOUT
```

---

## 2. Skenario Alur Penggunaan

### Skenario A — Otomatis Saat `#selesai` di WhatsApp (atau Web) Jika Stok Kurang
Ketika teknisi mengirim `#selesai <ID> ganti MCB 16A 2 pcs` dan sistem mendeteksi `stock_quantity < 2`:
- **Mode 1 — Auto-Log Pembelian Dadakan (Jika teknisi menyertakan kata kunci / harga)**:
  - Contoh: `#selesai 2712847316 beli dadakan MCB 16A 2 pcs Rp90000` atau `#selesai 2712847316 ganti MCB 16A 2 pcs #dadakan`
  - Sistem otomatis:
    1. Membuat record di `atk_purchase_requests` dengan judul `[Pembelian Dadakan] Tiket #<ID>`, `unit_scope` sesuai tiket, dan status `success` (atau `pending_reimburse` jika perlu verifikasi keuangan/manager).
    2. Menambahkan item ke `atk_purchase_items` sejumlah kekurangan (`qty - stock_quantity`, atau seluruh `qty` jika stok `0`) dengan harga satuan dari input WA (atau harga master `atk_items`).
    3. Menambah stok masuk (`atk_stock_history` tipe `in`) agar stok tidak minus sebelum dipotong oleh `atk_requests` (`approved`) untuk tiket tersebut.
- **Mode 2 — Tanpa Kata Kunci `#dadakan` (Peringatan + Instruksi 1 Klik/Balas)**:
  - Tiket tetap diselesaikan, dan balasan WA memberi tahu:
    ```text
    ⚠️ Stok MCB 16A di sistem tidak cukup (Stok: 0, Dipakai: 2).
    Jika beli dadakan, balas:
    #dadakan 2712847316 MCB 16A x2 90000
    ```

### Skenario B — Perintah Langsung `#dadakan` / `#belidadakan` via WhatsApp
Untuk pembelian dadakan kapan saja (bahkan sebelum tiket selesai):
- Format: `#dadakan [ID Tiket opsional] <nama barang> <qty> [total/harga]`
- Contoh: `#dadakan 2712847316 Kapasitor AC 35uF 1 pcs 85000`
- Jika barang belum ada di `atk_items`, sistem bisa:
  - **Opsi aman**: Membuat item baru di `atk_items` (`is_active: true`, `unit_scope` sesuai teknisi, `stock_quantity: 0`, `min_stock: 1`, `price: harga_satuan`) lalu langsung mencatat `atk_purchase_requests` + stok masuk.
  - Atau memasukkannya sebagai catatan di `atk_purchase_requests` untuk dilengkapi admin gudang.

### Skenario C — Form "Pembelian Dadakan" di Web (`/atk/purchase`)
- Tambahkan tombol / toggle **"Pembelian Dadakan (Urgent)"** pada halaman `/atk/purchase`:
  - Memungkinkan penginputan langsung **selesai (`success`)** beserta foto nota/struk (memanfaatkan `uploadPhoto` yang sudah ada di `src/app/(dashboard)/atk/purchase/actions.ts`), opsional ditautkan ke `ticket_id`, dan langsung menambah stok masuk tanpa harus melewati alur `draft → pending → process → success`.

---

## 3. Perubahan Database yang Diperlukan (Minimal)
Pada tabel `atk_purchase_requests`:
- Tambahkan kolom opsional:
  - `is_emergency BOOLEAN NOT NULL DEFAULT false` — penanda pembelian dadakan untuk filter & laporan audit.
  - `ticket_id UUID REFERENCES public.tickets(id) ON DELETE SET NULL` — menautkan pembelian dadakan ke tiket terkait.
  - `receipt_photo_url TEXT` (jika belum ada) — menyimpan foto struk/nota pembelian dadakan.

---

## 4. Keamanan & Kontrol Audit
1. **Validasi Role**: Hanya teknisi/staff aktif (`staff_it`, `manager_it`, `staff_ipsrs`, `manager_ipsrs`, `admin`) yang dapat memicu `#dadakan` dari nomor WA terdaftar.
2. **Batas Kewajaran / Notifikasi Manager**: Setiap pembelian dadakan otomatis mengirim notifikasi ringkas ke Manager unit (`manager_it` / `manager_ipsrs`) atau muncul di **Action Center Dashboard** untuk audit struk/reimburse.
3. **Anti-Stok Minus**: Karena stok masuk dicatat terlebih dahulu sejumlah kekurangan sebelum `atk_requests` (`approved`) memotong stok, saldo akhir di `atk_items.stock_quantity` tetap konsisten (`0` jika habis terpakai di tiket).

---

## 5. Tahapan Implementasi
- [ ] **Fase 1 — Migrasi Skema Ringan**
  - Tambah kolom `is_emergency` dan `ticket_id` pada `atk_purchase_requests`.
- [ ] **Fase 2 — Helper `createEmergencyPurchase`**
  - Buat `src/lib/atk/emergency-purchase.ts` untuk membuat `atk_purchase_requests` (`is_emergency: true`), `atk_purchase_items`, update stok masuk, dan (opsional) auto-create item baru jika belum ada di `atk_items`.
- [ ] **Fase 3 — Integrasi WhatsApp (`#selesai` + `#dadakan`)**
  - Dukung keyword `#dadakan` / parsing harga di `#selesai` dan tambahkan handler `#dadakan` di `src/app/api/whatsapp/webhook/route.ts`.
- [ ] **Fase 4 — UI Pembelian Dadakan di `/atk/purchase`**
  - Tambah mode **"Pembelian Dadakan"** di dialog buat pembelian (`/atk/purchase`) dengan badge `Dadakan` di daftar pembelian serta link ke tiket terkait.
