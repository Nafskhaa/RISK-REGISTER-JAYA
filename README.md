# Risk Register MHKN — Mayapada Hospital Kuningan

Sistem Manajemen Risiko Terintegrasi untuk Departemen Quality & Risk (QR):
pencatatan risiko, penilaian Inherent & Residual, evaluasi semester, dan
pelaporan terstandar mulai periode 2027.

- Production: https://risk-register-jaya.vercel.app/
- Stack: React 19 + Vite + TypeScript + Tailwind, Firebase Auth/Firestore,
  sinkronisasi dua arah Google Sheets via Google Apps Script, deploy Vercel.

## Menjalankan lokal

```bash
bun install
bun run dev
```

## Keamanan — langkah aktivasi perbaikan (penting)

Perbaikan prioritas dari audit 28 Desember 2026 membutuhkan aktivasi manual
berikut agar benar-benar efektif:

1. **Deploy Firestore Rules terbaru** (`firestore.rules`) di Firebase Console
   terlebih dahulu, agar field `syncSecret` pada `sync_config` diterima.
2. **Aktifkan Sync Secret Google Apps Script**
   - Buat nilai acak panjang (minimal 32 karakter).
   - Di Apps Script: Project Settings → Script Properties → tambah
     `SYNC_SECRET` dengan nilai tersebut.
   - Ganti `Code.gs` dengan template terbaru dari aplikasi
     (Database Sync → Code.gs), lalu deploy versi baru Web App.
   - Di aplikasi: Database Sync → isi **Sync Secret** dengan nilai yang sama,
     lalu Simpan dan Tes Koneksi.
   - Tanpa langkah ini, endpoint GAS tetap dapat diakses siapa pun yang
     mengetahui URL Web App.
   - Catatan: secret tersimpan di `sync_config` yang dapat dibaca akun unit
     untuk auto-sync, jadi ini perlindungan terhadap pihak luar yang hanya
     memegang URL. Perlindungan penuh terhadap akun unit yang menyalahgunakan
     akses membutuhkan backend proxy yang memverifikasi Firebase ID token.
3. **Password** kini minimal 12 karakter untuk akun baru dan ganti password.
   Akun lama tidak berubah; minta pengguna mengganti password secara berkala.
4. **Library `xlsx@0.18.5`** memiliki advisory CVE-2023-30533 dan
   CVE-2024-22363 dan dipakai untuk impor file. Impor kini dibatasi
   maksimal 5 MB dan hanya `.xlsx`/`.csv`, tetapi upgrade tetap disarankan:
   SheetJS >= 0.20.3 dari `cdn.sheetjs.com` (tidak tersedia di npm) atau
   migrasi ke ExcelJS. Lakukan upgrade bersama pembaruan lockfile dan uji
   impor/ekspor sebelum deploy.
5. **Security headers** ditambahkan lewat `vercel.json`. CSP masih
   `Report-Only`; setelah memastikan tidak ada pelanggaran di console,
   ubah menjadi `Content-Security-Policy` untuk penegakan penuh.
6. Pertimbangkan menjadikan repo ini **private** dan menyiapkan minimal
   dua akun Admin QR.
