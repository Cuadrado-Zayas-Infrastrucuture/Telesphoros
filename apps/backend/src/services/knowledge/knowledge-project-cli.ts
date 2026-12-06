import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { geneModifierListFileSchema, type GeneModifierListFile } from '@telesphoros/cpic-schema';
import { loadGeneModifiers } from './gene-modifier-loader';
import { loadKnowledge, type KnowledgeMode } from './knowledge-loader';
import { parseSignerKeys } from './signatures';
import { projectGeneModifiersWithClient, projectKnowledgeSetWithClient, type ZoneKSqlClient } from './zone-k-projector';

export const KNOWLEDGE_PROJECT_USAGE = `  knowledge-project --dir DIR [--modifiers-dir DIR] [--production]
                                project validated PGx knowledge files (and optional gene modifiers) into Zone K tables
                                (write access; DATABASE_MIGRATOR_URL).
`;

interface ParsedArgs {
  dir?: string;
  modifiersDir?: string;
  production: boolean;
}

function parseArgs(args: readonly string[]): ParsedArgs | null {
  const parsed: ParsedArgs = { production: false };
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    if (arg === '--production') {
      parsed.production = true;
    } else if (arg === '--dir') {
      const value = args[i + 1];
      if (!value || value.startsWith('--')) return null;
      parsed.dir = value;
      i += 1;
    } else if (arg.startsWith('--dir=')) {
      parsed.dir = arg.slice('--dir='.length);
    } else if (arg === '--modifiers-dir') {
      const value = args[i + 1];
      if (!value || value.startsWith('--')) return null;
      parsed.modifiersDir = value;
      i += 1;
    } else if (arg.startsWith('--modifiers-dir=')) {
      parsed.modifiersDir = arg.slice('--modifiers-dir='.length);
    } else {
      return null;
    }
  }
  if (!parsed.dir) return null;
  return parsed;
}

async function readModifierListFiles(directory: string): Promise<GeneModifierListFile[]> {
  const entries = (await readdir(directory, { withFileTypes: true })).filter((entry) => entry.isFile() && entry.name.endsWith('.json')).sort((a, b) => (a.name < b.name ? -1 : 1));
  const files: GeneModifierListFile[] = [];
  for (const entry of entries) {
    const raw = JSON.parse(await readFile(join(directory, entry.name), 'utf8')) as unknown;
    files.push(geneModifierListFileSchema.parse(raw));
  }
  return files;
}

export async function runKnowledgeProject(client: ZoneKSqlClient, args: readonly string[], env: NodeJS.ProcessEnv, out: (line: string) => void): Promise<number> {
  const parsed = parseArgs(args);
  if (!parsed) {
    out(KNOWLEDGE_PROJECT_USAGE);
    return 2;
  }

  const mode: KnowledgeMode = parsed.production ? 'production' : 'non-production';
  const signerKeys = env.KNOWLEDGE_SIGNER_KEYS ? parseSignerKeys(env.KNOWLEDGE_SIGNER_KEYS) : undefined;
  const knowledge = await loadKnowledge({ directory: parsed.dir!, mode, ...(signerKeys ? { signerKeys } : {}) });
  await projectKnowledgeSetWithClient(client, knowledge);
  out(`knowledge_set: ${knowledge.id} (mode=${knowledge.mode}, genes=${knowledge.allGeneMaps().length}, guidelines=${knowledge.allGuidelines().length})`);

  if (parsed.modifiersDir) {
    const modifierSet = await loadGeneModifiers({
      directory: parsed.modifiersDir,
      mode,
      ...(signerKeys ? { signerKeys } : {}),
    });
    const listFiles = await readModifierListFiles(parsed.modifiersDir);
    await projectGeneModifiersWithClient(client, modifierSet, listFiles);
    out(`gene_modifier_set: ${modifierSet.id} (entries=${modifierSet.allModifiers().length})`);
  }

  return 0;
}
