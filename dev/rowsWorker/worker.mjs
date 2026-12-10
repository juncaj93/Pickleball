// Zip 148: a tiny Worker that lends its local D1 database (the same engine Cloudflare runs) to scripts/zip148-rows.ts, and hands back the
// `rows_read` number D1 bills for every statement. Local only: `wrangler dev --local` runs it on this machine, never on Cloudflare.
export default {
  async fetch(req, env) {
    const body = await req.json();
    const run = async (c) => {
      const s = env.DB.prepare(c.sql).bind(...(c.params || []));
      return s;
    };
    try {
      if (body.batch) {
        const res = await env.DB.batch(await Promise.all(body.batch.map(run)));
        return Response.json({ results: res.map((r) => ({ rows: r.results, rowsRead: r.meta.rows_read, rowsWritten: r.meta.rows_written })) });
      }
      const r = await (await run(body)).all();
      return Response.json({ rows: r.results, rowsRead: r.meta.rows_read, rowsWritten: r.meta.rows_written });
    } catch (e) {
      return Response.json({ error: String(e && e.message ? e.message : e) }, { status: 500 });
    }
  },
};
