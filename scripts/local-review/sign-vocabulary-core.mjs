import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const NOT_PLAIN_RE = /[<>]|\]\(|https?:|www\./i;
export const HELP_REASSURANCE_RE = /\bsafe\b|no interaction|not affected|\bnone\b/i;
export const AMENDMENT_REASSURANCE_RE = /\bsafe\b|\ball clear\b|\bnormal\b|\bOK\b|\bpreferred\b|\bresolved\b|no interaction|not affected/i;

export const SIGNOFF_START = '<!-- telesphoros-signoff:start -->';
export const SIGNOFF_END = '<!-- telesphoros-signoff:end -->';

export const DEFAULT_PATHS = Object.freeze({
  glossary: 'packages/help-content/src/glossary.en.json',
  help: 'packages/help-content/src/help.en.json',
  amendments: [
    {
      id: 'vocabulary-amendment',
      kind: 'amendment',
      title: 'Frozen Vocabulary Amendment (Ambiguity & Step-2 Phenoconversion)',
      relPath: 'docs/design/plans/vocabulary-amendment-ambiguity-and-phenoconversion.md',
    },
  ],
  validations: [
    {
      id: 'validation-phenoconversion',
      kind: 'validation',
      title: 'Step-2 Deterministic Phenoconversion Shifting Engine',
      relPath: 'docs/clinical-validation/step2-phenoconversion-engine.md',
    },
    {
      id: 'validation-ambiguity',
      kind: 'validation',
      title: 'Ambiguity-to-Action Resolver',
      relPath: 'docs/clinical-validation/ambiguity-to-action-resolver.md',
    },
  ],
});

export function normalizeTextKey(text) {
  return String(text ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function isValidIsoDate(value) {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function validateSigners(signers) {
  const errors = [];
  if (!Array.isArray(signers) || signers.length < 1) {
    errors.push('At least one pharmacist is required to sign.');
    return { valid: false, errors, normalized: [] };
  }
  const normalized = [];
  const seenNames = new Set();
  for (let i = 0; i < signers.length; i += 1) {
    const raw = signers[i];
    const name = typeof raw?.name === 'string' ? raw.name.trim() : '';
    const role = typeof raw?.role === 'string' ? raw.role.trim() : '';
    const date = typeof raw?.date === 'string' ? raw.date.trim() : '';
    if (!name) errors.push(`Signer ${i + 1}: name is required.`);
    if (!role) errors.push(`Signer ${i + 1}: role is required.`);
    if (!isValidIsoDate(date)) errors.push(`Signer ${i + 1}: date must be a valid YYYY-MM-DD date.`);
    const key = normalizeTextKey(name);
    if (key) {
      if (seenNames.has(key)) errors.push(`Duplicate signer "${name}": each signer must be a distinct pharmacist.`);
      seenNames.add(key);
    }
    normalized.push({ name, role, date });
  }
  return { valid: errors.length === 0, errors, normalized };
}

export function checkSafetyText(text, mode = 'help') {
  const issues = [];
  if (typeof text !== 'string' || text.trim().length === 0) {
    issues.push('Text cannot be empty.');
    return issues;
  }
  if (NOT_PLAIN_RE.test(text)) {
    issues.push('Plain text only: markup, Markdown links, and URLs are not allowed.');
  }
  const reassuranceRe = mode === 'amendment' ? AMENDMENT_REASSURANCE_RE : HELP_REASSURANCE_RE;
  // Signed anti-reassurance wording ("does not mean the medication is safe") warns against
  // false reassurance; strip that exact phrase before scanning so genuinely reassuring
  // wording is still blocked.
  const scanned = text.replace(/does not mean (the medication is safe|it is unsafe)/gi, '');
  const match = scanned.match(reassuranceRe);
  if (match) {
    issues.push(`Forbidden reassurance wording detected: "${match[0]}".`);
  }
  return issues;
}

function readJson(filePath) {
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

function writeJson(filePath, data) {
  writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

export function loadGlossary(repoRoot) {
  const filePath = join(repoRoot, DEFAULT_PATHS.glossary);
  const data = readJson(filePath);
  const entries = data.entries.map((entry) => ({
    ...entry,
    safetyIssues: checkSafetyText(entry.body, 'glossary'),
  }));
  return { filePath, relPath: DEFAULT_PATHS.glossary, language: data.language, entries };
}

export function validateGlossaryData(data) {
  const errors = [];
  if (data?.language !== 'en' || !Array.isArray(data?.entries)) {
    return ['Invalid glossary.en.json structure.'];
  }
  const ids = new Set();
  const aliases = new Set();
  for (const entry of data.entries) {
    if (!entry.id || ids.has(entry.id)) errors.push(`Duplicate or missing glossary id: ${entry.id}`);
    ids.add(entry.id);
    if (!Array.isArray(entry.aliases) || entry.aliases.length === 0) {
      errors.push(`Glossary "${entry.id}" must have at least one alias.`);
    } else {
      for (const alias of entry.aliases) {
        const key = normalizeTextKey(alias);
        if (!key) errors.push(`Glossary "${entry.id}" has an empty alias.`);
        else if (aliases.has(key)) errors.push(`Glossary alias "${alias}" belongs to two entries.`);
        aliases.add(key);
      }
    }
    const bodyIssues = checkSafetyText(entry.body, 'glossary');
    for (const issue of bodyIssues) errors.push(`Glossary "${entry.id}": ${issue}`);
    if (entry.status === 'signed') {
      const check = validateSigners(entry.signedBy);
      for (const err of check.errors) errors.push(`Glossary "${entry.id}": ${err}`);
    } else if (entry.status === 'draft') {
      if (Array.isArray(entry.signedBy) && entry.signedBy.length > 0) {
        errors.push(`Glossary "${entry.id}": draft entry must not list signers.`);
      }
    } else {
      errors.push(`Glossary "${entry.id}": invalid status "${entry.status}".`);
    }
  }
  return errors;
}

export function signGlossaryEntries(repoRoot, { ids, signers, edits = {}, dryRun = false }) {
  const signerCheck = validateSigners(signers);
  if (!signerCheck.valid) {
    throw new Error(signerCheck.errors.join(' '));
  }
  const filePath = join(repoRoot, DEFAULT_PATHS.glossary);
  const data = readJson(filePath);
  const targetIds = ids === 'all' ? data.entries.map((e) => e.id) : ids;
  if (!Array.isArray(targetIds) || targetIds.length === 0) {
    throw new Error('No glossary entry IDs selected.');
  }
  const idSet = new Set(targetIds);
  const updatedIds = [];

  for (const entry of data.entries) {
    if (!idSet.has(entry.id)) continue;
    const edit = edits[entry.id];
    if (edit) {
      if (typeof edit.body === 'string') entry.body = edit.body.trim();
      if (Array.isArray(edit.aliases)) entry.aliases = edit.aliases.map((a) => a.trim()).filter(Boolean);
      if (Array.isArray(edit.reviewedAgainst)) {
        const cleaned = edit.reviewedAgainst.map((r) => r.trim()).filter(Boolean);
        if (cleaned.length > 0) entry.reviewedAgainst = cleaned;
        else delete entry.reviewedAgainst;
      }
    }
    entry.status = 'signed';
    entry.signedBy = signerCheck.normalized.map((s) => ({ ...s }));
    updatedIds.push(entry.id);
  }

  const missing = targetIds.filter((id) => !updatedIds.includes(id));
  if (missing.length > 0) {
    throw new Error(`Unknown glossary entry ID(s): ${missing.join(', ')}`);
  }

  const errors = validateGlossaryData(data);
  if (errors.length > 0) {
    throw new Error(errors.join(' '));
  }

  if (!dryRun) writeJson(filePath, data);
  return { relPath: DEFAULT_PATHS.glossary, updatedIds, dryRun };
}

export function unsignGlossaryEntries(repoRoot, { ids, dryRun = false }) {
  const filePath = join(repoRoot, DEFAULT_PATHS.glossary);
  const data = readJson(filePath);
  const targetIds = ids === 'all' ? data.entries.map((e) => e.id) : ids;
  const idSet = new Set(targetIds);
  const updatedIds = [];

  for (const entry of data.entries) {
    if (!idSet.has(entry.id)) continue;
    entry.status = 'draft';
    entry.signedBy = [];
    updatedIds.push(entry.id);
  }

  const missing = targetIds.filter((id) => !updatedIds.includes(id));
  if (missing.length > 0) {
    throw new Error(`Unknown glossary entry ID(s): ${missing.join(', ')}`);
  }

  const errors = validateGlossaryData(data);
  if (errors.length > 0) throw new Error(errors.join(' '));
  if (!dryRun) writeJson(filePath, data);
  return { relPath: DEFAULT_PATHS.glossary, updatedIds, dryRun };
}

export function loadHelp(repoRoot) {
  const filePath = join(repoRoot, DEFAULT_PATHS.help);
  const data = readJson(filePath);
  const refusal = data.refusal
    ? {
        id: '__refusal__',
        ...data.refusal,
        safetyIssues: checkSafetyText(data.refusal.body, 'help'),
      }
    : null;
  const articles = data.articles.map((article) => {
    const texts = [article.title, ...article.body, ...(article.links ?? []).map((l) => l.label)];
    const safetyIssues = texts.flatMap((t) => checkSafetyText(t, 'help'));
    return { ...article, safetyIssues };
  });
  return { filePath, relPath: DEFAULT_PATHS.help, language: data.language, refusal, articles };
}

export function validateHelpData(data) {
  const errors = [];
  if (data?.language !== 'en' || !Array.isArray(data?.articles)) {
    return ['Invalid help.en.json structure.'];
  }
  if (data.refusal) {
    for (const issue of checkSafetyText(data.refusal.body, 'help')) errors.push(`Help refusal: ${issue}`);
    if (data.refusal.status === 'signed') {
      const check = validateSigners(data.refusal.signedBy);
      for (const err of check.errors) errors.push(`Help refusal: ${err}`);
    } else if (data.refusal.status === 'draft') {
      if (Array.isArray(data.refusal.signedBy) && data.refusal.signedBy.length > 0) {
        errors.push('Help refusal: draft refusal must not list signers.');
      }
    } else {
      errors.push(`Help refusal: invalid status "${data.refusal.status}".`);
    }
  }
  const ids = new Set();
  for (const article of data.articles) {
    if (!article.id || ids.has(article.id)) errors.push(`Duplicate or missing help article id: ${article.id}`);
    ids.add(article.id);
    const texts = [article.title, ...(article.body ?? []), ...(article.links ?? []).map((l) => l.label)];
    for (const text of texts) {
      for (const issue of checkSafetyText(text, 'help')) errors.push(`Help "${article.id}": ${issue}`);
    }
    if (article.status === 'signed') {
      const check = validateSigners(article.signedBy);
      for (const err of check.errors) errors.push(`Help "${article.id}": ${err}`);
    } else if (article.status === 'draft') {
      if (Array.isArray(article.signedBy) && article.signedBy.length > 0) {
        errors.push(`Help "${article.id}": draft article must not list signers.`);
      }
    } else {
      errors.push(`Help "${article.id}": invalid status "${article.status}".`);
    }
  }
  return errors;
}

export function signHelpItems(repoRoot, { ids, signers, edits = {}, dryRun = false }) {
  const signerCheck = validateSigners(signers);
  if (!signerCheck.valid) {
    throw new Error(signerCheck.errors.join(' '));
  }
  const filePath = join(repoRoot, DEFAULT_PATHS.help);
  const data = readJson(filePath);
  const allIds = [...(data.refusal ? ['__refusal__'] : []), ...data.articles.map((a) => a.id)];
  const targetIds = ids === 'all' ? allIds : ids;
  if (!Array.isArray(targetIds) || targetIds.length === 0) {
    throw new Error('No help item IDs selected.');
  }
  const idSet = new Set(targetIds);
  const updatedIds = [];

  if (idSet.has('__refusal__') && data.refusal) {
    const edit = edits.__refusal__;
    if (edit && typeof edit.body === 'string') data.refusal.body = edit.body.trim();
    data.refusal.status = 'signed';
    data.refusal.signedBy = signerCheck.normalized.map((s) => ({ ...s }));
    updatedIds.push('__refusal__');
  }

  for (const article of data.articles) {
    if (!idSet.has(article.id)) continue;
    const edit = edits[article.id];
    if (edit) {
      if (typeof edit.title === 'string') article.title = edit.title.trim();
      if (Array.isArray(edit.body)) article.body = edit.body.map((p) => p.trim()).filter(Boolean);
    }
    article.status = 'signed';
    article.signedBy = signerCheck.normalized.map((s) => ({ ...s }));
    updatedIds.push(article.id);
  }

  const missing = targetIds.filter((id) => !updatedIds.includes(id));
  if (missing.length > 0) {
    throw new Error(`Unknown help item ID(s): ${missing.join(', ')}`);
  }

  const errors = validateHelpData(data);
  if (errors.length > 0) throw new Error(errors.join(' '));
  if (!dryRun) writeJson(filePath, data);
  return { relPath: DEFAULT_PATHS.help, updatedIds, dryRun };
}

export function unsignHelpItems(repoRoot, { ids, dryRun = false }) {
  const filePath = join(repoRoot, DEFAULT_PATHS.help);
  const data = readJson(filePath);
  const allIds = [...(data.refusal ? ['__refusal__'] : []), ...data.articles.map((a) => a.id)];
  const targetIds = ids === 'all' ? allIds : ids;
  const idSet = new Set(targetIds);
  const updatedIds = [];

  if (idSet.has('__refusal__') && data.refusal) {
    data.refusal.status = 'draft';
    data.refusal.signedBy = [];
    updatedIds.push('__refusal__');
  }

  for (const article of data.articles) {
    if (!idSet.has(article.id)) continue;
    article.status = 'draft';
    article.signedBy = [];
    updatedIds.push(article.id);
  }

  const missing = targetIds.filter((id) => !updatedIds.includes(id));
  if (missing.length > 0) {
    throw new Error(`Unknown help item ID(s): ${missing.join(', ')}`);
  }

  const errors = validateHelpData(data);
  if (errors.length > 0) throw new Error(errors.join(' '));
  if (!dryRun) writeJson(filePath, data);
  return { relPath: DEFAULT_PATHS.help, updatedIds, dryRun };
}

/**
 * Strips the sign-off audit block and normalizes the Founder/Co-founder checklist lines
 * so the SHA-256 digest covers the clinical claims and proposed wording — never the signature lines themselves.
 */
export function extractCanonicalDocumentBody(markdown) {
  const startIdx = markdown.indexOf(SIGNOFF_START);
  const withoutBlock = startIdx >= 0 ? markdown.slice(0, startIdx) : markdown;
  const lines = withoutBlock.split('\n').filter((line) => {
    const trimmed = line.trim();
    if (/^- \[[ xX]\]\s+(\*\*)?(Founder|Co-founder)\s+\(PharmD\)/i.test(trimmed)) return false;
    return true;
  });
  return `${lines.join('\n').trimEnd()}\n`;
}

export function computeDocumentBodyDigest(markdown) {
  const canonical = extractCanonicalDocumentBody(markdown);
  return `sha256:${createHash('sha256').update(canonical, 'utf8').digest('hex')}`;
}

export function parseSignoffBlock(markdown) {
  const startIdx = markdown.indexOf(SIGNOFF_START);
  const endIdx = markdown.indexOf(SIGNOFF_END);
  if (startIdx < 0 || endIdx < 0 || endIdx < startIdx) return null;
  const section = markdown.slice(startIdx + SIGNOFF_START.length, endIdx);
  const jsonMatch = section.match(/```json\s*([\s\S]*?)\s*```/);
  if (!jsonMatch) return null;
  try {
    return JSON.parse(jsonMatch[1]);
  } catch {
    return null;
  }
}

export function parseProposedReasonCodes(markdown) {
  const rows = [];
  const lines = markdown.split('\n');
  for (const line of lines) {
    const match = line.match(/^\|\s*`([a-z0-9-]+)`\s*\|\s*`([a-z0-9-]+)`\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|$/);
    if (!match) continue;
    const [, code, outcome, message, reviewerAction, precedenceSlot] = match;
    const safetyIssues = [
      ...checkSafetyText(message, 'amendment').map((i) => `Message: ${i}`),
      ...checkSafetyText(reviewerAction, 'amendment').map((i) => `Reviewer action: ${i}`),
    ];
    rows.push({ code, outcome, message, reviewerAction, precedenceSlot, safetyIssues });
  }
  return rows;
}

function findMarkdownMeta(docId) {
  const all = [...DEFAULT_PATHS.amendments, ...DEFAULT_PATHS.validations];
  const meta = all.find((d) => d.id === docId);
  if (!meta) throw new Error(`Unknown document ID: "${docId}".`);
  return meta;
}

export function loadMarkdownDoc(repoRoot, docId) {
  const meta = findMarkdownMeta(docId);
  const filePath = join(repoRoot, meta.relPath);
  if (!existsSync(filePath)) {
    throw new Error(`Document not found: ${meta.relPath}`);
  }
  const markdown = readFileSync(filePath, 'utf8');
  const currentDigest = computeDocumentBodyDigest(markdown);
  const signoff = parseSignoffBlock(markdown);
  const proposedCodes = meta.kind === 'amendment' ? parseProposedReasonCodes(markdown) : [];
  const safetyIssues = proposedCodes.flatMap((row) => row.safetyIssues.map((i) => `${row.code}: ${i}`));

  let status = 'draft';
  const verificationErrors = [];
  if (signoff) {
    status = 'signed';
    const signerCheck = validateSigners(signoff.signers);
    if (!signerCheck.valid) verificationErrors.push(...signerCheck.errors);
    if (signoff.contentSha256 !== currentDigest) {
      verificationErrors.push(`Content changed after sign-off (recorded ${signoff.contentSha256}, current ${currentDigest}). Re-review and re-sign required.`);
    }
  }
  return {
    ...meta,
    filePath,
    status,
    currentDigest,
    signoff,
    proposedCodes,
    safetyIssues,
    verificationErrors,
    markdown,
  };
}

function updateChecklistLines(markdown, signers) {
  const [s1, s2] = signers;
  return markdown
    .split('\n')
    .map((line) => {
      if (/^- \[[ xX]\] Founder \(PharmD\) wording review & approval/.test(line)) {
        return `- [x] Founder (PharmD) wording review & approval — ${s1.name} (${s1.role}), ${s1.date}`;
      }
      if (s2 && /^- \[[ xX]\] Co-founder \(PharmD\) wording review & approval/.test(line)) {
        return `- [x] Co-founder (PharmD) wording review & approval — ${s2.name} (${s2.role}), ${s2.date}`;
      }
      if (/^- \[[ xX]\] \*\*Founder \(PharmD\):\*\*/.test(line)) {
        return `- [x] **Founder (PharmD):** ${s1.name} (${s1.role})  Date: ${s1.date}`;
      }
      if (s2 && /^- \[[ xX]\] \*\*Co-founder \(PharmD\):\*\*/.test(line)) {
        return `- [x] **Co-founder (PharmD):** ${s2.name} (${s2.role})  Date: ${s2.date}`;
      }
      return line;
    })
    .join('\n');
}

function resetChecklistLines(markdown) {
  return markdown
    .split('\n')
    .map((line) => {
      if (/^- \[[ xX]\] Founder \(PharmD\) wording review & approval/.test(line)) {
        return '- [ ] Founder (PharmD) wording review & approval';
      }
      if (/^- \[[ xX]\] Co-founder \(PharmD\) wording review & approval/.test(line)) {
        return '- [ ] Co-founder (PharmD) wording review & approval';
      }
      if (/^- \[[ xX]\] \*\*Founder \(PharmD\):\*\*/.test(line)) {
        return '- [ ] **Founder (PharmD):** ________________________  Date: ____________';
      }
      if (/^- \[[ xX]\] \*\*Co-founder \(PharmD\):\*\*/.test(line)) {
        return '- [ ] **Co-founder (PharmD):** _____________________  Date: ____________';
      }
      return line;
    })
    .join('\n');
}

function stripSignoffBlock(markdown) {
  const startIdx = markdown.indexOf(SIGNOFF_START);
  if (startIdx < 0) return `${markdown.trimEnd()}\n`;
  return `${markdown.slice(0, startIdx).trimEnd()}\n`;
}

export function signMarkdownDoc(repoRoot, { docId, signers, notes = '', dryRun = false }) {
  const signerCheck = validateSigners(signers);
  if (!signerCheck.valid) {
    throw new Error(signerCheck.errors.join(' '));
  }
  const doc = loadMarkdownDoc(repoRoot, docId);
  if (doc.safetyIssues.length > 0) {
    throw new Error(`Safety check failed for ${doc.relPath}: ${doc.safetyIssues.join(' ')}`);
  }

  const base = updateChecklistLines(stripSignoffBlock(doc.markdown), signerCheck.normalized);
  const contentSha256 = computeDocumentBodyDigest(base);
  const record = {
    schema: 'telesphoros-pharmacist-signoff/1',
    docId: doc.id,
    contentSha256,
    signers: signerCheck.normalized,
    ...(notes.trim() ? { notes: notes.trim() } : {}),
  };

  const block = [
    '',
    SIGNOFF_START,
    '### Recorded Pharmacist Sign-Off',
    '',
    '```json',
    JSON.stringify(record, null, 2),
    '```',
    SIGNOFF_END,
    '',
  ].join('\n');

  const updated = `${base.trimEnd()}\n${block}`;
  if (!dryRun) writeFileSync(doc.filePath, updated, 'utf8');
  return { relPath: doc.relPath, docId: doc.id, contentSha256, dryRun };
}

export function unsignMarkdownDoc(repoRoot, { docId, dryRun = false }) {
  const doc = loadMarkdownDoc(repoRoot, docId);
  const updated = resetChecklistLines(stripSignoffBlock(doc.markdown));
  if (!dryRun) writeFileSync(doc.filePath, updated, 'utf8');
  return { relPath: doc.relPath, docId: doc.id, dryRun };
}

export function loadWorkspaceState(repoRoot) {
  const amendments = DEFAULT_PATHS.amendments.map((m) => loadMarkdownDoc(repoRoot, m.id));
  const validations = DEFAULT_PATHS.validations.map((m) => loadMarkdownDoc(repoRoot, m.id));
  const glossary = loadGlossary(repoRoot);
  const help = loadHelp(repoRoot);

  const summary = {
    amendments: { total: amendments.length, signed: amendments.filter((d) => d.status === 'signed').length },
    validations: { total: validations.length, signed: validations.filter((d) => d.status === 'signed').length },
    glossary: { total: glossary.entries.length, signed: glossary.entries.filter((e) => e.status === 'signed').length },
    help: {
      total: help.articles.length + (help.refusal ? 1 : 0),
      signed: help.articles.filter((a) => a.status === 'signed').length + (help.refusal?.status === 'signed' ? 1 : 0),
    },
  };

  return { amendments, validations, glossary, help, summary };
}

export function verifyWorkspace(repoRoot) {
  const errors = [];
  const state = loadWorkspaceState(repoRoot);

  for (const doc of [...state.amendments, ...state.validations]) {
    for (const issue of doc.safetyIssues) errors.push(`${doc.relPath}: ${issue}`);
    for (const err of doc.verificationErrors) errors.push(`${doc.relPath}: ${err}`);
  }

  const glossaryRaw = readJson(join(repoRoot, DEFAULT_PATHS.glossary));
  for (const err of validateGlossaryData(glossaryRaw)) errors.push(`${DEFAULT_PATHS.glossary}: ${err}`);

  const helpRaw = readJson(join(repoRoot, DEFAULT_PATHS.help));
  for (const err of validateHelpData(helpRaw)) errors.push(`${DEFAULT_PATHS.help}: ${err}`);

  return { valid: errors.length === 0, errors, summary: state.summary };
}
