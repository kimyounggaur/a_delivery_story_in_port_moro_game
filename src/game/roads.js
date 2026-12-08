// Port Moro's roads as data. The world, the guide line, the other cars, the pedestrians, the police, the map and
// the mission signs all read this list (through roadNetwork.js) instead of assuming "a road every 120, 34 wide".
// To change the street plan, change this file.
import { buildNetwork, blocksOf, throughLines } from './roadNetwork.js';

// The land the road list covers. The rim roads run along its edge.
export const BOUNDS = { x0: -600, z0: -600, x1: 600, z1: 600 };

// Road classes. width: carriageway width · lane: centre line to driving lane · drive: open to cars.
// Today every road is a boulevard; the narrower classes are ready for the street plan to come.
export const ROAD_CLASSES = {
  blvd: { name: '대로', width: 34, lane: 6, drive: true },
  street: { name: '로', width: 24, lane: 6, drive: true },
  lane: { name: '길', width: 12, lane: 3, drive: true },
  alley: { name: '골목', width: 7, lane: 0, drive: true },
  foot: { name: '샛길', width: 4, lane: 0, drive: false },
};

// pts: the centre line, as [x, z] points (north–south or east–west stretches only, for now).
// rim: the road around the edge of the map — no traffic runs on it and cars are never put back onto it.
export const ROADS = [
  { id: 'ns-600', cls: 'blvd', rim: true, pts: [[-600, -600], [-600, 600]] },
  { id: 'ns-480', cls: 'blvd', pts: [[-480, -600], [-480, 600]] },
  { id: 'ns-360', cls: 'blvd', pts: [[-360, -600], [-360, 600]] },
  { id: 'ns-240', cls: 'blvd', pts: [[-240, -600], [-240, 600]] },
  { id: 'ns-120', cls: 'blvd', pts: [[-120, -600], [-120, 600]] },
  { id: 'ns0', cls: 'blvd', pts: [[0, -600], [0, 600]] },              // the tram boulevard
  { id: 'ns120', cls: 'blvd', pts: [[120, -600], [120, 600]] },
  { id: 'ns240', cls: 'blvd', pts: [[240, -600], [240, 600]] },
  { id: 'ns360', cls: 'blvd', pts: [[360, -600], [360, 600]] },
  { id: 'ns480', cls: 'blvd', pts: [[480, -600], [480, 600]] },
  { id: 'ns600', cls: 'blvd', rim: true, pts: [[600, -600], [600, 600]] },
  { id: 'ew-600', cls: 'blvd', rim: true, pts: [[-600, -600], [600, -600]] },
  { id: 'ew-480', cls: 'blvd', pts: [[-600, -480], [600, -480]] },
  { id: 'ew-360', cls: 'blvd', pts: [[-600, -360], [600, -360]] },
  { id: 'ew-240', cls: 'blvd', pts: [[-600, -240], [600, -240]] },
  { id: 'ew-120', cls: 'blvd', pts: [[-600, -120], [600, -120]] },
  { id: 'ew0', cls: 'blvd', pts: [[-600, 0], [600, 0]] },
  { id: 'ew120', cls: 'blvd', pts: [[-600, 120], [600, 120]] },
  { id: 'ew240', cls: 'blvd', pts: [[-600, 240], [600, 240]] },
  { id: 'ew360', cls: 'blvd', pts: [[-600, 360], [600, 360]] },
  { id: 'ew480', cls: 'blvd', pts: [[-600, 480], [600, 480]] },
  { id: 'ew600', cls: 'blvd', rim: true, pts: [[-600, 600], [600, 600]] },
];

export const TRAM_BOULEVARD = 'ns0';

// Roads that are not part of the list above. The harbour shortcut is curved and is still laid out by
// deliveryInteractions.js and the bevelled corner in world.js.
export const SPECIAL_ROADS = [{ id: 'harbor-cut', cls: 'alley', owner: 'deliveryInteractions.js' }];

// Notes on single blocks, keyed by the block centre "x/z".
export const BLOCK_NOTES = { '-420/60': { pad: 'harborCorner' } };

export const NETWORK = buildNetwork(ROADS, ROAD_CLASSES);
export const LINES = throughLines(NETWORK);

// world.js still fills each block with the one-building rules written for 86 × 86 blocks and names blocks by
// column and row, counted from the middle of the map. Other blocks get pavement only until the plot rules arrive.
const STANDARD_BLOCK = 86;
const land = blocksOf(NETWORK, BOUNDS);
const numbering = values => {
  const sorted = [...new Set(values)].sort((a, b) => a - b);
  return value => sorted.indexOf(value) - Math.floor(sorted.length / 2);
};
const column = numbering(land.map(block => block.cx)), row = numbering(land.map(block => block.cz));
export const BLOCKS = land.map(block => ({
  ...block, col: column(block.cx), row: row(block.cz),
  standard: block.rectangular && Math.abs(block.w - STANDARD_BLOCK) < 1e-6 && Math.abs(block.d - STANDARD_BLOCK) < 1e-6,
}));
