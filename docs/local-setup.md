# Menjalankan LocalLLM di perangkat sendiri

[Kembali ke README](../README.md)

## Model Ollama

Pasang [Ollama](https://ollama.com/download), lalu buka aplikasinya atau jalankan `ollama serve`. Periksa bahwa API merespons di `127.0.0.1:11434` dan unduh model yang dipakai konfigurasi awal.

```sh
curl --fail http://127.0.0.1:11434/api/version
ollama pull qwen3.5:9b-q4_K_M
ollama pull qwen3-embedding:0.6b
```

Model chat bisa diganti di **Pengaturan** atau melalui selector **Model chat** untuk sesi yang sedang dibuka. Untuk mencoba model lebih ringan, pilih model chat lokal yang sudah terpasang. Model embedding bawaan memakai 1.024 dimensi. Jika model embedding diganti, embedding tersimpan perlu dibuat ulang.

## Demo dan evaluasi dengan database sementara

Jalankan perintah dari root repositori dengan Node.js 22 atau lebih baru.

```sh
npm ci
npm run build
npm run demo
```

Skrip sandbox membuka aplikasi dan database sementara pada port loopback yang tersedia. Secara default skrip mencari Postgres.app dengan pgvector di macOS, lalu memakai Docker dengan image `pgvector/pgvector:pg19` jika binary lokal tidak tersedia. Gunakan `SANDBOX_PG_BIN` untuk menentukan folder binary PostgreSQL sendiri, atau `SANDBOX_USE_DOCKER=1` untuk memilih Docker. Demo dan evaluasi memakai model Ollama sungguhan. `npm test` menyediakan Ollama tiruan.

[Cara menjalankan evaluasi](evaluation.md) · [Skrip sandbox](../scripts/local-sandbox.sh)

## PostgreSQL persisten

1. Pasang dan jalankan PostgreSQL dengan ekstensi [pgvector](https://github.com/pgvector/pgvector). Di macOS, [Postgres.app](https://postgresapp.com/) menyediakan paket yang sudah menyertakan ekstensi tersebut. Pastikan binary PostgreSQL seperti `psql` ada di `PATH`.
2. Sebagai administrator PostgreSQL lokal, buat role aplikasi, buat database, lalu aktifkan ekstensi. Gunakan kata sandi khusus untuk role tersebut saat diminta.

   ```sh
   createuser --pwprompt personal_ai_app
   createdb --owner=personal_ai_app personal_ai
   psql --dbname=personal_ai --command='CREATE EXTENSION IF NOT EXISTS vector;'
   ```

3. Salin file contoh dan isi kata sandi role pada `DATABASE_URL`. Pakai host `127.0.0.1` dan sesuaikan port bila perlu. Persen-encode karakter khusus di bagian kata sandi URL.

   ```sh
   cp .env.example .env.local
   ```

   | Variabel | Kegunaan |
   | --- | --- |
   | `DATABASE_URL` | Koneksi PostgreSQL lokal untuk aplikasi dan migrasi. |
   | `OLLAMA_BASE_URL` | Opsional jika Ollama memakai port lain. Bawaan `http://127.0.0.1:11434`. |

4. Pasang dependensi, terapkan migrasi, lalu jalankan aplikasi.

   ```sh
   npm ci
   npm run db:migrate
   npm run dev
   ```

5. Buka [LocalLLM](http://127.0.0.1:3000). Cek [status layanan](http://127.0.0.1:3000/api/health) jika aplikasi gagal terhubung. Untuk menjalankan build lokal, gunakan `npm run build` lalu `npm start`.

## Backup dan pemulihan

Sebagai administrator PostgreSQL lokal, simpan arsip dengan format custom. Perintah berikut memakai koneksi lokal bawaan dari CLI PostgreSQL.

```sh
pg_dump --format=custom --file=personal_ai.dump personal_ai
```

Untuk memeriksa backup, pulihkan ke database baru. Role pemilik dan paket ekstensi pgvector perlu tersedia pada instalasi PostgreSQL tujuan.

```sh
createdb --owner=personal_ai_app personal_ai_restore
pg_restore --exit-on-error --dbname=personal_ai_restore personal_ai.dump
```

Simpan arsip di lokasi privat karena isinya mencakup riwayat chat dan memory.
