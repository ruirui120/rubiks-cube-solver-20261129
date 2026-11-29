import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as localModel from '../cube.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const kit = process.argv[2] ? resolve(process.argv[2]) : null;
const work = mkdtempSync('/tmp/rubiks-verification-');
const reportPath = join(work, 'report.json');
const report = { node: process.version, work };
const ids = Array.from({ length: 10 }, (_, i) => 'i' + String(i + 1).padStart(3, '0'));
const utf8 = new TextDecoder('utf-8', { fatal: true });
const checkerDir = kit && join(kit, 'program', 'scorer', 'checker');
const replay = kit ? await import(pathToFileURL(join(checkerDir, 'cube.mjs'))) : localModel;
const checker = kit ? await import(pathToFileURL(join(checkerDir, 'check.mjs'))) : null;

function runSolver(dir, input, output) {
  const start = performance.now();
  execFileSync(process.execPath, ['main.ts'], {
    cwd: dir, stdio: 'inherit', timeout: 60_000, killSignal: 'SIGKILL',
    env: { ...process.env, MAKEFUN_INPUT_DIR: input, MAKEFUN_OUTPUT_DIR: output },
  });
  return (performance.now() - start) / 1000;
}

function checkSet(input, output, keys) {
  assert.deepEqual(readdirSync(output).sort(), ids);
  return ids.map((id, i) => {
    const directory = join(output, id);
    assert.ok(lstatSync(directory).isDirectory(), directory);
    assert.deepEqual(readdirSync(directory), ['solution.txt']);
    const file = join(directory, 'solution.txt');
    const stat = lstatSync(file);
    assert.ok(stat.isFile() && stat.size <= 1024, file);
    const text = utf8.decode(readFileSync(file));
    const moves = replay.parseMoves(text);
    assert.ok(moves !== null, id + ' has an invalid move token');
    const facelets = readFileSync(join(input, id, 'cube.txt'), 'utf8');
    const cube = replay.Cube.fromFacelets(facelets.trim());
    assert.ok(cube && cube.apply(moves).isSolved(), id + ' failed replay');

    const key = keys[i];
    const share = moves.length ? Math.min(1, key.par / moves.length) : 1;
    let points = 200 + 800 * share ** 2;
    if (checker) {
      const verdict = checker.points({ 'cube.txt': facelets }, key, { 'solution.txt': text });
      assert.ok(verdict.valid && Math.abs(verdict.points - points) < 1e-9, id + ' ' + verdict.detail);
      points = verdict.points;
    }
    return { id, ...key, moves: moves.length, points, text };
  });
}

function compareOutputs(first, second) {
  for (const id of ids) {
    const file = join(id, 'solution.txt');
    const a = readFileSync(join(first, file));
    const b = readFileSync(join(second, file));
    assert.ok(a.equals(b), 'Output bytes differ for ' + file);
  }
}

function runScorer(output) {
  const scores = join(work, 'official-scores');
  execFileSync(process.execPath, [join(kit, 'program/scorer/score.ts')], {
    stdio: 'inherit',
    env: {
      ...process.env,
      MAKEFUN_OUTPUT_DIR: output,
      MAKEFUN_REFERENCE_DIR: join(kit, 'practice/reference'),
      MAKEFUN_SCORES_DIR: scores,
    },
  });
  return JSON.parse(readFileSync(join(scores, 'scores.json'), 'utf8'));
}

function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
}

function summarize(rows) {
  const moves = rows.map(row => row.moves);
  const points = rows.map(row => row.points);
  const times = rows.map(row => row.amortizedSeconds);
  return {
    count: rows.length, solved: rows.length,
    meanMoves: mean(moves), medianMoves: median(moves),
    meanPoints: mean(points), medianPoints: median(points),
    equivalentScore: Math.round(1000 * mean(points)),
    meanSecondsPerCube: mean(times), medianSecondsPerCube: median(times),
  };
}

console.log('Verification on', process.version, 'in', work);
const standalone = join(work, 'standalone');
mkdirSync(standalone);
for (const file of ['main.ts', 'cube.mjs', 'twophase.mjs']) {
  writeFileSync(join(standalone, file), readFileSync(join(root, file)));
}

if (kit) {
  const input = join(kit, 'practice/input');
  const output = join(work, 'practice');
  const seconds = runSolver(root, input, output);
  const manifest = JSON.parse(readFileSync(join(kit, 'practice/reference/manifest.json'), 'utf8'));
  assert.deepEqual(manifest.instances.map(instance => instance.id), ids);
  const keys = manifest.instances.map(instance => instance.key);
  const rows = checkSet(input, output, keys);
  const official = runScorer(output);
  assert.equal(official.instances, ids.length);
  assert.equal(official.answered, ids.length);
  assert.equal(official.passed, 1);
  assert.equal(official.score, Math.round(1000 * mean(rows.map(row => row.points))));
  for (const row of rows) assert.equal(official[row.id], Math.round(row.points * 1000));
  report.official = official;
  report.practice = { score: official.score, solved: rows.length, rows, seconds };
  console.log('Official practice score', official.score, 'with', rows.length, 'solved');
  const freshOutput = join(work, 'standalone-practice');
  const repeatSeconds = runSolver(standalone, input, freshOutput);
  checkSet(input, freshOutput, keys);
  compareOutputs(output, freshOutput);
  report.freshDirectory = { byteIdentical: true, seconds: repeatSeconds };
  console.log('Standalone practice run matched all ten files byte for byte');
}

function scramble(index, length) {
  // Each case has its own xorshift32 stream. Opposite faces commute, so keep one order.
  let state = (0x9e3779b9 ^ Math.imul(index + 1, 0x85ebca6b)) >>> 0;
  const moves = [];
  let previousFace = -1;
  while (moves.length < length) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    const move = (state >>> 0) % 18;
    const face = Math.floor(move / 3);
    if (face === previousFace || face === previousFace - 3) continue;
    moves.push(move);
    previousFace = face;
  }
  return new localModel.Cube().apply(moves).toFacelets();
}

const otherLengths = [12, 13, 14, 15, 19, 20, 21, 22, 24, 25];
const rows = [];
report.runs = [];
for (let batch = 0; batch < 12; batch++) {
  const directory = join(work, 'set-' + String(batch + 1).padStart(2, '0'));
  const input = join(directory, 'input');
  const keys = ids.map((id, i) => {
    const index = batch * ids.length + i;
    const L = index < 100 ? 16 + index % 3 : otherLengths[(index - 100) % otherLengths.length];
    const dir = join(input, id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'cube.txt'), scramble(index, L) + '\n');
    return { L, par: L - 2 };
  });

  const first = join(directory, 'out-a');
  const second = join(directory, 'out-b');
  const seconds = runSolver(root, input, first);
  const checked = checkSet(input, first, keys);
  const repeatSeconds = runSolver(standalone, input, second);
  checkSet(input, second, keys);
  compareOutputs(first, second);
  report.runs.push({ set: batch + 1, seconds, repeatSeconds, identicalFiles: ids.length });
  for (const row of checked) rows.push({ ...row, set: batch + 1, amortizedSeconds: seconds / ids.length });
  console.log('Set', batch + 1, '/ 12 solved 10/10 and matched byte for byte in',
    seconds.toFixed(3), 's and', repeatSeconds.toFixed(3), 's');
}

report.battery = summarize(rows);
report.gradedDistribution = summarize(rows.slice(0, 100));
report.otherLengths = summarize(rows.slice(100));
report.determinism = { sets: report.runs.length, byteIdenticalFiles: rows.length };
report.timingMethod = 'Each first-run set time includes process startup and table construction and is divided equally over its ten cubes.';
report.rows = rows;
writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
console.log('Battery', JSON.stringify(report.battery));
console.log('Report', reportPath);
