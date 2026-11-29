import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, moveName } from './cube.mjs';
import { initTables, solve } from './twophase.mjs';

const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const shorteningLimit = 15_000_000;
let remainingNodes = 300_000_000;

const entries = Array.from({ length: 10 }, (_, index) => ({
  id: 'i' + String(index + 1).padStart(3, '0'),
  cube: null,
  best: [],
}));

function permutationParity(pieces) {
  let parity = 0;
  for (let i = 1; i < pieces.length; i++) {
    for (let j = 0; j < i; j++) {
      if (pieces[j] > pieces[i]) parity ^= 1;
    }
  }
  return parity;
}

function readCube(id) {
  let facelets;
  try {
    facelets = readFileSync(join(inputDir, id, 'cube.txt'), 'utf8').trim();
  } catch {
    return null;
  }

  const cube = Cube.fromFacelets(facelets);
  if (!cube) return null;
  // Face turns preserve total twist, total flip, and agreement of the two parities.
  const sum = (a, b) => a + b;
  if (cube.co.reduce(sum, 0) % 3 || cube.eo.reduce(sum, 0) % 2) return null;
  if (permutationParity(cube.cp) !== permutationParity(cube.ep)) return null;
  return cube;
}

function trySolution(entry, maxLength, allowance) {
  try {
    const { moves, nodes } = solve(entry.cube, {
      maxLength,
      nodes: Math.min(allowance, remainingNodes),
      first: true,
    });
    remainingNodes -= nodes;
    if (!Array.isArray(moves) || moves.length > maxLength) return false;
    if (!moves.every(move => Number.isInteger(move) && move >= 0 && move < 18)) return false;
    if (!entry.cube.clone().apply(moves).isSolved()) return false;
    entry.best = moves;
    return true;
  } catch (error) {
    console.error(entry.id, 'search failed at length', maxLength, error.message);
    return false;
  }
}

try {
  initTables();

  let active = [];
  for (const entry of entries) {
    entry.cube = readCube(entry.id);
    if (!entry.cube || entry.cube.clone().apply([]).isSolved()) continue;
    for (const maxLength of [22, 25, 30]) {
      if (remainingNodes === 0) break;
      if (trySolution(entry, maxLength, remainingNodes)) {
        active.push(entry);
        break;
      }
    }
  }

  // A cube earns another turn in the next round by improving its verified answer.
  while (active.length && remainingNodes > 0) {
    const nextRound = [];
    for (const entry of active) {
      if (remainingNodes === 0) break;
      if (trySolution(entry, entry.best.length - 1, shorteningLimit)) nextRound.push(entry);
    }
    active = nextRound;
  }
} finally {
  for (const { id, best } of entries) {
    const dir = join(outputDir, id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'solution.txt'), best.map(moveName).join(' ') + '\n');
  }
}
