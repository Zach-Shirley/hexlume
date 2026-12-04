// Prints each map as ASCII so shapes can be eyeballed: node <bundled> [map]
import { makeGrid, MAPS, MapId, index } from '../src/hex';
for (const id of (process.argv[2] ? [process.argv[2]] : Object.keys(MAPS)) as MapId[]) {
  const g = makeGrid(20, id); console.log(id, g.cells.length);
  for (let r = -20; r <= 20; r += (process.argv[3] ? 1 : 2)) {
    let line = ' '.repeat(Math.abs(r) / 2);
    for (let q = -20; q <= 20; q++) { if (Math.abs(q + r) > 20) continue; line += index(g, q, r) >= 0 ? '#' : '.'; }
    console.log(line);
  }
}
