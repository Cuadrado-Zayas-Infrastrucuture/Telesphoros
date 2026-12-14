#!/usr/bin/env node
/**
 * Local pharmacist signing tool for Telesphoros (one pharmacist signature signs; a second is optional):
 *   - Frozen vocabulary amendments (docs/design/plans/vocabulary-amendment-*.md)
 *   - Clinical validation notes (docs/clinical-validation/*.md)
 *   - Help-content glossary & articles (packages/help-content/src/glossary.en.json & help.en.json)
 *
 * Usage:
 *   pnpm vocab:sign                                   Start localhost web UI (127.0.0.1:4318)
 *   pnpm vocab:sign -- --port 4320                    Start web UI on a custom localhost port
 *   pnpm vocab:sign -- --status                       Print signed/draft counts and items
 *   pnpm vocab:sign -- --verify                       Verify all schemas, safety rules, and sign-off digests
 *   pnpm vocab:sign -- --sign-amendment --ids all --signer1 "Name|PharmD|YYYY-MM-DD" [--signer2 "Name|PharmD|YYYY-MM-DD"]
 *   pnpm vocab:sign -- --sign-validation --ids validation-phenoconversion --signer1 ... [--signer2 ...]
 *   pnpm vocab:sign -- --sign-glossary --ids cpic,phenotype --signer1 ... [--signer2 ...]
 *   pnpm vocab:sign -- --sign-help --ids __refusal__,what-help-answers --signer1 ... [--signer2 ...]
 *   Add --dry-run to preview without writing files.
 */
import http from 'node:http';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  loadWorkspaceState,
  signGlossaryEntries,
  signHelpItems,
  signMarkdownDoc,
  unsignGlossaryEntries,
  unsignHelpItems,
  unsignMarkdownDoc,
  verifyWorkspace,
} from './sign-vocabulary-core.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_REPO_ROOT = resolve(__dirname, '../..');

export function parseSignerArg(raw) {
  if (typeof raw !== 'string') throw new Error('Signer must be formatted as "Name|Role|YYYY-MM-DD".');
  const parts = raw.split('|').map((s) => s.trim());
  if (parts.length !== 3 || parts.some((p) => !p)) {
    throw new Error(`Invalid signer "${raw}". Expected "Name|Role|YYYY-MM-DD".`);
  }
  return { name: parts[0], role: parts[1], date: parts[2] };
}

export function parseIdsArg(raw) {
  if (!raw || raw === 'all') return 'all';
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function parseCliArgs(argv) {
  const args = { flags: new Set(), values: {} };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      args.values[key] = next;
      i += 1;
    } else {
      args.flags.add(key);
    }
  }
  return args;
}

function readJsonBody(req) {
  return new Promise((resolveBody, rejectBody) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 1024) {
        rejectBody(new Error('Request body too large.'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw.trim()) {
        resolveBody({});
        return;
      }
      try {
        resolveBody(JSON.parse(raw));
      } catch {
        rejectBody(new Error('Invalid JSON body.'));
      }
    });
    req.on('error', rejectBody);
  });
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

export function renderHtmlUi() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Telesphoros — Local Pharmacist Signing Workbench</title>
  <style>
    :root {
      --bg: #f6f8fa;
      --surface: #ffffff;
      --border: #d0d7de;
      --text: #1f2328;
      --muted: #59636e;
      --accent: #0969da;
      --ok-bg: #dafbe1;
      --ok-fg: #116329;
      --warn-bg: #fff8c5;
      --warn-fg: #7d4e00;
      --err-bg: #ffebe9;
      --err-fg: #a40e26;
    }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; background: var(--bg); color: var(--text); line-height: 1.45; }
    header { background: var(--surface); border-bottom: 1px solid var(--border); padding: 16px 24px; position: sticky; top: 0; z-index: 10; }
    .header-top { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 12px; }
    h1 { font-size: 18px; margin: 0; }
    .subtitle { font-size: 13px; color: var(--muted); margin: 2px 0 0; }
    .signers { display: grid; grid-template-columns: repeat(auto-fit, minmax(310px, 1fr)); gap: 12px; }
    .signer-box { border: 1px solid var(--border); border-radius: 8px; padding: 10px 12px; background: var(--bg); }
    .signer-box h2 { font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); margin: 0 0 8px; }
    .row { display: grid; grid-template-columns: 1.3fr 1fr 0.9fr; gap: 8px; }
    label { display: flex; flex-direction: column; font-size: 12px; color: var(--muted); gap: 3px; }
    input, textarea, select { font: inherit; font-size: 13px; padding: 6px 8px; border: 1px solid var(--border); border-radius: 6px; background: var(--surface); color: var(--text); }
    textarea { width: 100%; min-height: 70px; resize: vertical; }
    main { max-width: 1120px; margin: 20px auto; padding: 0 24px 64px; }
    .tabs { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 16px; }
    .tab { border: 1px solid var(--border); background: var(--surface); padding: 8px 14px; border-radius: 8px; cursor: pointer; font-weight: 600; font-size: 13px; }
    .tab.active { background: var(--accent); color: #fff; border-color: var(--accent); }
    .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 12px; font-weight: 600; }
    .badge-ok { background: var(--ok-bg); color: var(--ok-fg); }
    .badge-warn { background: var(--warn-bg); color: var(--warn-fg); }
    .badge-err { background: var(--err-bg); color: var(--err-fg); }
    .card { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 16px; margin-bottom: 14px; }
    .card-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 10px; margin-bottom: 10px; }
    .card-title { font-weight: 700; font-size: 15px; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; color: var(--muted); }
    table { width: 100%; border-collapse: collapse; margin: 10px 0; font-size: 13px; }
    th, td { border: 1px solid var(--border); padding: 8px; text-align: left; vertical-align: top; }
    th { background: var(--bg); }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 12px; }
    button.btn { padding: 7px 13px; border-radius: 6px; border: 1px solid var(--border); background: var(--surface); cursor: pointer; font-weight: 600; font-size: 13px; }
    button.btn-primary { background: var(--accent); color: #fff; border-color: var(--accent); }
    button.btn-danger { color: var(--err-fg); border-color: #f3c1c1; }
    button:disabled { opacity: 0.5; cursor: not-allowed; }
    .toast { position: fixed; bottom: 20px; right: 20px; padding: 12px 16px; border-radius: 8px; font-size: 13px; font-weight: 600; box-shadow: 0 4px 16px rgba(0,0,0,0.12); display: none; max-width: 480px; }
    .toast.show { display: block; }
    .toolbar { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 14px; }
    pre.preview { background: var(--bg); border: 1px solid var(--border); padding: 12px; border-radius: 6px; max-height: 280px; overflow: auto; font-size: 12px; white-space: pre-wrap; }
    .footer-note { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 14px 16px; margin-top: 24px; font-size: 13px; }
  </style>
</head>
<body>
  <header>
    <div class="header-top">
      <div>
        <h1>Telesphoros — Local Pharmacist Signing Workbench</h1>
        <div class="subtitle">Localhost-only · Synthetic/documentation governance · Writes directly to working tree for git diff &amp; PR</div>
      </div>
      <div id="signer-status" class="badge badge-warn">Enter a pharmacist signer</div>
    </div>
    <div class="signers">
      <div class="signer-box">
        <h2>Pharmacist 1 (Founder)</h2>
        <div class="row">
          <label>Full Name<input id="s1-name" placeholder="Dr. Founder Name" /></label>
          <label>Role<input id="s1-role" value="Pharmacist (PharmD)" /></label>
          <label>Date<input id="s1-date" type="date" /></label>
        </div>
      </div>
      <div class="signer-box">
        <h2>Pharmacist 2 (Co-founder, optional)</h2>
        <div class="row">
          <label>Full Name<input id="s2-name" placeholder="Dr. Co-founder Name" /></label>
          <label>Role<input id="s2-role" value="Pharmacist (PharmD)" /></label>
          <label>Date<input id="s2-date" type="date" /></label>
        </div>
      </div>
    </div>
  </header>

  <main>
    <div class="tabs">
      <button class="tab active" data-tab="amendments" id="tab-amendments">Frozen Vocabulary Amendments</button>
      <button class="tab" data-tab="validations" id="tab-validations">Clinical Validation Notes</button>
      <button class="tab" data-tab="glossary" id="tab-glossary">Help Glossary</button>
      <button class="tab" data-tab="help" id="tab-help">Help Articles &amp; Refusal</button>
    </div>

    <div id="content">Loading workspace state…</div>

    <div class="footer-note">
      <strong>Next steps after signing:</strong>
      <ol style="margin:6px 0 0; padding-left:20px;">
        <li>Inspect changes with <code>git diff</code>.</li>
        <li>Run <code>pnpm vocab:sign -- --verify</code> to confirm all schemas, zero-reassurance rules, and SHA-256 digests pass.</li>
        <li>If you signed glossary or help entries, run <code>pnpm --filter @telesphoros/help-content test</code> (and update the draft-only pinning assertion in <code>glossary.test.ts</code> / <code>help.test.ts</code> in the same sign-off PR).</li>
      </ol>
    </div>
  </main>

  <div id="toast" class="toast"></div>

  <script>
    const today = new Date().toISOString().slice(0, 10);
    let activeTab = 'amendments';
    let filterStatus = 'all';
    let state = null;

    const fields = ['s1-name', 's1-role', 's1-date', 's2-name', 's2-role', 's2-date'];
    for (const id of fields) {
      const el = document.getElementById(id);
      const saved = localStorage.getItem('telesphoros-signer-' + id);
      if (saved) el.value = saved;
      else if (id.endsWith('-date')) el.value = today;
      el.addEventListener('input', () => {
        localStorage.setItem('telesphoros-signer-' + id, el.value);
        updateSignerBadge();
      });
    }

    function getSigners() {
      return [
        { name: document.getElementById('s1-name').value.trim(), role: document.getElementById('s1-role').value.trim(), date: document.getElementById('s1-date').value.trim() },
        { name: document.getElementById('s2-name').value.trim(), role: document.getElementById('s2-role').value.trim(), date: document.getElementById('s2-date').value.trim() },
      ].filter((s) => s.name);
    }

    function signersReady() {
      const signers = getSigners();
      if (signers.length === 0 || signers.some((s) => !s.name || !s.role || !s.date)) return { ok: false, msg: 'Enter a pharmacist signer' };
      const names = signers.map((s) => s.name.toLowerCase().replace(/\\s+/g, ' '));
      if (new Set(names).size !== names.length) {
        return { ok: false, msg: 'Signers must be distinct pharmacists' };
      }
      return { ok: true, msg: signers.length === 1 ? 'Ready: 1 pharmacist' : 'Ready: 2 independent pharmacists' };
    }

    function updateSignerBadge() {
      const res = signersReady();
      const el = document.getElementById('signer-status');
      el.textContent = res.msg;
      el.className = 'badge ' + (res.ok ? 'badge-ok' : 'badge-warn');
    }

    function toast(msg, isError = false) {
      const el = document.getElementById('toast');
      el.textContent = msg;
      el.className = 'toast show ' + (isError ? 'badge-err' : 'badge-ok');
      clearTimeout(window.__toastTimer);
      window.__toastTimer = setTimeout(() => { el.className = 'toast'; }, 4200);
    }

    function esc(s) {
      return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    async function api(path, body) {
      const res = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Request failed');
      return data;
    }

    async function refresh() {
      state = await api('/api/state');
      const s = state.summary;
      document.getElementById('tab-amendments').textContent = 'Frozen Vocabulary Amendments (' + s.amendments.signed + '/' + s.amendments.total + ')';
      document.getElementById('tab-validations').textContent = 'Clinical Validation Notes (' + s.validations.signed + '/' + s.validations.total + ')';
      document.getElementById('tab-glossary').textContent = 'Help Glossary (' + s.glossary.signed + '/' + s.glossary.total + ')';
      document.getElementById('tab-help').textContent = 'Help Articles & Refusal (' + s.help.signed + '/' + s.help.total + ')';
      render();
    }

    function renderMarkdownSection(docs) {
      return docs.map((doc) => {
        const badge = doc.verificationErrors.length
          ? '<span class="badge badge-err">Digest / Verification Error</span>'
          : doc.status === 'signed'
            ? '<span class="badge badge-ok">Signed</span>'
            : '<span class="badge badge-warn">Draft — Awaiting 2 Pharmacists</span>';
        const safety = doc.safetyIssues.length
          ? '<div class="badge badge-err" style="margin-bottom:8px;">Safety: ' + esc(doc.safetyIssues.join(' | ')) + '</div>'
          : '<div class="badge badge-ok" style="margin-bottom:8px;">Zero-reassurance check passed</div>';
        const codesTable = doc.proposedCodes.length ? (
          '<table><thead><tr><th>Code</th><th>Outcome</th><th>Plain Message</th><th>Reviewer Action</th><th>Precedence</th></tr></thead><tbody>' +
          doc.proposedCodes.map((r) => '<tr><td><code>' + esc(r.code) + '</code></td><td><code>' + esc(r.outcome) + '</code></td><td>' + esc(r.message) + '</td><td>' + esc(r.reviewerAction) + '</td><td>' + esc(r.precedenceSlot) + '</td></tr>').join('') +
          '</tbody></table>'
        ) : '';
        const signedInfo = doc.signoff
          ? '<div class="mono" style="margin:6px 0;">Signed by: ' + doc.signoff.signers.map((x) => esc(x.name + ' (' + x.role + ', ' + x.date + ')')).join(' &amp; ') + '</div>'
          : '';
        const verErrs = doc.verificationErrors.length
          ? '<div class="badge badge-err" style="display:block;margin:6px 0;">' + esc(doc.verificationErrors.join(' ')) + '</div>'
          : '';
        return '<div class="card">' +
          '<div class="card-head"><div><div class="card-title">' + esc(doc.title) + '</div><div class="mono">' + esc(doc.relPath) + ' · ' + esc(doc.currentDigest.slice(0, 22)) + '…</div></div>' + badge + '</div>' +
          safety + verErrs + signedInfo + codesTable +
          '<details style="margin-top:8px;"><summary style="cursor:pointer;font-size:13px;font-weight:600;">View full document markdown</summary><pre class="preview">' + esc(doc.markdown) + '</pre></details>' +
          '<div style="margin-top:10px;"><label>Optional review notes<input id="notes-' + esc(doc.id) + '" placeholder="e.g., Reviewed wording against CPIC 2026 & Spec 038" value="' + esc(doc.signoff?.notes || '') + '" /></label></div>' +
          '<div class="actions">' +
            '<button class="btn btn-primary" onclick="signDoc(\\'' + esc(doc.id) + '\\')">Sign with Both Pharmacists</button>' +
            (doc.status === 'signed' ? '<button class="btn btn-danger" onclick="unsignDoc(\\'' + esc(doc.id) + '\\')">Revert to Draft</button>' : '') +
          '</div>' +
        '</div>';
      }).join('');
    }

    function renderGlossary() {
      const items = state.glossary.entries.filter((e) => filterStatus === 'all' || e.status === filterStatus);
      const draftIds = items.filter((e) => e.status === 'draft').map((e) => e.id);
      const toolbar = '<div class="toolbar">' +
        '<div>Filter: <select onchange="setFilter(this.value)"><option value="all"' + (filterStatus==='all'?' selected':'') + '>All</option><option value="draft"' + (filterStatus==='draft'?' selected':'') + '>Draft only</option><option value="signed"' + (filterStatus==='signed'?' selected':'') + '>Signed only</option></select></div>' +
        '<button class="btn btn-primary" ' + (draftIds.length === 0 ? 'disabled' : '') + ' onclick="signGlossaryBatch()">Sign All Visible Drafts (' + draftIds.length + ')</button>' +
      '</div>';
      return toolbar + items.map((e) => {
        const badge = e.status === 'signed' ? '<span class="badge badge-ok">Signed</span>' : '<span class="badge badge-warn">Draft</span>';
        const signedLine = e.signedBy.length ? '<div class="mono">Signed by: ' + e.signedBy.map((s) => esc(s.name + ' (' + s.date + ')')).join(', ') + '</div>' : '';
        return '<div class="card">' +
          '<div class="card-head"><div><div class="card-title">' + esc(e.term) + ' <span class="mono">(' + esc(e.id) + ')</span></div><div class="mono">Aliases: ' + esc(e.aliases.join(', ')) + '</div></div>' + badge + '</div>' +
          signedLine +
          '<label style="margin-top:8px;">Definition body<textarea id="gl-body-' + esc(e.id) + '">' + esc(e.body) + '</textarea></label>' +
          '<label style="margin-top:8px;">Reviewed against (optional, comma-separated)<input id="gl-ref-' + esc(e.id) + '" value="' + esc((e.reviewedAgainst || []).join(', ')) + '" placeholder="e.g., CPIC Term Standardization 2016" /></label>' +
          '<div class="actions">' +
            '<button class="btn btn-primary" onclick="signGlossaryOne(\\'' + esc(e.id) + '\\')">Save &amp; Sign</button>' +
            (e.status === 'signed' ? '<button class="btn btn-danger" onclick="unsignGlossaryOne(\\'' + esc(e.id) + '\\')">Revert to Draft</button>' : '') +
          '</div>' +
        '</div>';
      }).join('');
    }

    function renderHelp() {
      const list = [];
      if (state.help.refusal) list.push({ id: '__refusal__', title: 'Patient-Question Refusal Sentence', body: [state.help.refusal.body], status: state.help.refusal.status, signedBy: state.help.refusal.signedBy, isRefusal: true });
      for (const a of state.help.articles) list.push(a);
      const items = list.filter((item) => filterStatus === 'all' || item.status === filterStatus);
      const draftIds = items.filter((item) => item.status === 'draft').map((item) => item.id);
      const toolbar = '<div class="toolbar">' +
        '<div>Filter: <select onchange="setFilter(this.value)"><option value="all"' + (filterStatus==='all'?' selected':'') + '>All</option><option value="draft"' + (filterStatus==='draft'?' selected':'') + '>Draft only</option><option value="signed"' + (filterStatus==='signed'?' selected':'') + '>Signed only</option></select></div>' +
        '<button class="btn btn-primary" ' + (draftIds.length === 0 ? 'disabled' : '') + ' onclick="signHelpBatch()">Sign All Visible Drafts (' + draftIds.length + ')</button>' +
      '</div>';
      return toolbar + items.map((item) => {
        const badge = item.status === 'signed' ? '<span class="badge badge-ok">Signed</span>' : '<span class="badge badge-warn">Draft</span>';
        const signedLine = item.signedBy.length ? '<div class="mono">Signed by: ' + item.signedBy.map((s) => esc(s.name + ' (' + s.date + ')')).join(', ') + '</div>' : '';
        return '<div class="card">' +
          '<div class="card-head"><div><div class="card-title">' + esc(item.title) + ' <span class="mono">(' + esc(item.id) + ')</span></div></div>' + badge + '</div>' +
          signedLine +
          '<label style="margin-top:8px;">Body (one paragraph per blank line)<textarea id="help-body-' + esc(item.id) + '">' + esc(item.body.join('\\n\\n')) + '</textarea></label>' +
          '<div class="actions">' +
            '<button class="btn btn-primary" onclick="signHelpOne(\\'' + esc(item.id) + '\\', ' + (item.isRefusal ? 'true' : 'false') + ')">Save &amp; Sign</button>' +
            (item.status === 'signed' ? '<button class="btn btn-danger" onclick="unsignHelpOne(\\'' + esc(item.id) + '\\')">Revert to Draft</button>' : '') +
          '</div>' +
        '</div>';
      }).join('');
    }

    function render() {
      const el = document.getElementById('content');
      if (!state) return;
      if (activeTab === 'amendments') el.innerHTML = renderMarkdownSection(state.amendments);
      else if (activeTab === 'validations') el.innerHTML = renderMarkdownSection(state.validations);
      else if (activeTab === 'glossary') el.innerHTML = renderGlossary();
      else el.innerHTML = renderHelp();
    }

    window.setFilter = (v) => { filterStatus = v; render(); };

    window.signDoc = async (docId) => {
      try {
        const notes = document.getElementById('notes-' + docId)?.value || '';
        const res = await api('/api/sign/doc', { docId, signers: getSigners(), notes });
        toast('Signed ' + res.relPath + ' (' + res.contentSha256.slice(0, 18) + '…)');
        await refresh();
      } catch (err) { toast(err.message, true); }
    };
    window.unsignDoc = async (docId) => {
      try {
        const res = await api('/api/unsign/doc', { docId });
        toast('Reverted ' + res.relPath + ' to draft');
        await refresh();
      } catch (err) { toast(err.message, true); }
    };
    window.signGlossaryOne = async (id) => {
      try {
        const body = document.getElementById('gl-body-' + id).value;
        const refRaw = document.getElementById('gl-ref-' + id).value;
        const reviewedAgainst = refRaw.split(',').map((s) => s.trim()).filter(Boolean);
        await api('/api/sign/glossary', { ids: [id], signers: getSigners(), edits: { [id]: { body, reviewedAgainst } } });
        toast('Signed glossary entry: ' + id);
        await refresh();
      } catch (err) { toast(err.message, true); }
    };
    window.signGlossaryBatch = async () => {
      try {
        const ids = state.glossary.entries.filter((e) => (filterStatus === 'all' || e.status === filterStatus) && e.status === 'draft').map((e) => e.id);
        await api('/api/sign/glossary', { ids, signers: getSigners() });
        toast('Signed ' + ids.length + ' glossary entries');
        await refresh();
      } catch (err) { toast(err.message, true); }
    };
    window.unsignGlossaryOne = async (id) => {
      try {
        await api('/api/unsign/glossary', { ids: [id] });
        toast('Reverted glossary entry to draft: ' + id);
        await refresh();
      } catch (err) { toast(err.message, true); }
    };
    window.signHelpOne = async (id, isRefusal) => {
      try {
        const raw = document.getElementById('help-body-' + id).value;
        const edit = isRefusal ? { body: raw.trim() } : { body: raw.split(/\\n\\s*\\n/).map((p) => p.trim()).filter(Boolean) };
        await api('/api/sign/help', { ids: [id], signers: getSigners(), edits: { [id]: edit } });
        toast('Signed help item: ' + id);
        await refresh();
      } catch (err) { toast(err.message, true); }
    };
    window.signHelpBatch = async () => {
      try {
        const ids = [];
        if (state.help.refusal && state.help.refusal.status === 'draft') ids.push('__refusal__');
        for (const a of state.help.articles) if (a.status === 'draft') ids.push(a.id);
        await api('/api/sign/help', { ids, signers: getSigners() });
        toast('Signed ' + ids.length + ' help items');
        await refresh();
      } catch (err) { toast(err.message, true); }
    };
    window.unsignHelpOne = async (id) => {
      try {
        await api('/api/unsign/help', { ids: [id] });
        toast('Reverted help item to draft: ' + id);
        await refresh();
      } catch (err) { toast(err.message, true); }
    };

    for (const btn of document.querySelectorAll('.tab')) {
      btn.addEventListener('click', () => {
        for (const b of document.querySelectorAll('.tab')) b.classList.remove('active');
        btn.classList.add('active');
        activeTab = btn.dataset.tab;
        render();
      });
    }

    updateSignerBadge();
    refresh();
  </script>
</body>
</html>`;
}

export function createSigningServer(repoRoot = DEFAULT_REPO_ROOT) {
  const html = renderHtmlUi();
  return http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    try {
      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(html);
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/state') {
        sendJson(res, 200, loadWorkspaceState(repoRoot));
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/verify') {
        sendJson(res, 200, verifyWorkspace(repoRoot));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/sign/doc') {
        const body = await readJsonBody(req);
        sendJson(res, 200, signMarkdownDoc(repoRoot, body));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/unsign/doc') {
        const body = await readJsonBody(req);
        sendJson(res, 200, unsignMarkdownDoc(repoRoot, body));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/sign/glossary') {
        const body = await readJsonBody(req);
        sendJson(res, 200, signGlossaryEntries(repoRoot, body));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/unsign/glossary') {
        const body = await readJsonBody(req);
        sendJson(res, 200, unsignGlossaryEntries(repoRoot, body));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/sign/help') {
        const body = await readJsonBody(req);
        sendJson(res, 200, signHelpItems(repoRoot, body));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/unsign/help') {
        const body = await readJsonBody(req);
        sendJson(res, 200, unsignHelpItems(repoRoot, body));
        return;
      }
      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
    }
  });
}

export async function runCli(argv, defaultRepoRoot = DEFAULT_REPO_ROOT) {
  const args = parseCliArgs(argv);
  const repoRoot = args.values.repo ? resolve(args.values.repo) : defaultRepoRoot;
  const dryRun = args.flags.has('dry-run');

  if (args.flags.has('status')) {
    const state = loadWorkspaceState(repoRoot);
    const s = state.summary;
    const lines = [
      'Telesphoros Pharmacist Sign-Off Status',
      `  Frozen vocabulary amendments : ${s.amendments.signed}/${s.amendments.total} signed`,
      `  Clinical validation notes    : ${s.validations.signed}/${s.validations.total} signed`,
      `  Help glossary entries        : ${s.glossary.signed}/${s.glossary.total} signed`,
      `  Help articles + refusal      : ${s.help.signed}/${s.help.total} signed`,
    ];
    return { exitCode: 0, output: `${lines.join('\n')}\n` };
  }

  if (args.flags.has('verify')) {
    const result = verifyWorkspace(repoRoot);
    if (result.valid) {
      return { exitCode: 0, output: 'OK: All vocabulary amendments, validation notes, glossary entries, and help articles pass sign-off and safety checks.\n' };
    }
    return { exitCode: 1, output: `FAIL:\n${result.errors.map((e) => `  - ${e}`).join('\n')}\n` };
  }

  const signMode = ['sign-amendment', 'sign-validation', 'sign-glossary', 'sign-help'].find((f) => args.flags.has(f));
  if (signMode) {
    const signers = [parseSignerArg(args.values.signer1), ...(args.values.signer2 ? [parseSignerArg(args.values.signer2)] : [])];
    const ids = parseIdsArg(args.values.ids);
    const notes = args.values.notes || '';
    if (signMode === 'sign-amendment' || signMode === 'sign-validation') {
      const state = loadWorkspaceState(repoRoot);
      const pool = signMode === 'sign-amendment' ? state.amendments : state.validations;
      const targetIds = ids === 'all' ? pool.map((d) => d.id) : ids;
      const results = targetIds.map((docId) => signMarkdownDoc(repoRoot, { docId, signers, notes, dryRun }));
      return {
        exitCode: 0,
        output: `${results.map((r) => `${dryRun ? '[dry-run] ' : ''}Signed ${r.relPath} (${r.contentSha256})`).join('\n')}\n`,
      };
    }
    if (signMode === 'sign-glossary') {
      const res = signGlossaryEntries(repoRoot, { ids, signers, dryRun });
      return { exitCode: 0, output: `${dryRun ? '[dry-run] ' : ''}Signed ${res.updatedIds.length} glossary entry(ies) in ${res.relPath}\n` };
    }
    if (signMode === 'sign-help') {
      const res = signHelpItems(repoRoot, { ids, signers, dryRun });
      return { exitCode: 0, output: `${dryRun ? '[dry-run] ' : ''}Signed ${res.updatedIds.length} help item(s) in ${res.relPath}\n` };
    }
  }

  const port = args.values.port ? Number(args.values.port) : 4318;
  const server = createSigningServer(repoRoot);
  await new Promise((resolveListen) => server.listen(port, '127.0.0.1', resolveListen));
  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;
  return {
    exitCode: 0,
    server,
    url: `http://127.0.0.1:${actualPort}`,
    output: `Telesphoros signing workbench listening at http://127.0.0.1:${actualPort}\nPress Ctrl+C to stop.\n`,
  };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  runCli(process.argv.slice(2))
    .then((res) => {
      process.stdout.write(res.output);
      if (!res.server) process.exit(res.exitCode);
    })
    .catch((err) => {
      process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
      process.exit(1);
    });
}
