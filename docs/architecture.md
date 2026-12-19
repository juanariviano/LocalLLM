# Arsitektur LocalLLM

[Kembali ke README](../README.md)

## Chat dan retrieval

1. Route Handler Next.js menyimpan pesan pengguna dan membuka respons NDJSON. Peramban menampilkan teks saat potongan jawaban tiba dari Ollama.
2. Saat konteks aktif, Ollama membuat embedding dari pertanyaan. PostgreSQL mencari memory aktif yang sudah disetujui dan potongan dokumen Knowledge. Pencarian vektor memakai exact cosine dan membatasi kandidat ke embedding dengan tag serta digest model yang sesuai.
3. Mode hybrid juga mengambil hasil full-text search dari PostgreSQL. Reciprocal rank fusion menggabungkan peringkat semantik dan kata kunci. Dalam kondisi tertentu, misalnya saat pencarian vektor kosong, sistem dapat mencari pesan lama dengan full-text search.
4. Context builder mengalokasikan ruang untuk riwayat chat dan kutipan berdasarkan batas konteks. Kutipan yang benar-benar dikirim diberi ID seperti `[S1]`. Model menjawab berdasarkan prompt, riwayat yang muat, dan kutipan yang tersedia.
5. PostgreSQL menyimpan jawaban dan laporan retrieval. Inspector menampilkan kutipan dari laporan tersebut. Jika pengguna menghentikan streaming, bagian jawaban yang sudah diterima tetap disimpan. Judul otomatis dibuat dari jawaban pertama yang selesai dan bisa diubah manual.

[Pencarian](../lib/retrieval/search.ts) · [Penyusun konteks](../lib/retrieval/context.ts) · [Streaming chat](../app/api/chat/route.ts)

## Knowledge dan memory

- **Knowledge** menerima teks dokumen dan membaginya menjadi potongan yang tumpang tindih. Embedding dibuat dalam batch. Dokumen dan potongannya disimpan dalam satu transaksi saat dokumen ditambah atau diperbarui.
- **Memory manual** menyimpan fakta yang dipilih pengguna. Memory bisa diarsipkan, dipulihkan, atau digabungkan. Memory yang berasal dari chat menyimpan tautan ke pesan sumber.
- **Saran memory** memasukkan pesan dari giliran chat yang selesai ke antrean PostgreSQL saat fitur diaktifkan. Di halaman **Tinjauan memory**, pengguna memproses satu pesan. Model mengusulkan kutipan, server memeriksa bahwa kutipan ada di pesan sumber, dan pengguna memutuskan apakah kutipan boleh disimpan sebagai memory.

[Knowledge store](../lib/knowledge/store.ts) · [Review store](../lib/memory/review-store.ts)

## API lokal

| Endpoint | Fungsi |
| --- | --- |
| `POST /api/chat` | Kirim pesan atau buat ulang jawaban terbaru. Respons berupa stream NDJSON. |
| `GET /api/conversations` | Tampilkan daftar percakapan. |
| `GET /api/conversations/:id` | Muat pesan dan konteks percakapan. |
| `GET /api/history` | Cari pesan lama dengan kata kunci. |
| `GET /api/knowledge` | Daftar dan pencarian dokumen. |
| `GET /api/memories/review` | Lihat antrean ekstraksi dan saran yang siap ditinjau. |
| `GET /api/health` | Cek PostgreSQL, pgvector, dan Ollama. |

## Penyimpanan dan akses

- CLI aplikasi mengikat server ke `127.0.0.1`. Route API chat dan data membatasi host dan origin ke alamat lokal. Koneksi PostgreSQL dan Ollama juga memakai loopback.
- `conversations` dan `messages` menyimpan riwayat. `knowledge_chunks` dan `memories` menyimpan embedding 1.024 dimensi. `retrieval_logs` mencatat sumber yang dikirim per jawaban. Antrean ekstraksi dan saran memory masing-masing punya tabel sendiri.
- Menghapus dokumen atau percakapan sumber meredaksi kutipan terkait di Inspector. Teks jawaban lama yang sudah tersimpan tetap dapat memuat informasi dari sumber tersebut.
- Kredensial PostgreSQL ada di `.env.local` pada sisi server. Backup database bisa memuat isi chat dan memory.

[Skema PostgreSQL](../lib/db/schema.ts) · [Validasi permintaan lokal](../lib/local-request.ts) · [Panduan backup](local-setup.md#backup-dan-pemulihan)
