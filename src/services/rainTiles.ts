import type { Box } from './forecast';
import { blur, smooth } from './radarClassify';
import type { Numbers } from './radarTiles';
import { sampler } from './sampler';

/**
 * Rain and snow, kept apart by who saw it.
 *
 * The Radar map shows ground radars alone, joined by RainViewer every ten minutes for two hours.
 * The Rain overlay of the Satellite map is an estimate: NASA's IMERG for older hours, and for newer
 * ones Meteosat and the forecast model together. All are pictures or numbers in their own scales:
 * they are turned back into mm/h here and drawn in one set of colours.
 */
const GIBS = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best';
const IMERG = 'IMERG_Precipitation_Rate_30min';
const MINUTE = 60_000;
const HALF_HOUR = 30 * MINUTE;

/** RainViewer's colours for 0 to 63 dBZ, one step each, rain then snow. */
const RADAR_RAIN =
  '827b69857d6a88806c8b826d8e856f9288719e9375aa9e79b6a97ec2b482cec087d2c48bd6c88fdacc93ded09788ddee6cd1eb51c5e836bae51baee2' +
  '00a3e0009ad50091ca0088bf007fb40077aa0070a300699c006295005b8e005588005180004e78004a70004768ffee00ffe000ffd200ffc500ffb700' +
  'ffaa00ff9f00ff9500ff8b00ff8100ff4400f23600e62800d91b00cd0d00c10000a800008f00007600005d0000ffaaffff9fffff95ffff8bffff81ff' +
  'ff77ffff6cffff62ffff58ff';
const RADAR_SNOW =
  'c7ffffc6ffffc5ffffc4ffffc3ffffc3ffffc2ffffc1ffffc0ffffbfffffbfffffb8f8ffb2f2ffabebffa5e5ff9fdfff98d8ff92d2ff8bcbff85c5ff' +
  '7fbfff78b8ff72b2ff6babff65a5ff5f9fff5b9bff5898ff5595ff5292ff4f8fff4b8bff4888ff4585ff4282ff3f7fff3b7bff3878ff3575ff3272ff' +
  '2f6fff2b6bff2868ff2565ff2262ff1f5fff1b5bff1858ff1555ff1252ff0f4fff0c4bff0948ff0645ff0242ff003fff003bff0038ff0035ff0032ff' +
  '002fff002bff0028ff0025ff';
/** NASA's colours from 0.1 mm/h up, 40 steps to every factor of ten, rain then snow. */
const IMERG_RAIN =
  '00764e00784b007b48007e4500814200833e00863a008936008c32008e2e00912900942400971f00991a009c14009f0f00a20900a50303a70009aa00' +
  '10ad0017b0001eb20026b5002db80035bb003dbd0045c0004ec30056c6005fc80068cb0072ce007bd10085d4008fd60099d900a3dc00aedf00b8e100' +
  'c3e400cfe700daea00e6ec00efed00f2e600f5e000f7d900fad200fdca00ffc201ffb904ffb006ffa809ffa00cff980fff9011ff8814ff8117ff7a1a' +
  'ff731cff6c1fff6522ff5f25ff5927ff532aff4d2dff4730ff4233ff342cff2626ff2020ff1a1aff1313ff0d0dff0707ff0101fa0000f30000ed0000' +
  'e70000e10000da0000d40000ce0000c80000c20000bb0000b50000af0000a90000a200009c00009600009000008a00008300007d0000770000710000' +
  '6a00006400005e00005800005200004b00004500003f0000390000330000';
const IMERG_SNOW =
  'b1faeeaefaefaaf9efa7f8f0a4f8f1a1f7f29ef6f39bf5f498f4f495f1f392eef28febf18ce7f089e4ef86e0ee84dded81d9ec7ed5ea7cd1e979cde8' +
  '76c9e674c5e571c1e46fbde26db8e16ab4df68b0dd66abdc63a7da61a2d85f9ed75d99d55b95d35990d1578ccf5587cd5383cb517ec94f7ac74d75c5' +
  '4f73c44d70c54c6dc64b6ac74a66c94963ca485fcb465ccc4558cd4454ce4350d0424cd14048d23f44d33e40d43f3dd5413cd7433bd84539d94838da' +
  '4a37db4d36dc5035de5334df5632e05931e15c30e25f2fe4632ee5662de66a2be76a25e86a1fe86b19e96d14e96f12e57010e1720fdd740dd9750cd5' +
  '770bd1780acc790ac77a0ac17a09bc7b09b77b09b27b09ac7a08a77a08a279089d78089877079276078d74078872068370067d6e06786c067369056e' +
  '6605696305635e045d59045654044f4f044849034244033c3f03363a0330';

// ---- Colours -------------------------------------------------------------------------------------
/** Position on the colour scale, 0 to 1, spreading small amounts out. */
const LOW = 0.1;
const HIGH = 50;
const place = (rate: number) => Math.min(1, Math.max(0, Math.log(rate / LOW) / Math.log(HIGH / LOW)));
const rateAt = (pos: number) => LOW * (HIGH / LOW) ** pos;

type Rgb = [number, number, number];
export const RAIN: Array<[number, Rgb]> = [
  [0.1, [136, 214, 244]], [0.5, [58, 168, 236]], [1.2, [30, 122, 214]], [2, [28, 172, 92]], [4, [126, 208, 62]],
  [7, [250, 226, 60]], [12, [250, 150, 40]], [22, [230, 48, 44]], [50, [176, 36, 150]]
];
const SNOW: Array<[number, Rgb]> = [[0.1, [240, 248, 255]], [1, [206, 222, 255]], [4, [160, 172, 255]], [12, [128, 116, 240]], [50, [96, 60, 200]]];
export const RAIN_TICKS = [0.1, 0.5, 1, 2, 5, 10, 20];

const lutOf = (stops: Array<[number, Rgb]>) => {
  const lut = new Uint8ClampedArray(256 * 3);
  for (let n = 0; n < 256; n++) {
    const at = n / 255;
    const s = Math.max(1, stops.findIndex(([v]) => place(v) >= at));
    const [from, to] = [stops[s - 1], stops[s]];
    const t = (at - place(from[0])) / (place(to[0]) - place(from[0]));
    for (let c = 0; c < 3; c++) lut[n * 3 + c] = from[1][c] * (1 - t) + to[1][c] * t;
  }
  return lut;
};
const RAIN_LUT = lutOf(RAIN);
const SNOW_LUT = lutOf(SNOW);
export const snowColour = (rate: number): Rgb => {
  const i = Math.round(place(Math.max(rate, LOW)) * 255) * 3;
  return [SNOW_LUT[i], SNOW_LUT[i + 1], SNOW_LUT[i + 2]];
};
const gradient = (lut: Uint8ClampedArray, to: number) =>
  `linear-gradient(to right, ${Array.from({ length: 17 }, (_, n) => {
    const i = Math.round((n / 16) * place(to) * 255) * 3;
    return `rgb(${lut[i]},${lut[i + 1]},${lut[i + 2]})`;
  }).join(',')})`;
export const RAIN_GRADIENT = gradient(RAIN_LUT, HIGH);
export const SNOW_GRADIENT = gradient(SNOW_LUT, 6);

// ---- Which moments exist ---------------------------------------------------------------------------
const frames = new Map<number, string>();
let imergNewest = 0;
let asked: { at: number; done: Promise<void> } | null = null;

async function loadFrames(): Promise<void> {
  const res = await fetch('https://api.rainviewer.com/public/weather-maps.json', { cache: 'no-store' });
  const { host, radar } = (await res.json()) as { host: string; radar: { past: Array<{ time: number; path: string }> } };
  frames.clear();
  for (const f of radar.past) frames.set(f.time * 1000, host + f.path);
}
async function loadImerg(): Promise<void> {
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const res = await fetch(`${GIBS}/1.0.0/${IMERG}/default/GoogleMapsCompatible_Level6/all/${day(-2)}--${day(1)}.xml`);
  const ends = [...(await res.text()).matchAll(/\/(\d{4}-[\dT:-]+Z)\/PT30M/g)].map((m) => Date.parse(m[1]));
  imergNewest = Math.max(imergNewest, ...ends);
}
/** Learns which frames exist; asks again only after two minutes. */
export function rainReady(): Promise<void> {
  if (asked && Date.now() - asked.at < 2 * MINUTE) return asked.done;
  // One source failing must not hide the other.
  const done = Promise.allSettled([loadFrames(), loadImerg()]).then((all) => {
    for (const r of all) if (r.status === 'rejected') console.warn('[rain]', r.reason);
    if (!frames.size && !imergNewest) {
      asked = null;
      throw new Error('no rain data');
    }
  });
  asked = { at: Date.now(), done };
  return done;
}

/** Which frames exist, for a worker, so that it never has to ask for itself. */
export interface RainState {
  frames: Array<[number, string]>;
  imergNewest: number;
}
export const rainState = (): RainState => ({ frames: [...frames], imergNewest });
export function setRainState(state: RainState): void {
  frames.clear();
  for (const [time, path] of state.frames) frames.set(time, path);
  imergNewest = state.imergNewest;
}

/** Every moment the radars measured, oldest first. */
export async function radarMoments(): Promise<number[]> {
  await rainReady();
  if (!frames.size) throw new Error('no radar data');
  return [...frames.keys()].sort((a, b) => a - b);
}

export interface RainSource {
  kind: 'radar' | 'imerg';
  time: number;
}
/** The radar picture of a moment, if there is one. Both need `rainReady` first. */
export function radarAt(time: number): RainSource | null {
  const near = [...frames.keys()].reduce((a, b) => (Math.abs(b - time) < Math.abs(a - time) ? b : a), 0);
  return Math.abs(near - time) <= 10 * MINUTE ? { kind: 'radar', time: near } : null;
}
/** NASA's satellite record, which exists for hours older than about six. */
export function imergAt(time: number): RainSource | null {
  const slot = Math.floor(time / HALF_HOUR) * HALF_HOUR;
  return slot <= imergNewest ? { kind: 'imerg', time: slot } : null;
}

// ---- Reading the pictures ------------------------------------------------------------------------
const rgbAt = (hex: string, n: number): Rgb => [0, 2, 4].map((o) => parseInt(hex.slice(n * 6 + o, n * 6 + o + 2), 16)) as Rgb;
/** From a picture's colour back to its place on our scale; snow is negative. */
function reader(rain: string, snow: string, rateOf: (step: number) => number): (r: number, g: number, b: number) => number {
  const table = [rain, snow].flatMap((hex, s) =>
    Array.from({ length: hex.length / 6 }, (_, n) => ({ rgb: rgbAt(hex, n), value: (s ? -1 : 1) * Math.max(0.001, place(rateOf(n))) }))
  );
  const cache = new Map<number, number>();
  return (r, g, b) => {
    const key = (r << 16) | (g << 8) | b;
    let value = cache.get(key);
    if (value === undefined) {
      let least = Infinity;
      value = 0;
      for (const entry of table) {
        const far = (entry.rgb[0] - r) ** 2 + (entry.rgb[1] - g) ** 2 + (entry.rgb[2] - b) ** 2;
        if (far < least) {
          least = far;
          value = entry.value;
        }
      }
      cache.set(key, value);
    }
    return value;
  };
}
/** Marshall and Palmer: rain rate from radar echo strength. */
const readRadar = reader(RADAR_RAIN, RADAR_SNOW, (dbz) => (10 ** (dbz / 10) / 200) ** (1 / 1.6));
const readImerg = reader(IMERG_RAIN, IMERG_SNOW, (step) => LOW * 10 ** (step / 40));

const lonLatPixel = (lon: number, lat: number, z: number, size: number) => {
  const world = size * 2 ** z;
  const x = ((lon + 180) / 360) * world;
  const y = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * world;
  return { x: Math.floor(x / size), y: Math.floor(y / size), at: (Math.floor(y % size) * size + Math.floor(x % size)) * 4 };
};

async function pixels(url: string, signal?: AbortSignal): Promise<ImageData> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`rain picture: ${res.status}`);
  const bitmap = await createImageBitmap(await res.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('no 2d context');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
}
const pictureUrl = ({ kind, time }: RainSource, z: number, x: number, y: number) =>
  kind === 'radar'
    ? `${frames.get(time)}/512/${z}/${x}/${y}/2/0_1.png`
    : `${GIBS}/${IMERG}/default/${new Date(time).toISOString().slice(0, 19)}Z/GoogleMapsCompatible_Level6/${z}/${y}/${x}.png`;
/** A picture of 512 pixels, opaque where no ground radar reaches. */
const coverageUrl = (z: number, x: number, y: number) => `https://tilecache.rainviewer.com/v2/coverage/0/512/${z}/${x}/${y}/0/0_0.png`;

function put(d: Uint8ClampedArray, i: number, pos: number, snow: number, alpha: number): void {
  const l = Math.round(pos * 255) * 3;
  for (let c = 0; c < 3; c++) d[i + c] = RAIN_LUT[l + c] * (1 - snow) + SNOW_LUT[l + c] * snow;
  d[i + 3] = 255 * alpha;
}

/**
 * Whether the radars around a place are heard at all, 0 to 1, for the whole world on one picture.
 *
 * A country's radars can stop arriving while the coverage picture still promises them, and that
 * looks the same as dry weather. Where nothing was heard within reach in two hours, their word that
 * it is dry is not taken: the forecast model is asked as well.
 */
const HEARD_SIZE = 1024;
let heard: { newest: number; map: Promise<Float32Array> } | null = null;
function heardMap(): Promise<Float32Array> {
  const times = [...frames.keys()].sort((a, b) => b - a).filter((_, n) => n % 4 === 0);
  if (heard?.newest !== times[0]) {
    const map = listen(times);
    heard = { newest: times[0], map };
    map.catch(() => (heard = null));
  }
  return heard!.map;
}
async function listen(times: number[]): Promise<Float32Array> {
  const w = HEARD_SIZE;
  const half = w / 2;
  const echo = new Uint8Array(w * w);
  await Promise.all(
    times.flatMap((time) =>
      [0, 1, 2, 3].map(async (n) => {
        const [tx, ty] = [n & 1, n >> 1];
        const { data } = await pixels(pictureUrl({ kind: 'radar', time }, 1, tx, ty));
        for (let row = 0; row < half; row++) for (let col = 0; col < half; col++) if (data[(row * half + col) * 4 + 3] >= 20) echo[(ty * half + row) * w + tx * half + col] = 1;
      })
    )
  );
  const map = new Float32Array(w * w);
  for (let y = 0; y < w; y++) {
    const km = 40_075 / w / Math.cosh(Math.PI * (1 - (2 * (y + 0.5)) / w));
    const reach = Math.min(40, Math.ceil(180 / km));
    for (let x = 0; x < w; x++) {
      if (!echo[y * w + x]) continue;
      for (let dy = Math.max(-reach, -y); dy <= reach && y + dy < w; dy++) {
        for (let dx = -reach; dx <= reach; dx++) {
          const p = (y + dy) * w + ((x + dx + w) % w);
          if (map[p] < 1) map[p] = Math.max(map[p], 1 - smooth(Math.hypot(dx, dy) * km, 110, 180));
        }
      }
    }
  }
  return map;
}

/** The same for the pixels of a tile. */
async function heardIn(z: number, x: number, y: number): Promise<(col: number, row: number) => number> {
  const map = await heardMap().catch(() => null);
  if (!map) return () => 1; // without the world picture the radars are taken at their word
  const step = HEARD_SIZE / 2 ** z / 512;
  const inside = (v: number) => Math.max(0, Math.min(HEARD_SIZE - 1.001, v - 0.5));
  return (col, row) => {
    const px = inside((x * 512 + col + 0.5) * step);
    const py = inside((y * 512 + row + 0.5) * step);
    const [cx, cy] = [Math.floor(px), Math.floor(py)];
    const [fx, fy] = [px - cx, py - cy];
    const i = cy * HEARD_SIZE + cx;
    return (map[i] * (1 - fx) + map[i + 1] * fx) * (1 - fy) + (map[i + HEARD_SIZE] * (1 - fx) + map[i + HEARD_SIZE + 1] * fx) * fy;
  };
}

export async function measuredTile(source: RainSource, z: number, x: number, y: number, signal: AbortSignal): Promise<ImageData> {
  const img = await pixels(pictureUrl(source, z, x, y), signal);
  const { data: d, width: w, height: h } = img;
  const read = source.kind === 'radar' ? readRadar : readImerg;
  const amount = new Float32Array(w * h);
  const snow = new Float32Array(w * h);
  let any = false;
  for (let p = 0, i = 0; p < amount.length; p++, i += 4) {
    if (d[i + 3] < 20) continue;
    const v = read(d[i], d[i + 1], d[i + 2]);
    amount[p] = Math.abs(v);
    if (v < 0) snow[p] = amount[p];
    any = true;
  }
  if (!any) return new ImageData(w, h);
  // One pixel of softening: rounds the squares off without losing detail.
  blur(amount, w, h, 1);
  blur(snow, w, h, 1);
  for (let p = 0, i = 0; p < amount.length; p++, i += 4) {
    const v = amount[p];
    if (v < 0.03) d[i + 3] = 0;
    else put(d, i, v, Math.min(1, snow[p] / v), 0.92 * smooth(v, 0.03, 0.16));
  }
  return img;
}

/** NASA's rain on the grid of a box, in mm/h. */
export async function imergGrid(source: RainSource, box: Box): Promise<Float32Array> {
  const { cols, rows } = box;
  const size = 256;
  const cell = (box.east - box.west) / cols;
  const z = Math.min(6, Math.max(0, Math.ceil(Math.log2(360 / size / cell))));
  const n = 2 ** z;
  // Four points in every cell: positions first, then only the pictures they fall in.
  const xs = Array.from({ length: cols * 2 }, (_, i) => ((((box.west + ((i + 0.5) / 2) * cell + 180) / 360) % 1) + 1) % 1);
  const ys = Array.from({ length: rows * 2 }, (_, i) => {
    const lat = box.north - ((i + 0.5) / (rows * 2)) * (box.north - box.south);
    return (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2;
  });
  const tiles = new Map<number, ImageData>();
  const wanted = new Set<number>();
  for (const x of new Set(xs.map((v) => Math.floor(v * n)))) for (const y of new Set(ys.map((v) => Math.floor(v * n)))) wanted.add(y * n + x);
  await Promise.all([...wanted].map(async (id) => tiles.set(id, await pixels(pictureUrl(source, z, id % n, Math.floor(id / n))))));
  const rate = new Float32Array(cols * rows);
  for (let r = 0; r < ys.length; r++) {
    const ty = Math.floor(ys[r] * n);
    const py = Math.floor((ys[r] * n - ty) * size);
    for (let c = 0; c < xs.length; c++) {
      const tx = Math.floor(xs[c] * n);
      const data = tiles.get(ty * n + tx)?.data;
      const i = (py * size + Math.floor((xs[c] * n - tx) * size)) * 4;
      if (!data || data[i + 3] < 20) continue;
      rate[(r >> 1) * cols + (c >> 1)] += rateAt(Math.abs(readImerg(data[i], data[i + 1], data[i + 2]))) / 4;
    }
  }
  return rate;
}

/** The satellite estimate: numbers for the view, painted in the colours of the radar. */
export function estimateTile(field: Numbers, z: number, x: number, y: number): ImageData {
  const size = 512;
  const img = new ImageData(size, size);
  const raw = sampler(field.box, field.grids);
  const world = size * 2 ** z;
  for (let row = 0; row < size; row += 2) {
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y * size + row + 1)) / world))) * 180) / Math.PI;
    for (let col = 0; col < size; col += 2) {
      const v = raw(((x * size + col + 1) / world) * 360 - 180, lat);
      if (!v) continue;
      const pos = place(Math.max(v[0] * 3600, 0.001));
      if (pos <= 0) continue;
      const alpha = 0.8 * smooth(pos, 0, 0.14);
      for (const at of [0, 1, size, size + 1]) put(img.data, (row * size + col + at) * 4, pos, 1 - smooth(v[1], 0, 1.5), alpha);
    }
  }
  return img;
}

/** Where the model has real rain within reach, 0 to 1, on its own grid. */
let expected: { time: number; near: Numbers } | null = null;
function rainNear(world: Numbers): Numbers {
  if (expected?.time === world.time) return expected.near;
  const { box, grids } = world;
  const { cols, rows } = box;
  const kmRow = ((box.north - box.south) / rows) * 111;
  const near = new Float32Array(cols * rows);
  for (let y = 0; y < rows; y++) {
    const kmCol = ((box.east - box.west) / cols) * 111 * Math.max(0.15, Math.cos(((box.north - ((y + 0.5) * (box.north - box.south)) / rows) * Math.PI) / 180));
    const [up, side] = [Math.ceil(150 / kmRow), Math.ceil(150 / kmCol)];
    for (let x = 0; x < cols; x++) {
      if (grids[0][y * cols + x] * 3600 < 0.3) continue;
      for (let dy = Math.max(-up, -y); dy <= up && y + dy < rows; dy++) {
        for (let dx = -side; dx <= side; dx++) {
          const p = (y + dy) * cols + ((x + dx + cols) % cols);
          near[p] = Math.max(near[p], 1 - smooth(Math.hypot(dx * kmCol, dy * kmRow), 60, 150));
        }
      }
    }
  }
  expected = { time: world.time, near: { ...world, grids: [near] } };
  return expected.near;
}

/**
 * A shade over everywhere without a working radar, so that it does not pass for dry weather: where
 * RainViewer promises none, and where nothing is heard although the model (`world`) has real rain.
 * Silence alone proves nothing, as it is also what dry weather looks like.
 */
export async function noRadarTile(world: Numbers | null, z: number, x: number, y: number, signal: AbortSignal): Promise<ImageData> {
  const [cover, heardAt] = await Promise.all([pixels(coverageUrl(z, x, y), signal), heardIn(z, x, y)]);
  const near = world && rainNear(world);
  const wet = near && sampler(near.box, near.grids);
  const size = cover.width;
  const scale = size * 2 ** z;
  const missing = new Float32Array(size * size);
  for (let row = 0; row < size; row++) {
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y * size + row + 0.5)) / scale))) * 180) / Math.PI;
    for (let col = 0; col < size; col++) {
      const p = row * size + col;
      const none = cover.data[p * 4 + 3] / 255;
      const silent = none < 1 && wet ? 1 - heardAt(col, row) : 0;
      missing[p] = silent > 0 && wet ? Math.max(none, silent * (wet(((x * size + col + 0.5) / scale) * 360 - 180, lat)?.[0] ?? 0)) : none;
    }
  }
  blur(missing, size, size, 4); // closes the thin gaps between neighbouring radars
  const img = new ImageData(size, size);
  for (let p = 0; p < missing.length; p++) img.data[p * 4 + 3] = 255 * 0.42 * smooth(missing[p], 0.35, 0.65);
  return img;
}

export interface RainAnswer {
  rate: number;
  snow: boolean;
  from: string;
}
/** Rain measured at one place, and by whom; null where no working radar reaches. */
export async function rainAt(lon: number, lat: number, time: number): Promise<RainAnswer | null> {
  const source = radarAt(time) ?? imergAt(time);
  if (!source) return null;
  const radar = source.kind === 'radar';
  const [z, size] = radar ? [7, 512] : [6, 256];
  const { x, y, at } = lonLatPixel(lon, lat, z, size);
  const [col, row] = [(at / 4) % size, Math.floor(at / 4 / size)];
  if (radar && ((await pixels(coverageUrl(z, x, y))).data[at + 3] > 127 || (await heardIn(z, x, y))(col, row) < 0.5)) return null;
  const { data } = await pixels(pictureUrl(source, z, x, y));
  const seen = data[at + 3] < 20 ? 0 : (radar ? readRadar : readImerg)(data[at], data[at + 1], data[at + 2]);
  return { rate: Math.abs(seen) > 0.001 ? rateAt(Math.abs(seen)) : 0, snow: seen < 0, from: radar ? 'ground radar' : 'NASA satellites' };
}
