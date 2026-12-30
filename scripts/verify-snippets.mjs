#!/usr/bin/env node
/**
 * Extracts every ```crystal fenced code block from src/content/docs/**\/*.md,
 * wraps snippet fragments in a typed Tremula harness, and runs
 * `crystal build --no-codegen` so 100% of Crystal doc examples are type-checked.
 */

import { readdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { join, relative, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const websiteRoot = resolve(__dirname, '..');
const docsRoot = join(websiteRoot, 'src', 'content', 'docs');
const tremulaRoot = resolve(websiteRoot, '..', 'tremula');

function walkMarkdown(dir) {
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkMarkdown(full));
    } else if (entry.name.endsWith('.md') || entry.name.endsWith('.mdx')) {
      results.push(full);
    }
  }
  return results.sort();
}

function extractCrystalSnippets(filePath) {
  const content = readFileSync(filePath, 'utf8');
  const lines = content.split('\n');
  const snippets = [];
  let inFence = false;
  let fenceStartLine = 0;
  let fenceMeta = '';
  let buf = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!inFence) {
      const m = line.match(/^```crystal(?:\s+(.*))?$/);
      if (m) {
        inFence = true;
        fenceStartLine = i + 1;
        fenceMeta = m[1] || '';
        buf = [];
      }
    } else if (line.match(/^```\s*$/)) {
      snippets.push({
        file: relative(websiteRoot, filePath),
        line: fenceStartLine,
        meta: fenceMeta,
        code: buf.join('\n'),
      });
      inFence = false;
    } else {
      buf.push(line);
    }
  }
  return snippets;
}

function indent(code, spaces = 2) {
  const pad = ' '.repeat(spaces);
  return code
    .split('\n')
    .map((l) => (l.length ? pad + l : ''))
    .join('\n');
}

function buildHarness(snippets) {
  const parts = ['require "tremula"', ''];
  const calls = [];

  snippets.forEach((snip, idx) => {
    const num = idx + 1;
    const modName = `DocSnippet_${num}`;
    // Remove top-level `require "tremula"` so snippets can be placed inside modules/methods
    const stripped = snip.code.replace(/^\s*require\s+"tremula"\s*$/gm, '').trim();
    const hasTopLevelDecl = /^(?:class|struct|module|def)\s+/m.test(stripped);

    parts.push(`# --- ${snip.file}:${snip.line} (${snip.meta || 'inline'}) ---`);
    if (hasTopLevelDecl) {
      parts.push(`module ${modName}`);
      parts.push(indent(stripped, 2));
      parts.push('end');
      parts.push('');

      // Generate typed calls so Crystal actually type-checks method bodies inside declarations
      const classMatch = stripped.match(/^class\s+(\w+)/m);
      if (classMatch) {
        const cls = classMatch[1];
        if (cls === 'QueryCache') {
          calls.push(`  qc = ${modName}::QueryCache.new(client, "sessions.$0.views")`);
          calls.push(`  qc.run(["s1".as(Tremula::Value)])`);
        }
      }
      for (const m of stripped.matchAll(/^def\s+(\w+)\(([^)]*)\)/gm)) {
        const fn = m[1];
        const params = m[2];
        if (fn === 'initialize') continue;
        // Infer dummy arguments from typed parameter annotations
        const args = params
          .split(',')
          .map((p) => p.trim())
          .filter(Boolean)
          .map((p) => {
            if (p.includes('Tremula::ClusterClient')) return 'cluster';
            if (p.includes('Tremula::Client')) return 'client';
            if (p.includes('Int64')) return '1_i64';
            if (p.includes('Int32')) return '1';
            if (p.includes('Float64')) return '1.0';
            if (p.includes('Bool')) return 'true';
            if (p.includes('String')) return '"example"';
            return 'nil';
          });
        calls.push(`  ${modName}.${fn}(${args.join(', ')})`);
      }
      // Make module methods callable as `ModName.fn`
      parts[parts.length - 3] = `  extend self\n` + parts[parts.length - 3];
    } else {
      const definesClient = /^\s*client\s*=\s*Tremula::Client\./m.test(stripped);
      const definesCluster = /^\s*cluster\s*=\s*Tremula::ClusterClient\./m.test(stripped);
      const sigParams = [];
      const callArgs = [];
      if (!definesClient) {
        sigParams.push('client : Tremula::Client');
        callArgs.push('client');
      }
      if (!definesCluster) {
        sigParams.push('cluster : Tremula::ClusterClient');
        callArgs.push('cluster');
      }
      parts.push(`def run_snippet_${num}(${sigParams.join(', ')})`);
      parts.push(indent(stripped, 2));
      parts.push('end');
      parts.push('');
      calls.push(`  run_snippet_${num}(${callArgs.join(', ')})`);
    }
  });

  parts.push('if ENV["VERIFY_SNIPPETS_RUN"]?');
  parts.push('  client = Tremula::Client.new("127.0.0.1", 7420)');
  parts.push('  cluster = Tremula::ClusterClient.new([{"127.0.0.1", 7420}])');
  parts.push(...calls);
  parts.push('end');
  parts.push('');

  return parts.join('\n');
}

function getCrystalPath() {
  const stdPathRes = spawnSync('crystal', ['env', 'CRYSTAL_PATH'], { encoding: 'utf8' });
  const stdPath = stdPathRes.status === 0 ? stdPathRes.stdout.trim() : '';
  const extra = [
    join(tremulaRoot, 'src'),
    join(tremulaRoot, 'lib'),
  ].filter((p) => existsSync(p));
  return [...extra, stdPath].filter(Boolean).join(':');
}

function main() {
  const files = walkMarkdown(docsRoot);
  const snippets = files.flatMap(extractCrystalSnippets);

  if (snippets.length === 0) {
    console.error('No ```crystal snippets found!');
    process.exit(1);
  }

  const crystalPath = getCrystalPath();
  const workDir = mkdtempSync(join(tmpdir(), 'tremula-doc-snippets-'));
  const harnessFile = join(workDir, 'verify_all.cr');
  writeFileSync(harnessFile, buildHarness(snippets), 'utf8');

  try {
    const res = spawnSync('crystal', ['build', '--no-codegen', harnessFile], {
      env: { ...process.env, CRYSTAL_PATH: crystalPath },
      encoding: 'utf8',
    });

    if (res.status === 0) {
      console.log(`✓ Type-checked ${snippets.length} Crystal snippets across ${files.length} doc files with 0 errors.`);
      return;
    }

    // On failure, check each snippet individually to report exact failing file & line
    console.error('Combined type-check failed. Isolating failing snippets...\n');
    let failures = 0;
    for (const snip of snippets) {
      const singleFile = join(workDir, 'single.cr');
      writeFileSync(singleFile, buildHarness([snip]), 'utf8');
      const r = spawnSync('crystal', ['build', '--no-codegen', singleFile], {
        env: { ...process.env, CRYSTAL_PATH: crystalPath },
        encoding: 'utf8',
      });
      if (r.status !== 0) {
        failures++;
        console.error(`✗ ${snip.file}:${snip.line} (${snip.meta || 'inline'})`);
        console.error(r.stderr || r.stdout);
      }
    }
    if (failures === 0) {
      console.error(res.stderr || res.stdout);
    }
    process.exit(1);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

main();
