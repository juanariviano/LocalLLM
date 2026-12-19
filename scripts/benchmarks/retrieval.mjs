import pg from 'pg';

const url = process.env.DATABASE_URL;
const rows = Number(process.argv[2] ?? 5000);
if (!url || !['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname)) {
  throw new Error('DATABASE_URL must point to local PostgreSQL.');
}
if (!Number.isSafeInteger(rows) || rows < 1000 || rows > 20000) {
  throw new Error('Use a synthetic row count from 1000 to 20000.');
}

const client = new pg.Client({ connectionString: url });
const topK = 10;
const queryCount = 12;
const trials = 3;
const exactSql = 'SELECT id FROM retrieval_bench ORDER BY embedding <=> $1::vector LIMIT 10';

function timings(samples) {
  const sorted = samples.toSorted((a, b) => a - b);
  const percentile = (p) => Number(sorted[Math.ceil(sorted.length * p) - 1].toFixed(3));
  return { p50Ms: percentile(0.5), p95Ms: percentile(0.95) };
}

async function sample(sql, inputs, expected) {
  const durations = [];
  const matches = [];
  let relevant = 0;
  for (let trial = 0; trial < trials; trial++) {
    for (const [index, input] of inputs.entries()) {
      const started = performance.now();
      const { rows } = await client.query(sql, [input]);
      durations.push(performance.now() - started);
      const ids = rows.map(({ id }) => id);
      if (trial === 0) matches.push(ids);
      if (expected) relevant += ids.filter((id) => expected[index].includes(id)).length;
    }
  }
  return {
    ...timings(durations),
    recallAt10: expected ? Number((relevant / (inputs.length * trials * topK)).toFixed(3)) : 1,
    matches,
  };
}

await client.connect();
try {
  await client.query("SET statement_timeout = '90s'");
  const live = await client.query(`
    WITH candidates AS (
      SELECT id, embedding, embedding_model FROM memories
      WHERE is_active AND is_confirmed AND embedding IS NOT NULL
      UNION ALL
      SELECT id, embedding, embedding_model FROM knowledge_chunks
    )
    SELECT embedding::text AS embedding, embedding_model,
      (SELECT count(*)::int FROM candidates c WHERE c.embedding_model = sample.embedding_model) AS candidates
    FROM candidates sample
    ORDER BY candidates DESC LIMIT 1
  `);
  if (live.rows.length) {
    const { embedding, embedding_model, candidates } = live.rows[0];
    const durations = [];
    for (let trial = 0; trial < 24; trial++) {
      const started = performance.now();
      await client.query(`
        WITH candidates AS (
          SELECT id, embedding FROM memories
          WHERE is_active AND is_confirmed AND embedding IS NOT NULL AND embedding_model = $2
          UNION ALL
          SELECT id, embedding FROM knowledge_chunks WHERE embedding_model = $2
        )
        SELECT id, count(*) OVER () FROM candidates ORDER BY embedding <=> $1::vector, id LIMIT 5
      `, [embedding, embedding_model]);
      durations.push(performance.now() - started);
    }
    console.log(JSON.stringify({ workload: 'current exact', candidates, ...timings(durations) }));
  }

  await client.query('CREATE TEMP TABLE retrieval_bench (id integer PRIMARY KEY, embedding vector(1024) NOT NULL)');
  await client.query('SELECT setseed(0.42)');
  await client.query(`
    INSERT INTO retrieval_bench (id, embedding)
    SELECT id, ARRAY(SELECT random() * 2 - 1 FROM generate_series(1, 1024 + id % 2) AS dims
                     WHERE dims <= 1024)::vector
    FROM generate_series(1, $1::int) AS id
  `, [rows + queryCount]);
  const queries = await client.query('DELETE FROM retrieval_bench WHERE id > $1 RETURNING embedding::text AS vector', [rows]);
  const inputs = queries.rows.map(({ vector }) => vector);
  await client.query('ANALYZE retrieval_bench');
  const variantCount = await client.query('SELECT count(DISTINCT embedding::text)::int AS count FROM retrieval_bench WHERE id <= 12');
  if (variantCount.rows[0].count !== 12) throw new Error('Synthetic vectors are not distinct.');

  const { matches, ...exact } = await sample(exactSql, inputs);
  console.log(JSON.stringify({ workload: 'synthetic exact', candidates: rows, ...exact }));

  const indexes = [
    {
      name: 'HNSW halfvec',
      create: 'USING hnsw ((embedding::halfvec(1024)) halfvec_cosine_ops)',
      configure: 'SET hnsw.ef_search = 120',
      sql: `
        WITH shortlist AS MATERIALIZED (
          SELECT id, embedding FROM retrieval_bench
          ORDER BY embedding::halfvec(1024) <=> $1::vector::halfvec(1024)
          LIMIT 100
        )
        SELECT id FROM shortlist ORDER BY embedding <=> $1::vector LIMIT 10
      `,
    },
    {
      name: 'IVFFlat',
      create: 'USING ivfflat (embedding vector_cosine_ops) WITH (lists = 10)',
      configure: 'SET ivfflat.probes = 3',
      sql: exactSql,
    },
    {
      name: 'HNSW binary + exact rerank',
      create: 'USING hnsw ((binary_quantize(embedding)::bit(1024)) bit_hamming_ops)',
      configure: 'SET hnsw.ef_search = 120',
      sql: `
        WITH shortlist AS MATERIALIZED (
          SELECT id, embedding FROM retrieval_bench
          ORDER BY binary_quantize(embedding)::bit(1024) <~> binary_quantize($1::vector)::bit(1024)
          LIMIT 100
        )
        SELECT id FROM shortlist ORDER BY embedding <=> $1::vector LIMIT 10
      `,
    },
  ];
  await client.query('SET enable_seqscan = off');
  for (const index of indexes) {
    const started = performance.now();
    await client.query(`CREATE INDEX retrieval_bench_ann ON retrieval_bench ${index.create}`);
    const buildMs = Math.round(performance.now() - started);
    await client.query(index.configure);
    const plan = await client.query(`EXPLAIN ${index.sql}`, [inputs[0]]);
    if (!plan.rows.some((row) => row['QUERY PLAN'].includes('Index Scan using retrieval_bench_ann'))) {
      throw new Error(`Expected index scan for ${index.name}.`);
    }
    const size = await client.query("SELECT pg_relation_size('retrieval_bench_ann')::int AS bytes");
    const { p50Ms, p95Ms, recallAt10 } = await sample(index.sql, inputs, matches);
    console.log(JSON.stringify({ workload: index.name, candidates: rows, p50Ms, p95Ms, recallAt10, buildMs, indexBytes: size.rows[0].bytes }));
    await client.query('DROP INDEX retrieval_bench_ann');
  }
} finally {
  await client.end();
}
