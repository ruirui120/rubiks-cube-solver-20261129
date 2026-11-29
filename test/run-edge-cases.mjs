import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cube, parseMoves } from '../cube.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const work = mkdtempSync('/tmp/rubiks-edges-');
const ids = Array.from({ length: 10 }, (_, i) => 'i' + String(i + 1).padStart(3, '0'));

function putCube(input, id, facelets) {
  const dir = join(input, id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'cube.txt'), facelets + '\n');
}

function run(cwd, input, output) {
  execFileSync(process.execPath, ['main.ts'], {
    cwd, stdio: 'inherit', timeout: 60_000, killSignal: 'SIGKILL',
    env: { ...process.env, MAKEFUN_INPUT_DIR: input, MAKEFUN_OUTPUT_DIR: output },
  });
}

function answer(output, id) {
  const bytes = readFileSync(join(output, id, 'solution.txt'));
  assert.ok(bytes.length <= 1024, id);
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

const input = join(work, 'input');
const output = join(work, 'output');
const scrambles = ['', 'U', 'U2', "U'", 'R', 'R2', "R'", "F D2 L'"];
const cubes = scrambles.map(text => new Cube().apply(parseMoves(text)));
cubes.forEach((cube, i) => putCube(input, ids[i], cube.toFacelets()));
putCube(input, ids[8], 'invalid');
run(root, input, output);
for (const [i, id] of ids.entries()) {
  const text = answer(output, id);
  if (i === 0 || i >= cubes.length) assert.equal(text, '\n', id);
  if (i < cubes.length) {
    const moves = parseMoves(text);
    assert.ok(moves !== null && cubes[i].clone().apply(moves).isSolved(), id);
    if (i > 0 && i < 7) assert.equal(moves.length, 1, id);
  }
}

// Drive the failure paths with a scripted engine in a separate process and directory.
const driver = join(work, 'fault-injection');
mkdirSync(driver);
for (const file of ['main.ts', 'cube.mjs']) {
  writeFileSync(join(driver, file), readFileSync(join(root, file)));
}
writeFileSync(join(driver, 'twophase.mjs'), `
import { appendFileSync } from 'node:fs';
import { Cube } from './cube.mjs';
const u = new Cube().turn(0).toFacelets();
const trace = new URL('./calls.txt', import.meta.url);
const log = (...args) => appendFileSync(trace, args.join(' ') + '\\n');
const replies = [
  { moves: [2, 3, 5, 6, 8], nodes: 10_000_000 },
  { moves: [2], nodes: 1_000_000 },
  { moves: null, nodes: 1_000_000 },
  { moves: [5, 0, 2], nodes: 260_000_000 },
  { moves: [2, 0, 2], nodes: 14_000_000 },
  new Error('injected shortening failure'),
  { moves: [0], nodes: 14_000_000 },
];
export function initTables() { log('tables'); }
export function solve(cube, { maxLength, nodes, first }) {
  log(cube.toFacelets() === u ? 'U' : 'R', maxLength, nodes, first);
  const reply = replies.shift();
  if (reply instanceof Error) throw reply;
  return reply;
}
`);
const faultInput = join(work, 'fault-input');
const faultOutput = join(work, 'fault-output');
putCube(faultInput, ids[0], new Cube().turn(0).toFacelets());
putCube(faultInput, ids[1], new Cube().turn(3).toFacelets());
const flipped = new Cube();
flipped.eo[0] = 1;
putCube(faultInput, ids[2], flipped.toFacelets());

run(driver, faultInput, faultOutput);
const calls = readFileSync(join(driver, 'calls.txt'), 'utf8').trim().split('\n');
assert.deepEqual(calls, [
  'tables', 'U 22 300000000 true', 'R 22 290000000 true', 'R 25 289000000 true',
  'R 30 288000000 true', 'U 4 15000000 true', 'R 2 14000000 true', 'U 2 14000000 true',
]);
assert.equal(answer(faultOutput, ids[0]), "U' U U'\n");
assert.equal(answer(faultOutput, ids[1]), "R' U U'\n");
for (const id of ids.slice(2)) assert.equal(answer(faultOutput, id), '\n');
console.log('Edge cases passed, including all ten files, a solved cube, single turns, malformed and missing input, fallbacks, and verified answers retained on search failure.');
