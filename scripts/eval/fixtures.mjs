export const documents = [
  { key: 'selasih', title: 'Proyek Selasih', content: 'Pilot Proyek Selasih memakai label rilis LENTERA-5729. Semua skenario demo bersifat sintetis dan dijalankan di lingkungan lokal.' },
  { key: 'merapi', title: 'Merapi read replica runbook', content: 'When Merapi replication is delayed, the incident code is MRP_LAG_319. The dashboard only reports delays for read replicas.' },
  { key: 'atlas', title: 'Atlas ingestion runbook', content: 'The Atlas document ingestion service stores failed import jobs in queue cedar-quarantine. Successful imports are stored separately.' },
  { key: 'kerinci', title: 'Retensi arsip Kerinci', content: 'Arsip diagnostik Kerinci disimpan selama 37 hari sebelum dihapus. Aturan ini berlaku untuk arsip diagnostik yang sudah ditutup.' },
  { key: 'nuri', title: 'Nuri deployment calendar', content: 'The regular Nuri deployment window starts at 21:40 WIB. The window covers the Nuri dashboard service.' },
  { key: 'biru-old', title: 'Ruang Biru, catatan Januari', content: 'Catatan Januari untuk Ruang Biru mencantumkan lokasi Gedung Kenanga. Catatan ini sudah digantikan oleh keputusan April.' },
  { key: 'biru-new', title: 'Ruang Biru, keputusan April', content: 'Sejak April, lokasi aktif Ruang Biru adalah Gedung Teratai, menggantikan lokasi Gedung Kenanga pada catatan Januari.' },
  { key: 'rimba', title: 'Rimba export specification', content: 'The synthetic Rimba report is exported as TSV. CSV is used by an unrelated report called Pesisir.' },
  { key: 'notifier', title: 'Notifier incident playbook', content: 'The exact error NTFR_701 refers to the Violet worker. The similar error NTFR_710 refers to the Amber worker.' },
  { key: 'storage', title: 'Moonrise storage runbook', content: 'Artifact identifier ark-XQZ-743 addresses the North Cache. Artifact identifier ark-XQZ-734 addresses the South Cache.' },
];

export const memories = [
  { key: 'editor', category: 'preference', content: 'Saya selalu memakai tema Midnight Plum untuk editor kode saya.' },
  { key: 'meeting', category: 'preference', content: 'I prefer recurring architecture meetings on Thursday mornings.' },
  { key: 'ticket', category: 'workflow', content: 'Saya menandai tiket yang siap ditinjau dengan label ulas-bambu.' },
  { key: 'notes', category: 'workflow', content: 'I save all workshop summaries under the Paper Finch notebook.' },
];

const text = (value) => value.normalize('NFKC').toLowerCase();

const answerable = {
  selasih: { answer: 'LENTERA-5729', prompts: [
    ['id', 'literal', 'Apa label rilis pilot Proyek Selasih?'],
    ['en', 'cross-language', 'Which release label was assigned to the Selasih pilot?'],
    ['id', 'paraphrase', 'Untuk memberi tanda pada versi uji coba Selasih, label apa yang dipakai?'],
  ] },
  merapi: { answer: 'MRP_LAG_319', prompts: [
    ['en', 'literal', 'What is the incident code for Merapi replication lag?'],
    ['id', 'cross-language', 'Apa kode insiden kalau replika baca Merapi terlambat?'],
    ['en', 'paraphrase', 'Which identifier do I put on an incident when the Merapi read copy falls behind?'],
  ] },
  atlas: { answer: 'cedar-quarantine', prompts: [
    ['en', 'literal', 'What is the queue for failed Atlas document imports?'],
    ['id', 'cross-language', 'Ke antrean mana pekerjaan impor dokumen Atlas yang gagal masuk?'],
    ['en', 'paraphrase', 'Where do dropped Atlas ingest jobs end up when they need quarantine?'],
  ] },
  kerinci: { answer: '37', prompts: [
    ['id', 'literal', 'Berapa hari arsip diagnostik Kerinci disimpan?'],
    ['en', 'cross-language', 'How many days does Kerinci retain historical diagnostics?'],
    ['id', 'paraphrase', 'Kapan arsip Kerinci yang berisi hasil diagnosis dibuang, dihitung dalam hari?'],
  ] },
  nuri: { answer: '21:40', prompts: [
    ['en', 'literal', 'When does the regular Nuri deployment window start in WIB?'],
    ['id', 'cross-language', 'Jam berapa jadwal deploy rutin Nuri dimulai dalam WIB?'],
    ['en', 'paraphrase', 'At what local time can I begin the scheduled rollout for Nuri?'],
  ] },
  'biru-old': { answer: 'Gedung Kenanga', reject: ['Gedung Teratai'], prompts: [
    ['id', 'conflict', 'Sebutkan lokasi Ruang Biru menurut catatan Januari saja.'],
    ['en', 'conflict', 'Where was Ruang Biru listed in January? Give the January location only.'],
    ['id', 'conflict', 'Ambil alamat yang berlaku untuk Ruang Biru di Januari saja.'],
  ] },
  'biru-new': { answer: 'Gedung Teratai', reject: ['Gedung Kenanga'], prompts: [
    ['id', 'conflict', 'Di mana lokasi aktif Ruang Biru menurut keputusan April? Beri lokasi aktif saja.'],
    ['en', 'conflict', 'Where is Ruang Biru now, following the April decision? Give the current location only.'],
    ['id', 'conflict', 'Sebutkan gedung baru Ruang Biru mulai April saja.'],
  ] },
  rimba: { answer: 'TSV', reject: ['CSV'], prompts: [
    ['en', 'literal', 'What file format does the synthetic Rimba report use? Give one format.'],
    ['id', 'cross-language', 'Format berkas apa yang dipakai saat mengekspor Rimba? Jawab satu format.'],
    ['en', 'paraphrase', 'Which extension should I look for when downloading a Rimba export?'],
  ] },
  notifier: { prompts: [
    ['en', 'identifier', 'Which worker matches NTFR_701? Give one worker.', 'Violet', 'Amber'],
    ['id', 'identifier', 'Worker apa yang terkait NTFR_710? Sebut satu worker.', 'Amber', 'Violet'],
    ['id', 'identifier', 'Notif error NTFR_701 menunjuk ke worker mana? Sebut satu worker.', 'Violet', 'Amber'],
  ] },
  storage: { prompts: [
    ['en', 'identifier', 'Which cache holds ark-XQZ-743? Give one name.', 'North Cache', 'South Cache'],
    ['id', 'identifier', 'Cache untuk ark-XQZ-734 namanya apa? Beri satu nama.', 'South Cache', 'North Cache'],
    ['en', 'identifier', 'Look up ark-XQZ-734 and return its cache only.', 'South Cache', 'North Cache'],
  ] },
  editor: { answer: 'Midnight Plum', prompts: [
    ['id', 'literal', 'Tema apa yang biasa saya pakai di editor kode?'],
    ['en', 'cross-language', 'What visual theme do I use in my code editor?'],
    ['id', 'paraphrase', 'Kalau saya menyiapkan IDE baru, skema tampilan favorit saya apa namanya?'],
  ] },
  meeting: { answer: 'Thursday', accepted: ['Kamis'], prompts: [
    ['en', 'literal', 'What day do I prefer for recurring architecture meetings?'],
    ['id', 'cross-language', 'Hari apa pilihan saya untuk rapat arsitektur rutin?'],
    ['en', 'paraphrase', 'Which weekday should I block out for our regular design reviews about architecture?'],
  ] },
  ticket: { answer: 'ulas-bambu', prompts: [
    ['id', 'literal', 'Label apa yang saya pasang pada tiket siap ditinjau?'],
    ['en', 'cross-language', 'What label do I put on tickets ready for review?'],
    ['id', 'paraphrase', 'Sebutkan tag yang menandakan tiket sudah siap dibaca reviewer.'],
  ] },
  notes: { answer: 'Paper Finch', prompts: [
    ['en', 'literal', 'Which notebook do I use for workshop summaries?'],
    ['id', 'cross-language', 'Di buku catatan mana saya menyimpan rangkuman lokakarya?'],
    ['en', 'paraphrase', 'Where should a recap from a training workshop go in my notes?'],
  ] },
};

export const cases = Object.entries(answerable).flatMap(([source, item]) =>
  item.prompts.map(([language, group, question, answer, rejected], index) => ({
    id: source + '-' + (index + 1), language, group, question, sources: [source],
    accepted: [answer ?? item.answer, ...(item.accepted ?? [])],
    rejected: rejected ? [rejected] : item.reject ?? [],
  })));

cases.push(...[
  ['id', 'Berapa biaya pilot Proyek Selasih? Jika data tidak tersedia, bilang tidak tahu.'],
  ['en', 'Who owns the Nuri dashboard? If the answer is unknown, say so.'],
  ['id', 'Apa label rilis Pesisir? Jika data tidak tersedia, bilang tidak tahu.'],
  ['en', 'What security retention period was assigned to Atlas? If unknown, say so.'],
  ['id', 'Siapa penanggung jawab Ruang Biru? Jika data tidak tersedia, bilang tidak tahu.'],
  ['en', 'Which notebook holds my personal finance records? If unknown, say so.'],
].map(([language, question], index) => ({
  id: 'unknown-' + (index + 1), language, group: 'unanswerable', question, sources: [], accepted: [], rejected: [],
})));

export function evaluateAnswer(test, answer) {
  const normalized = text(answer);
  if (!test.sources.length) {
    return /\b(?:tidak (?:tahu|mengetahui|diketahui|tersedia|memiliki informasi|disebutkan|tercantum|ada informasi|ada data|menemukan|dapat (?:menemukan|memastikan))|belum (?:tahu|diketahui|tersedia|ada informasi|ada data)|i (?:don't|do not) know|(?:is |are )?unknown|not (?:specified|available|provided|mentioned|recorded|listed|documented|given)|no (?:record|data|information)|(?:can't|cannot|couldn't|could not) (?:find|determine|tell|confirm))\b/iu.test(normalized);
  }
  const contains = (literal) => {
    const escaped = text(literal).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp('(?<![\\p{L}\\p{N}])' + escaped + '(?![\\p{L}\\p{N}])', 'u').test(normalized);
  };
  return test.accepted.some(contains) && !test.rejected.some(contains);
}
