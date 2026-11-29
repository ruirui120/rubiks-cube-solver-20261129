# Rubik's Cube solver

This entry solves a set of ten 3×3×3 cubes for the 29 November 2026 make.fun bounty. Its driver uses the kit's Kociemba two-phase engine and spends a shared search budget on shorter solutions. A quarter turn, inverse quarter turn, or half turn each counts as one move.

## Run

Use Node.js 22.18 or later. The entry has no dependencies to install. With the competition mounts in place, run `node main.ts`. For local directories, use

```sh
MAKEFUN_INPUT_DIR=/path/to/input MAKEFUN_OUTPUT_DIR=/tmp/answers node main.ts
```

The default input is `/input/i001/cube.txt` through `/input/i010/cube.txt`. Each file holds 54 facelets in U, R, F, D, L, B order. The driver creates the corresponding directories under `/output` and writes one space-separated move sequence to each `solution.txt`. The two environment variables select the mounts only.

## Search

The driver builds the move and pruning tables once. It visits the cubes in ID order, taking the first solution within 22 moves and retrying at 25 and 30 if necessary. It checks each candidate's move codes and replays the sequence on a clone of the input cube before saving it.

Once the initial pass finishes, each cube with a solution gets one shortening attempt per round. Its new length limit is one less than its current best. A successful search earns another turn in the next round. A failed search retires the cube with its best verified answer. Each shortening attempt can use up to 15,000,000 nodes. The entire set can use up to 300,000,000 reported nodes, including initial searches. The order and node counts determine all search work.

A solved cube receives an empty move sequence, written as one newline. A missing or malformed input also receives a newline. The driver writes all ten files in a `finally` block so an exception during search preserves the answers already found.

## Verify

```sh
node test/run-edge-cases.mjs
node test/run-battery.mjs /path/to/unpacked-kit
```

The edge tests cover a solved cube, single turns, a three-face scramble, missing and malformed inputs, and search failures. A scripted engine also checks fallback lengths, round-robin order, node accounting, and retention of a verified answer when shortening throws or returns an invalid sequence.

With the kit path, the battery runs the official practice scorer and repeats the solve from a fresh directory containing only `main.ts`, `cube.mjs`, and `twophase.mjs`. It then generates 120 seeded scrambles in twelve sets of ten. Each set runs twice in fresh processes. The test compares raw output bytes, checks UTF-8, tokens, and the 1,024-byte limit, replays every answer, and checks its points against the kit checker. Without the kit argument, it runs the random battery with the vendored cube model and the same scoring formula. Each invocation prints the path to its JSON report under `/tmp`.

## Practice results

The official scorer awarded **653,831 / 1,000,000**. All ten answers solved their cubes, and the standalone run reproduced every output byte. Points below are out of 1,000 per cube.

| Instance | Par | Moves | Points |
| --- | ---: | ---: | ---: |
| i001 | 14 | 16 | 812.500 |
| i002 | 15 | 21 | 608.163 |
| i003 | 14 | 20 | 592.000 |
| i004 | 14 | 21 | 555.556 |
| i005 | 16 | 19 | 767.313 |
| i006 | 14 | 20 | 592.000 |
| i007 | 14 | 20 | 592.000 |
| i008 | 15 | 19 | 698.615 |
| i009 | 16 | 20 | 712.000 |
| i010 | 15 | 21 | 608.163 |
