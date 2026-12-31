# Rencana Pengembangan: Pencatatan Sparepart saat Penyelesaian Tiket via WhatsApp (`#selesai`)

Dokumen ini merinci rencana implementasi fitur **input & pemotongan stok sparepart/material** ketika teknisi menyelesaikan tiket melalui WhatsApp menggunakan perintah `#selesai`.

---

## 1. Tujuan & Konteks Arsitektur
- Saat ini, penyelesaian tiket via web (`completeTicket` di `src/app/(dashboard)/tickets/actions.ts`) sudah mendukung pencatatan `ticket_parts`, pembuatan `atk_requests` (`status: "approved"`) + `atk_request_items`, serta pencatatan biaya di `asset_maintenance`.
- Penyelesaian tiket via WhatsApp (`#selesai` di `src/app/api/whatsapp/webhook/route.ts`) saat ini baru mengubah status tiket menjadi `resolved` tanpa mencatat pemakaian sparepart.
- Dengan fitur ini, teknisi di lapangan (SIMRS maupun IPSRS) dapat langsung melaporkan sparepart yang dipakai dari WA, dan AI akan mencocokkannya dengan tabel `atk_items` sesuai `unit_scope` tiket.

```mermaid
flowchart TD
    WA["Teknisi kirim WA: #selesai 2712847316 Ganti MCB 16A 2pcs, kabel NYM 5m"]
    PARSE["Ekstraksi Teks: ID Tiket + Catatan + Kandidat Sparepart"]
    AI["AI / Fuzzy Matcher vs atk_items (unit_scope = ticket.unit_scope, is_active = true)"]
    CONF{"Semua item jelas & stok cukup?"}
    COMMIT["Simpan ticket_parts + atk_requests (approved) + atk_request_items + update ticket resolved"]
    AMBIGU["Simpan state konfirmasi / kirim daftar pilihan bernomor ke WA"]

    WA --> PARSE --> AI --> CONF
    CONF -->|Ya| COMMIT
    CONF -->|Perlu konfirmasi / ragu| AMBIGU
```

---

## 2. Format Perintah WhatsApp yang Didukung
Teknisi tetap bisa menggunakan gaya bahasa bebas maupun terstruktur:

1. **Bahasa Natural (Rekomendasi — Fleksibel untuk Teknisi)**:
   - `#selesai 2712847316 ganti kapasitor AC 2 buah dan freon R32 1 kaleng`
   - `#selesai 2712847316 kabel UTP 15 meter, konektor RJ45 4 pcs`
2. **Format Terstruktur (Opsional, untuk akurasi cepat)**:
   - `#selesai 2712847316 | catatan: Ganti stop kontak | part: Stop Kontak x2, Kabel NYM x5`
3. **Tanpa Sparepart (Tetap seperti sekarang)**:
   - `#selesai 2712847316 bersihkan filter AC saja` → tidak membuat `ticket_parts`, langsung `resolved`.

---

## 3. Alur Pencocokan Sparepart Berbasis AI (`resolveSparepartsWithAI`)
1. **Ambil Katalog Sparepart Aktif per Unit**:
   - Query `atk_items` dengan filter `unit_scope = targetTicket.unit_scope` dan `is_active = true` (`id`, `name`, `unit`, `stock_quantity`, `price`).
2. **Ekstraksi & Pencocokan oleh AI (Groq)**:
   - Kirim teks catatan penyelesaian dari teknisi + katalog `atk_items` ke AI.
   - AI mengembalikan JSON terstruktur:
     - `matched`: `[{ item_id, name, quantity, confidence }]`
     - `unmatched`: daftar nama barang yang disebut teknisi tetapi tidak ada di katalog `atk_items` (untuk dilaporkan kembali di balasan WA).
3. **Validasi Stok & Keamanan**:
   - Pastikan `quantity > 0` (bilangan bulat).
   - Cek apakah `stock_quantity >= quantity`:
     - Jika stok di sistem kurang/kosong, sertakan peringatan di balasan WA (atau tahan jika dikonfigurasi ketat).
   - Jika `confidence` rendah / ada beberapa barang mirip (misal teknisi hanya menulis `"kabel"` padahal ada `"Kabel NYM 2x1.5"` dan `"Kabel UTP Cat6"`), kirim balasan pilihan bernomor agar teknisi cukup membalas angka pilihan (menggunakan mekanisme konfirmasi sementara per pengirim WA).

---

## 4. Sinkronisasi Database (Menyamakan dengan `completeTicket`)
Agar logika pencatatan tidak terduplikasi antara Web dan WhatsApp, buat helper bersama (misalnya `src/lib/tickets/complete-ticket-core.ts`) yang dipakai oleh `completeTicket` (Server Action) dan webhook WA:

1. Update `tickets`:
   - `status: "resolved"`, `resolved_at`, `resolved_by`, `assigned_to`, `resolution_notes`.
2. Jika ada sparepart yang cocok (`parts.length > 0`):
   - Insert ke `ticket_parts` (`ticket_id`, `item_id`, `quantity`).
   - Insert ke `atk_requests` (`requester_id`, `ticket_id`, `location_id` dari tiket/aset, `unit_scope`, `status: "approved"`, `approved_by`, `approved_at`, `notes`).
   - Insert ke `atk_request_items` (`request_id`, `item_id`, `quantity`, `approved_quantity`).
3. Jika tiket terhubung ke `asset_id`:
   - Buat/catat ke `asset_maintenance` lengkap dengan total biaya (`sum(price * quantity)`).
4. **Verifikasi Pengurangan Stok**:
   - Cek apakah trigger database pada `atk_request_items` / `atk_requests` sudah otomatis mengurangi `atk_items.stock_quantity`, atau perlu update stok eksplisit + pencatatan `atk_stock_history` (`type: "out"`).

---

## 5. Format Balasan WhatsApp ke Teknisi
Balasan konfirmasi menampilkan ringkasan yang transparan:
```text
✅ *TIKET SELESAI DITANGANI*

🆔 *ID Tiket:*
2712847316

📋 *Tiket:* [WA] AC Ruang Melati tidak dingin
👷 *Teknisi:* Budi Santoso
📝 *Catatan:* Ganti kapasitor dan isi freon

🧰 *Sparepart Terpakai (Tercatat):*
• Kapasitor AC 35uF × 1 pcs (Sisa stok: 4)
• Freon R32 × 1 kaleng (Sisa stok: 2)

⚠️ *Tidak ditemukan di gudang (cek manual):*
• Isolasi listrik hitam
```

---

## 6. Tahapan Implementasi
- [ ] **Fase 1 — Ekstrak Core Logic Penyelesaian Tiket**
  - Buat `src/lib/tickets/complete-ticket-core.ts` agar alur `tickets`, `ticket_parts`, `atk_requests`, `atk_request_items`, dan `asset_maintenance` identik antara Web dan WA (termasuk memastikan `unit_scope` ikut tersimpan di `atk_requests`).
- [ ] **Fase 2 — AI Sparepart Resolver**
  - Buat `src/lib/atk/resolve-spareparts-ai.ts` untuk mengekstrak item + jumlah dari pesan WA dan mencocokkannya dengan `atk_items` sesuai `unit_scope`.
- [ ] **Fase 3 — Integrasi ke Webhook `#selesai`**
  - Update handler `#selesai` di `src/app/api/whatsapp/webhook/route.ts` untuk memanggil `resolveSparepartsWithAI` lalu `completeTicketCore`, serta menampilkan daftar sparepart & sisa stok pada pesan balasan WA.
- [ ] **Fase 4 — Pengujian**
  - Uji skenario: `#selesai` tanpa sparepart, `#selesai` dengan 1–3 sparepart bahasa natural, sparepart ambigu/tidak ada di database, dan verifikasi data masuk ke `ticket_parts` & `atk_requests`.
