import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { commentBoardId } from '../src/comment-board-id.js';

const publicFiles = ['_headers', 'comments-snapshot.json', 'roster-status.json', 'site-thumbnail.png'];
const read = (root, path) => readFileSync(join(root, path));
const json = (root, path) => JSON.parse(read(root, path));
const digest = (root, path) => createHash('sha256').update(read(root, path)).digest('hex');

function inventory(root, subdir) {
  const files = new Map();
  function visit(path) {
    const stat = lstatSync(join(root, path));
    if (stat.isDirectory()) {
      for (const name of readdirSync(join(root, path))) visit(join(path, name));
    } else if (stat.isFile()) {
      files.set(path, digest(root, path));
    } else throw Error('Unexpected link or special file in ' + subdir);
  }
  visit(subdir);
  return files;
}

function sameFiles(expected, actual, label) {
  if (expected.size !== actual.size || [...expected].some(([path, hash]) => actual.get(path) !== hash)) {
    throw Error(label + ' inventory or content changed');
  }
}

function staticFiles(root) {
  const files = inventory(root, 'dist');
  if (!files.delete('dist/index.html')) throw Error('Missing index');
  const html = read(root, 'dist/index.html').toString();
  const bundles = [...html.matchAll(/(?:src|href)="\/(assets\/[^"]+\.(?:js|css))"/g)].map((match) => match[1]);
  if (!bundles.some((path) => path.endsWith('.js')) || !bundles.some((path) => path.endsWith('.css')) ||
      bundles.some((path) => !files.has('dist/' + path))) throw Error('Missing entry bundle');
  // The clustering plugin is loaded with import() and has no script tag.
  for (const path of files.keys()) {
    if (!path.endsWith('.js')) continue;
    const code = read(root, path).toString();
    for (const match of code.matchAll(/import\(["'\x60]\.\/([^/"'\x60]+-[\w-]{8}\.js)["'\x60]\)/g)) {
      if (!files.has('dist/assets/' + match[1])) throw Error('Missing dynamic bundle');
    }
  }
  for (const path of files.keys()) {
    if (/^dist\/assets\/[^/]+-[\w-]{8}\.(js|css)$/.test(path)) files.delete(path);
  }
  return files;
}

// Compare with an independently retained, approved release. Do not log names,
// board IDs, messages or paths from the private input.
export async function verifyRelease(previous, candidate) {
  if (realpathSync(previous) === realpathSync(candidate)) throw Error('Use a separate staging directory');
  let sources = 0;
  for (const dir of ['assets', 'data']) {
    const original = inventory(previous, dir);
    const next = inventory(candidate, dir);
    sameFiles(original, next, dir);
    sources += original.size;
  }
  const approved = new Map(publicFiles.map((file) => ['public/' + file, digest(previous, 'public/' + file)]));
  sameFiles(approved, inventory(candidate, 'public'), 'public');
  const output = staticFiles(candidate);
  sameFiles(staticFiles(previous), output, 'dist');
  for (const file of publicFiles) {
    if (output.get('dist/' + file) !== approved.get('public/' + file)) throw Error('Published public file differs from source');
  }

  const { comments } = json(candidate, 'dist/comments-snapshot.json');
  const { sections } = json(candidate, 'data/signatories.json');
  const boards = new Set(comments.map((comment) => comment.person));
  if (comments.length !== 16 || boards.size !== 15) throw Error('Unexpected archive counts');
  const people = new Set();
  for (const [section, group] of Object.entries(sections)) {
    for (const { raw } of group.entries) people.add(await commentBoardId({ section, raw }));
  }
  if ([...boards].some((id) => !people.has(id))) throw Error('Unmatched legacy board');
  return { sources, staticFiles: output.size, comments: comments.length, boards: boards.size };
}

if (import.meta.main) {
  try {
    const [previous, candidate] = process.argv.slice(2);
    if (!candidate) throw Error('Usage: node scripts/verify-release.mjs <approved-root> <candidate-root>');
    const summary = await verifyRelease(previous, candidate);
    if (summary.sources !== 1498 || summary.staticFiles !== 1122) throw Error('Unexpected release inventory');
    console.log(summary);
  } catch (error) {
    console.error(error.code || (error instanceof SyntaxError ? 'Invalid JSON' : error.message));
    process.exitCode = 1;
  }
}
