// Record only against the intentional reference map. Do not re-record to silence regression failures.
import { writeFile } from 'node:fs/promises';
import { snapshot } from '../src/game/testSupport.js';

const data = await snapshot();
const target = new URL('../src/game/baseline.json', import.meta.url);
await writeFile(target, JSON.stringify(data, null, 2) + '\n');
console.log('Recorded world, traffic and map fingerprints:', target.pathname);
