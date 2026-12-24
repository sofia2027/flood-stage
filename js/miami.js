// What is particular to Miami and does not come from the map data: names people use for
// places, where the big things stand, and how longitude and latitude become metres.

export const ORIGIN = [-80.173, 25.777];
const KX = 111320 * Math.cos(ORIGIN[1] * Math.PI / 180), KY = 110774;
export const at = (lon, lat) => ({ x: (lon - ORIGIN[0]) * KX, z: -(lat - ORIGIN[1]) * KY });

export const NEIGHBOURHOODS = [
  ['Little Havana', -80.2190, 25.7705, 1.2], ['East Little Havana', -80.2065, 25.7705], ['Riverside', -80.2105, 25.7765, 0.8], ['The Roads', -80.2050, 25.7560],
  ['Shenandoah', -80.2225, 25.7570], ['Overtown', -80.2010, 25.7870], ['Spring Garden', -80.2090, 25.7830, 0.7], ['Civic Center', -80.2130, 25.7905], ['Allapattah', -80.2240, 25.7990, 1.1],
  ['Wynwood', -80.1990, 25.8005], ['Edgewater', -80.1885, 25.7995], ['Arts District', -80.1895, 25.7905, 0.8], ['Park West', -80.1935, 25.7845, 0.8], ['Downtown', -80.1920, 25.7755],
  ['Brickell', -80.1930, 25.7625], ['Brickell Key', -80.1859, 25.7683, 0.5], ['Watson Island', -80.1760, 25.7860, 0.7], ['PortMiami', -80.1650, 25.7730, 1.1], ['Palm Island', -80.1600, 25.7805, 0.6],
  ['Hibiscus Island', -80.1590, 25.7845, 0.5], ['Star Island', -80.1503, 25.7773, 0.6], ['San Marco Island', -80.1630, 25.7930, 0.6], ['Di Lido Island', -80.1585, 25.7930, 0.6], ['Rivo Alto Island', -80.1535, 25.7930, 0.6],
  ['Belle Isle', -80.1480, 25.7905, 0.5], ['Sunset Harbour', -80.1440, 25.7950, 0.7], ['Lincoln Road', -80.1370, 25.7907, 0.8], ['South Beach', -80.1335, 25.7815, 1.1], ['Flamingo Park', -80.1390, 25.7830, 0.8],
  ['South Pointe', -80.1345, 25.7680, 0.9], ['Collins Park', -80.1300, 25.7970, 0.9], ['Fisher Island', -80.1430, 25.7610], ['Biscayne Bay', -80.1770, 25.7950, 0.9], ['Biscayne Bay', -80.1700, 25.7630, 1.2], ['Government Cut', -80.1420, 25.7655, 0.6],
].map(([name, lon, lat, reach = 1]) => ({ name, ...at(lon, lat), reach }));

export function neighbourhood(x, z) {
  let best = null, bd = 1e9;
  for (const n of NEIGHBOURHOODS) { const d = Math.hypot(n.x - x, n.z - z) / n.reach; if (d < bd) { bd = d; best = n; } }
  return x > 4500 ? 'Atlantic Ocean' : best.name;
}

// The port lies along this line; cruise ships berth on its north side.
export const PORT = { dir: [0.919, 0.394], ships: [[430, 60], [1010, 300], [-330, -260]], cranes: [[700, 620], [860, 690], [1040, 770], [1230, 850], [1420, 920]], yard: [250, 2150, 330, 900] };
export const WHEEL = at(-80.1853, 25.7788);
export const PORT_GATE = at(-80.1790, 25.7770);
