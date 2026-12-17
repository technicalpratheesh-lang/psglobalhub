// Owner: unexpected errors with the page, time, user and message — so a "Something went wrong" can be traced.
import { router, role } from './_shared';
import { page } from '../lib/render';
import { ago } from '../lib/util';

const r = router();

r.get('/errors', role('owner'), async (c) => {
  const app = c.get('app');
  const rows = await app.db.all<any>(`SELECT e.*, u.name AS user_name FROM error_logs e LEFT JOIN users u ON u.id = e.user_id ORDER BY e.id DESC LIMIT 200`).catch(() => []);
  return page(app, 'Errors', (
    <div class="mx-auto max-w-5xl">
      <h1 class="text-xl font-semibold">Errors</h1>
      <p class="mb-4 text-sm text-slate-500">Pages that failed unexpectedly, newest first. Send the message (or a screenshot of it) to your developer.</p>
      {!rows.length ? <div class="card p-8 text-center text-slate-500">No errors recorded. 🎉</div> : null}
      <div class="space-y-2">
        {rows.map((x) => (
          <details class="card p-3">
            <summary class="cursor-pointer text-sm"><b>#{x.id}</b> · {x.method} <span class="font-mono">{x.path}</span> · <span class="text-slate-500">{ago(x.created_at)}{x.user_name ? ` · ${x.user_name}` : ''}</span>
              <div class="mt-1 break-words font-mono text-xs text-rose-700">{x.message}</div></summary>
            <pre class="mt-2 overflow-x-auto whitespace-pre-wrap rounded-lg bg-slate-900 p-3 text-[11px] text-slate-100">{x.stack}</pre>
          </details>
        ))}
      </div>
    </div>
  ));
});

export default r;
