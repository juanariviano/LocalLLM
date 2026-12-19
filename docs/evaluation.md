# Evaluasi dan benchmark

[Kembali ke README](../README.md)

## Evaluasi RAG

Benchmark menjalankan 48 pertanyaan sintetis lewat `POST /api/chat`. Ada 42 pertanyaan yang memiliki jawaban di sumber dan enam pertanyaan yang menguji kemampuan model mengakui informasi tidak tersedia. Kasus mencakup bahasa Indonesia dan Inggris, pencarian lintas bahasa, pengenal seperti kode insiden, parafrasa, dan catatan yang berkonflik.

```sh
npm run build
npm run eval:rag -- --out /tmp/localllm-eval.json
npm run eval:rag -- --mode exact --mode hybrid --case notifier-2 --case unknown-1
```

Skrip mengisi database sementara dengan dokumen dan memory sintetis. Setiap pertanyaan dijalankan di percakapan baru yang dihapus sesudah penilaian, sehingga pertanyaan sebelumnya tidak masuk ke riwayat yang bisa dicari. Laporan menyimpan digest model, konfigurasi, jawaban, ID sumber, dan metrik per kelompok. [Dataset](../scripts/eval/fixtures.mjs) · [Runner](../scripts/eval/run.mjs)

| Metrik | Definisi |
| --- | --- |
| Recall@5 | Proporsi sumber berlabel yang masuk ke lima posisi pertama pada konteks yang dikirim ke model. |
| Akurasi jawaban | Pencocokan literal dengan istilah yang diharapkan dan yang harus dihindari. |
| Jawaban benar dengan sitasi | Jawaban lulus penilaian literal dan menyertakan sitasi sumber berlabel. |
| Akurasi abstensi | Jawaban mengakui informasi tidak tersedia menurut pola yang diuji. |
| Latensi P95 | Waktu ke token pertama, durasi retrieval, dan waktu hingga stream selesai, dilaporkan masing-masing. |

Untuk menilai apakah setiap klaim didukung, baca jawaban dan kutipan sumbernya. Lulus penilaian literal dan menyebut ID sumber belum cukup untuk memverifikasi setiap klaim. Pada versi sekarang, waktu hingga stream selesai untuk chat baru juga mencakup pembuatan judul otomatis.

### Hasil 12 Desember 2026

Pengujian memakai Apple M5, Ollama 0.40.22, Qwen3.5 9B Q4, dan Qwen3 Embedding 0.6B. Setiap mode dijalankan sekali dengan 4.096 token konteks, maksimal 128 token keluaran, top-K 5, dan ambang cosine 0,45.

| Mode | Recall@5 | Jawaban benar | Benar dengan sitasi | Abstensi benar | P95 token pertama | P95 stream selesai |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Retrieval mati | 0/42 | 0/42 | 0/42 | 5/6 | 0,26 dtk | 6,32 dtk |
| Exact cosine | 41/42 | 39/42 | 38/42 | 6/6 | 1,03 dtk | 3,47 dtk |
| Hybrid | 41/42 | 39/42 | 38/42 | 6/6 | 1,04 dtk | 3,61 dtk |

Kedua mode retrieval mengalami tiga kegagalan yang sama. Parafrasa Indonesia untuk tema editor tidak mendapatkan sumber berlabel. Pada dua pertanyaan tentang lokasi Ruang Biru, sumber yang benar tersedia, tetapi jawaban juga menyebut lokasi dari periode lain. Ukuran korpus dan jumlah run membatasi kesimpulan untuk dokumen lain atau perbedaan latensi kecil.

[Laporan hasil per kasus](results/rag-eval-2026-12-12.json)

Untuk menghitung ulang skor dari jawaban tersimpan dengan fixture yang sama, jalankan perintah berikut. Model dan database tidak diperlukan untuk langkah ini.

```sh
node scripts/eval/run.mjs --rescore docs/results/rag-eval-2026-12-12.json
```

## Benchmark inferensi lokal

Smoke test mengukur prompt penalaran Indonesia, soal TypeScript, dan keluaran tool call terstruktur tanpa menjalankan tool tersebut. Laporan mencatat digest model, waktu muat, durasi inferensi, token per detik, dan alokasi yang dilaporkan Ollama.

```sh
node scripts/benchmarks/ollama.mjs
node scripts/benchmarks/ollama.mjs qwen3.5:9b-q4_K_M 8192
node scripts/benchmarks/ollama.mjs --think
```

Pada satu pengujian 6 Desember 2026, model Qwen3.5 9B menghasilkan sekitar 22 token per detik. Mengaktifkan thinking memperbaiki hasil soal aritmetika pada sampel itu. Soal TypeScript dengan thinking mencapai batas keluaran sebelum menghasilkan jawaban. Hasil ini menggambarkan ketiga prompt uji pada perangkat tersebut.

## Benchmark pencarian vektor

Skrip membandingkan exact cosine dengan beberapa indeks aproksimasi pada tabel sementara berisi vektor sintetis. Pengukuran memakai waktu kueri PostgreSQL tanpa waktu embedding. Argumen jumlah baris opsional dan menerima nilai 1.000 hingga 20.000.

```sh
node --env-file=.env.local scripts/benchmarks/retrieval.mjs 5000
```

Pada pengujian 7 Desember 2026 dengan 5.000 vektor sintetis, exact cosine mencapai recall@10 100% dengan P95 21,03 ms. HNSW halfvec dengan reranking exact mencapai 75% dengan P95 7,48 ms. Hasil dari vektor acak ini memberi perbandingan awal antara latensi dan recall untuk indeks yang diuji.
