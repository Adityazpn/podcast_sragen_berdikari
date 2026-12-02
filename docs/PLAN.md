# Sukowati Berdikari (Podcast Studio) — Rencana Implementasi

A Professional Podcast Production Management Workspace. Awalnya tanpa AI; atas permintaan pemilik (26 Nov 2026) ditambahkan fitur AI opsional (lihat "Fitur AI").

## 1. Audit awal

Pemilik memutuskan **mulai dari nol** di repo baru `podcast_sragen_berdikari`. Tidak ada kode, database, atau fitur lama yang perlu dipertahankan atau dimigrasikan.

Hosting: domain `podcast.peluangruang.id` ada di Hostinger paket **Premium** (hanya PHP, tanpa Node.js). Karena itu aplikasi di-deploy ke **Vercel**, lalu subdomain diarahkan ke Vercel lewat DNS di Hostinger. Database, login, dan file memakai **Supabase**.

## 2. Stack

| Lapisan | Pilihan |
| --- | --- |
| Frontend | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS 4, komponen bergaya shadcn/ui (Radix UI) |
| Backend | Next.js Server Actions + Route Handlers |
| Database | Supabase PostgreSQL dengan Row Level Security |
| Auth | Supabase Auth (email + password) |
| Storage | Supabase Storage (bucket privat, akses via signed URL) |
| Editor (Phase 2) | Tiptap |
| Export (Phase 2) | PDF dan DOCX dibuat di server (pustaka `@react-pdf/renderer` dan `docx`), TXT polos |
| Deploy | Vercel + domain `podcast.peluangruang.id` |

## 3. Arsitektur data

- Setiap pengguna baru otomatis mendapat **profile** dan **workspace** pribadi dengan role **admin** (trigger `handle_new_user`).
- Semua tabel konten memiliki `workspace_id`, sehingga RLS cukup memeriksa keanggotaan workspace melalui fungsi `is_workspace_member()` / `is_workspace_admin()`.
- Role: **admin** mengelola anggota, workspace, dan boleh menghapus project. **Member** membaca dan menulis konten di workspace-nya.
- File disimpan di bucket privat dengan path `<workspace_id>/<file>`; policy storage memeriksa keanggotaan dari segmen pertama path. Avatar memakai `<user_id>/<file>`.

### Tabel (16)

`profiles`, `workspaces`, `workspace_members`, `podcast_projects`, `guests`, `episodes`, `scripts`, `script_sections`, `questions`, `follow_up_questions`, `research_sources`, `research_notes`, `rundown_segments`, `recording_notes`, `episode_assets`, `activity_logs`.

Semua tabel memiliki primary key UUID, foreign key, `created_at`, `updated_at` (diperbarui trigger), dan RLS aktif. Skema lengkap ada di `supabase/migrations/0001_init.sql`. Migrasi ini hanya **membuat** objek baru.

Skema dan kebijakan RLS sudah diuji di PostgreSQL 16 lokal: pengguna lain tidak bisa melihat, menyisipkan, mengubah, atau menghapus data workspace orang lain; member tidak bisa menghapus project atau menaikkan role-nya sendiri; hapus project ikut menghapus episode (cascade).

## 4. Fase pengembangan

### Phase 1 — Foundation ✅ (dikerjakan di commit ini)
- Auth: login, register, forgot/reset password, logout, **Ingat saya** (sesi berakhir saat browser ditutup bila tidak dicentang), middleware yang melindungi semua halaman dashboard.
- User Profile (nama, jabatan, foto) dan Account Settings (ganti password dengan verifikasi password lama), pengaturan workspace (admin).
- Skema database lengkap 16 tabel + RLS + Storage.
- Dashboard: total project, episode, narasumber, draft script, ready to record, upcoming recording, recent projects, recent activity, quick actions.
- Podcast Projects: create, edit, delete (konfirmasi, admin saja), duplicate, open, cari, cover.
- Episode Management: create, edit, duplicate, arsip/pulihkan, hapus, ubah status (7 status), nomor episode otomatis, tautan publikasi.
- Guest Database: add, edit, delete, search, filter (profesi, perusahaan), sort, detail, previous episodes, guest history, foto.
- Loading, error, dan empty state di semua halaman; toast notifikasi.

### Phase 2 — Core Podcast Workspace ✅
Catatan implementasi: auto save script 1,5 detik setelah berhenti mengetik (plus Ctrl+S dan tombol Simpan); estimasi durasi baca = jumlah kata ÷ 130 kata/menit; file riset diunggah langsung dari browser ke Supabase Storage (maks 20 MB) agar tidak terkena batas request Vercel; tabel baru `conversation_flow_items` (migrasi 0003). Export PDF memakai `@react-pdf/renderer`, DOCX memakai `docx`.

- Research Notes (11 kategori, upload PDF/dokumen, link website/YouTube/artikel, terhubung ke guest dan episode).
- Script Studio dengan Tiptap: 6 PART, blok dialog HOST / GUEST / HOST NOTE / TRANSITION dengan warna berbeda, template, auto save (debounce) + manual save, word count, estimasi durasi baca (kata ÷ 130 kata/menit), duplicate script.
- Question Builder (12 kategori, follow-up, prioritas, status asked/not asked, drag-and-drop dengan `@dnd-kit`).
- Conversation Flow (editor per bagian + urutan drag-and-drop).
- Episode Rundown (segmen, durasi, catatan, total durasi = penjumlahan biasa).
- Episode Archive (search, sort, filter, grid/list).
- Export System: Full Script PDF/DOCX, Questions PDF/DOCX, Guest Profile PDF, Research Notes PDF, Rundown PDF, TXT.

### Phase 3 — Production Features ✅
Catatan implementasi: migrasi `0004_phase3_team_versions.sql` menambah kolom `podcast_projects.restricted`, tabel `project_members` dan `script_versions`, fungsi `can_access_project/episode/script`, serta menulis ulang policy RLS konten agar menghormati akses per project. Tidak ada data yang dihapus.

- Teleprompter (`/teleprompter`): layar penuh, ukuran font, lebar teks, kecepatan scroll, auto/manual scroll, pause/resume, sorot bagian aktif, fokus dialog host, lompat ke PART, pintasan keyboard. Pengaturan tersimpan di browser.
- Recording Notes (`/recording/[episode]`): stopwatch sesi, catatan live dengan timestamp otomatis, momen penting, pertanyaan tambahan, topik untuk dibahas ulang, checklist (template standar), catatan pasca-rekaman.
- Team Management (`/team`): undang via email/username, buat akun anggota langsung, ubah role, keluarkan anggota (pemilik dan diri sendiri dilindungi), akses per project (terbuka/terbatas + pilih anggota), aktivitas tim dengan filter anggota & jenis. Pengganti workspace di topbar.
- Version History script: versi dibuat setiap simpan manual dan otomatis tiap 10 menit saat menulis, maksimal 100 versi per script, pratinjau & pulihkan (isi sebelum pemulihan juga disimpan).
- Activity Logs: tercatat untuk project, episode, guest, script, pertanyaan, riset, rundown, alur, anggota, dan catatan rekaman.

### Phase 4 — Quality Assurance ✅
- Uji izin database otomatis: `scripts/test-rls.sh` menjalankan semua migrasi di Postgres lokal lalu 69 pemeriksaan (`supabase/tests/rls_test.sql`): orang luar tidak bisa membaca/mengubah workspace lain, member tidak bisa mengelola tim atau menghapus project, akses project terbatas berlaku sampai ke script/pertanyaan/rundown/catatan, pemilik workspace terlindungi, storage per workspace, fungsi username.
- Audit keamanan: semua server action memeriksa sesi; pencarian teks disanitasi; undangan email dicocokkan ke data Supabase Auth (bukan kolom profil yang bisa diubah pengguna); header keamanan HTTP (X-Frame-Options, HSTS, nosniff, Referrer-Policy, Permissions-Policy).
- Export PDF/DOCX/TXT dirender ulang dan diperiksa.
- Halaman publik diuji di lebar 375/768/1280 px tanpa scroll horizontal; semua tabel memiliki scroll horizontal di layar kecil; rute terlindungi mengarahkan ke login.

### Fitur AI (tambahan, opsional)
- Model: Claude Opus 5.5 lewat `@anthropic-ai/sdk`, dipanggil hanya dari server. Kunci `ANTHROPIC_API_KEY` disimpan di Vercel, tidak pernah dikirim ke browser.
- Question Builder → **Buat dengan AI**: draf pertanyaan + tujuan + follow-up dari data episode, narasumber, dan riset; tim memilih/mengedit sebelum disimpan.
- Detail narasumber → **Analisa AI**: ringkasan, keahlian, sudut cerita, topik sensitif, hal yang perlu dicek, usulan pertanyaan; bisa disimpan ke Research Notes.
- Script Studio → **Susun dengan AI**: blok HOST/GUEST/HOST NOTE/TRANSITION yang bisa diedit lalu disisipkan di posisi kursor.
- Detail narasumber → **Rangkum + Pertanyaan** (ChatGPT, `openai` SDK, Responses API): rangkuman biodata siap dibacakan host, poin penting, dan daftar pertanyaan (kategori, tujuan, follow-up) yang bisa dipilih/diedit, disalin, disimpan ke Research Notes, atau langsung ditambahkan ke Question Builder episode narasumber. Kunci `OPENAI_API_KEY` (dan opsional `OPENAI_MODEL`) hanya di server.
- Batas 30 permintaan per pengguna per jam; setiap permintaan tercatat di log aktivitas. Output terstruktur divalidasi Zod. Fallback server-side aktif bila model menolak permintaan.

## 5. Keamanan
- Password hanya dikelola Supabase Auth (bcrypt); aplikasi tidak pernah menyimpan password.
- Semua input divalidasi dengan Zod di server; upload gambar dibatasi tipe (JPG/PNG/WEBP) dan ukuran (5 MB).
- Sesi divalidasi ke Supabase (`getUser()`) di middleware dan setiap server action.
- Pesan galat login dan lupa password tidak membocorkan email mana yang terdaftar.
- Redirect setelah login hanya ke path internal (mencegah open redirect).
- Bucket storage privat; gambar ditampilkan lewat signed URL berumur 1 jam.
