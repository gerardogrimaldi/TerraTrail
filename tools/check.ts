// Headless balance check: the bot brain plays every country a few times.
// Run: npm run sim
import { Game } from '../src/core/game.ts';
import { LEVELS } from '../src/core/levels.ts';

const DT = 1 / 60;
const SEEDS = 6;
const LIMIT = 300;

for (const [i, lv] of LEVELS.entries()) {
  let wins = 0;
  const times: string[] = [];
  let botDeaths = 0;
  let cells = 0;
  for (let s = 0; s < SEEDS; s++) {
    const g = new Game(lv, 1000 + s * 7 + i, true);
    cells = g.insideCount;
    while (g.status === 'playing' && g.time < LIMIT) {
      g.step(DT);
      for (const e of g.drainEvents()) if (e.type === 'die' && e.id !== 1) botDeaths++;
    }
    if (g.status === 'won') wins++;
    const why = g.status === 'lost' ? '' : '';
    times.push(`${g.status[0]}${g.time.toFixed(0)}${why}`);
  }
  console.log(`${String(i + 1).padStart(2)} ${lv.name.padEnd(14)} land=${String(cells).padStart(5)}  won ${wins}/${SEEDS}  [${times.join(' ')}]  bot deaths/run=${(botDeaths / SEEDS).toFixed(1)}`);
}
