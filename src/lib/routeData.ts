// Loads the bundled data for route estimates once per page and keeps it in memory.
import { prepareRouteWorld, type BorderData, type RouteData, type RouteNode } from "./routeEstimate";

const cache = new Map<string, Promise<unknown>>();
let current: RouteData | null = null;
let started = false;
let nodesReady: Promise<void> = Promise.resolve();

function load<T>(url: string): Promise<T> {
  let pending = cache.get(url);
  if (!pending) {
    pending = fetch(url, { cache: "force-cache" }).then((res) => {
      if (!res.ok) throw new Error(`route-data ${res.status}`);
      return res.json();
    });
    cache.set(url, pending);
  }
  return pending as Promise<T>;
}

function publish(data: RouteData) {
  prepareRouteWorld(data);
  current = data;
}

/** Starts loading in the background. Safe to call repeatedly. */
export function preloadRouteData() {
  if (started) return;
  started = true;
  let borders: BorderData | null = null;
  let nodes: RouteData | null = null;

  nodesReady = Promise.all([
    load<RouteNode[]>("/data/global-internet-nodes.json"),
    load<RouteNode[]>("/data/airports-nodes.json")
  ])
    .then(([cities, airports]) => {
      nodes = { cities: Array.isArray(cities) ? cities : [], airports: Array.isArray(airports) ? airports : [] };
      publish(borders ? { ...nodes, borders } : nodes);
    })
    .catch(() => {});

  load<BorderData>("/data/countries-50m.json")
    .then((data) => {
      borders = data;
      if (nodes) publish({ ...nodes, borders });
    })
    .catch(() => {});
}

/** Resolves once the city and airport lists are in, without waiting for borders. */
export function whenRouteNodesReady(): Promise<void> {
  preloadRouteData();
  return nodesReady;
}

/** Best data available right now; null until the city and airport lists arrive. */
export function getRouteData(): RouteData | null {
  return current;
}
