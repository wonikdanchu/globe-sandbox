import type { ActivityType } from "@/lib/supabase/profile";

// Set to false to remove the test dots.
export const ENABLE_DUMMY_DOTS = true;

export type DummyActivity = Exclude<ActivityType, "none" | "custom">;

export type DummyActivityDot = {
  id: string;
  lat: number;
  lng: number;
  activity: DummyActivity;
  isDummy: true;
};

export type DummySourceNode = { id: string; lat: number; lng: number; weight?: number };

export const DUMMY_DOT_COLOR = "#FACC15";
export const DUMMY_DOTS_PER_ACTIVITY = 45;
export const DUMMY_DOTS_PER_HUB = 8;

export const DUMMY_ACTIVITIES: DummyActivity[] = ["workout", "work", "hobby", "rest"];

// Ids of cities in the loaded node list where several dots share one coordinate.
export const DUMMY_HUB_IDS = ["kr-seoul", "jp-tokyo", "gb-london", "us-newyork", "fr-paris", "cn-shanghai"];

/** UTC hour key in YYYY-MM-DD-HH form. */
export function dummySeedKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 13).replace("T", "-");
}

function createRandom(key: string): () => number {
  let seed = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) seed = Math.imul(seed ^ key.charCodeAt(i), 0x01000193);
  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateDummyDots(nodes: readonly DummySourceNode[], seedKey = dummySeedKey()): DummyActivityDot[] {
  const valid = nodes.filter((node) => node && Number.isFinite(node.lat) && Number.isFinite(node.lng));
  if (!valid.length) return [];
  const random = createRandom(seedKey);
  const dots: DummyActivityDot[] = [];
  const remaining = new Map(DUMMY_ACTIVITIES.map((activity) => [activity, DUMMY_DOTS_PER_ACTIVITY]));

  const add = (node: DummySourceNode, activity: DummyActivity) => {
    const left = remaining.get(activity) ?? 0;
    if (left <= 0) return;
    remaining.set(activity, left - 1);
    dots.push({ id: `dummy-${dots.length}`, lat: node.lat, lng: node.lng, activity, isDummy: true });
  };

  const byId = new Map(valid.map((node) => [node.id, node]));
  let turn = Math.floor(random() * DUMMY_ACTIVITIES.length);
  for (const id of DUMMY_HUB_IDS) {
    const hub = byId.get(id);
    if (!hub) continue;
    for (let i = 0; i < DUMMY_DOTS_PER_HUB; i++) add(hub, DUMMY_ACTIVITIES[turn++ % DUMMY_ACTIVITIES.length]);
  }

  // Favor larger cities so the dots gather where people are.
  const hubs = new Set(DUMMY_HUB_IDS);
  const rest = valid.filter((node) => !hubs.has(node.id));
  const major = rest.filter((node) => (node.weight ?? 1) >= 2);
  const pool = (major.length >= DUMMY_DOTS_PER_ACTIVITY * DUMMY_ACTIVITIES.length ? major : rest).slice();
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  if (!pool.length) pool.push(...valid);

  let next = 0;
  for (const activity of DUMMY_ACTIVITIES) {
    for (let left = remaining.get(activity) ?? 0; left > 0; left--) add(pool[next++ % pool.length], activity);
  }
  return dots;
}

/** Keeps dots matching the chosen activity. "none" and "custom" have no match, so every dot shows. */
export function filterDummyDots(dots: DummyActivityDot[], activity: ActivityType | "hidden"): DummyActivityDot[] {
  if (activity === "hidden") return [];
  if (activity === "none" || activity === "custom") return dots;
  return dots.filter((dot) => dot.activity === activity);
}
