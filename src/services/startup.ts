import { newestRun } from './ecmwf';
import { FIELDS, forecastTimes } from './forecast';
import { rainReady } from './rainTiles';

/** EUMETSAT names a layer's newest frame as its default time; asking a single layer costs 6 KB. */
async function askNewestLive(): Promise<number | null> {
  const res = await fetch('https://view.eumetsat.int/geoserver/mtg_fd/rgb_geocolour/wms?service=WMS&version=1.3.0&request=GetCapabilities', { cache: 'no-store' });
  const time = Date.parse(/name="time" default="([^"]+)"/.exec(await res.text())?.[1] ?? '');
  return Number.isFinite(time) ? time : null;
}
let early: Promise<number | null> | null = null;
export function newestLiveFrame(): Promise<number | null> {
  const asked = early ?? askNewestLive();
  early = null; // good for the first question only: the next one is five minutes later
  return asked;
}

/** Asks which moments exist while the rest of the app is still loading. */
export function askEarly(): void {
  const map = /map=([\w-]+)/.exec(window.location.hash)?.[1] ?? 'live';
  const ask = map === 'live' ? () => (early = askNewestLive()) : map === 'radar' ? rainReady : map === 'precipitation' ? newestRun : map in FIELDS ? forecastTimes : null;
  ask?.().catch(() => {}); // whoever needs the answer reports the failure
}

/** `sw.js` lets the app be installed and open without a connection, and shows the alerts. */
export const worker = () => navigator.serviceWorker?.register(new URL('sw.js', document.baseURI));

/**
 * A new worker, on the first visit or after an update, holds only the files named in it. The language
 * was loaded before it took over, so it is asked for again and the worker keeps it.
 */
export function keepLoaded(): void {
  const assets = new URL('assets/', document.baseURI).href;
  navigator.serviceWorker?.addEventListener('controllerchange', () => {
    for (const { name } of performance.getEntriesByType('resource')) if (name.startsWith(assets)) fetch(name).catch(() => {});
  });
}
