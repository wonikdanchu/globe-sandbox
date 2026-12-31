// Sizing mirrors the city and airport dots in globeNebula.js.
const CLUSTER_MAX_CSS_PX = 5.2;
const DOT_OPACITY = 0.96;
const CORE_COLOR = [1, 246 / 255, 214 / 255];

// Camera altitude (in globe radii) that switches between grouped and spread dots.
export const SPREAD_BELOW_ALTITUDE = 1.2;
export const GROUP_ABOVE_ALTITUDE = 1.35;

// Grouped dots closer than this many degrees collapse into one.
const GROUP_RADIUS_DEG = { far: 4, mid: 2 };
// Spacing of spread dots that share a coordinate, in CSS pixels.
const SPREAD_SPACING_PX = 7;

const DOT_ALTITUDE = 0.004; // Same lift as the existing city dots.
const RENDER_ORDER = 4.5; // Above city dots (3-4), below the self dot (5).

type Band = "far" | "mid" | "spread";
// Matches the largest single city dot in each zoom band.
const BAND_CSS_PX: Record<Band, number> = { far: 2.6, mid: 3.2, spread: 4 };

function dotSize(count: number, band: Band): number {
  const base = BAND_CSS_PX[band];
  if (count <= 1) return base;
  const growth = band === "far" ? Math.min(2.4, Math.log2(count) * 0.55) : Math.min(2, Math.log2(count) * 0.5);
  return Math.min(CLUSTER_MAX_CSS_PX, base + growth);
}

function nextBand(current: Band, altitude: number): Band {
  const spread = current === "spread" ? altitude < GROUP_ABOVE_ALTITUDE : altitude <= SPREAD_BELOW_ALTITUDE;
  if (spread) return "spread";
  return altitude >= (current === "far" ? 1.75 : 1.85) ? "far" : "mid";
}

type Vec3 = { x: number; y: number; z: number };
type Attr = { array: Float32Array; needsUpdate: boolean };
type Geometry = {
  setAttribute(name: string, attr: Attr): void;
  getAttribute(name: string): Attr | undefined;
  setDrawRange(start: number, count: number): void;
  dispose(): void;
};
type Shader = { uniforms: Record<string, { value: unknown }>; vertexShader: string; fragmentShader: string };
type Material = {
  transparent: boolean;
  depthTest: boolean;
  depthWrite: boolean;
  sizeAttenuation: boolean;
  blending: number;
  toneMapped: boolean;
  onBeforeCompile: (shader: Shader) => void;
  customProgramCacheKey: () => string;
  dispose(): void;
};
type Points = {
  geometry: Geometry;
  raycast: () => void;
  frustumCulled: boolean;
  renderOrder: number;
  visible: boolean;
  userData: Record<string, unknown>;
};
type Scene = {
  add(obj: Points): void;
  remove(obj: Points): void;
  onBeforeRender: (...args: unknown[]) => void;
};

/** Minimal access to the globe, provided by globeNebula.js. */
export type PlaceLayerContext = {
  globe: {
    scene(): Scene;
    camera(): { position: { x: number; y: number; z: number; length(): number } };
    renderer(): { getPixelRatio(): number; domElement: HTMLCanvasElement };
    getCoords(lat: number, lng: number, altitude: number): Vec3;
    getScreenCoords?(lat: number, lng: number, altitude: number): { x: number; y: number } | null;
    getGlobeRadius(): number;
  };
  ctors: {
    Points: new (geometry: Geometry, material: Material) => Points;
    PointsMaterial: new () => Material;
    BufferGeometry: new () => Geometry;
    Attribute: new (array: Float32Array, size: number) => Attr;
  };
  wake(): void;
};

export type PlaceHitDot = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  cityId: string;
  isoA2: string;
  cat: string;
  kind: PlaceLayerKind;
};
export type PlaceDotPoint = PlaceHitDot;
export type PlaceLayerKind = "restaurant" | "cafe";
export type PlaceDotsLayer = {
  setDots(kind: PlaceLayerKind, dots: PlaceDotPoint[]): void;
  hitTest(clientX: number, clientY: number): { dot: PlaceHitDot; x: number; y: number } | null;
  dispose(): void;
};

type Placed = { pos: Vec3; lat: number; lng: number; dx: number; dy: number; size: number; dot: PlaceHitDot };
type Stack = { pos: Vec3; lat: number; lng: number; places: PlaceHitDot[] };

function hexToRgb(hex: string): [number, number, number] {
  const value = parseInt(hex.replace("#", ""), 16);
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

function createMaterial(ctors: PlaceLayerContext["ctors"], uniforms: Shader["uniforms"]): Material {
  const material = new ctors.PointsMaterial();
  material.transparent = true;
  material.depthTest = true;
  material.depthWrite = false;
  material.sizeAttenuation = false;
  material.blending = 2; // Additive, like the city dots.
  material.toneMapped = false;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `
      attribute vec3 dotLayout; // x, y: spread offset; z: size (CSS px)
      uniform float uRatio;
      uniform vec2 uViewport;
      void main() {
        vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        clip.xy += dotLayout.xy * uRatio * 2.0 / uViewport * clip.w;
        gl_Position = clip;
        gl_PointSize = dotLayout.z * uRatio;
      }`;
    // Same radial gradient stops as the city dot texture.
    shader.fragmentShader = `
      uniform vec3 uColor;
      uniform vec3 uCore;
      uniform float uOpacity;
      void main() {
        float t = length(gl_PointCoord - 0.5) / (30.0 / 64.0);
        float alpha = (1.0 - clamp((t - 0.86) / 0.11, 0.0, 1.0)) * uOpacity;
        if (alpha <= 0.0) discard;
        vec3 color = mix(uCore, uColor, clamp((t - 0.28) / 0.14, 0.0, 1.0));
        gl_FragColor = vec4(color, alpha);
      }`;
  };
  material.customProgramCacheKey = () => "ilc-place-dots";
  return material;
}

/** First dot stays on the anchor; the rest fill rings around it. */
function spreadOffset(index: number, count: number): [number, number] {
  if (index === 0) return [0, 0];
  let ring = 1;
  let start = 1;
  while (index >= start + ring * 6) {
    start += ring * 6;
    ring++;
  }
  const inRing = Math.min(ring * 6, count - start);
  const angle = ((index - start) / inRing) * Math.PI * 2 + ring * 0.5;
  const radius = ring * SPREAD_SPACING_PX;
  return [Math.cos(angle) * radius, Math.sin(angle) * radius];
}

function groupStacks(stacks: Stack[], band: "far" | "mid", r2: number): Placed[] {
  // Distances in 3D space, so the ±180° seam needs no special case.
  const minCos = Math.cos((GROUP_RADIUS_DEG[band] * Math.PI) / 180);
  const groups: Stack[] = [];
  for (const stack of stacks.slice().sort((a, b) => b.places.length - a.places.length)) {
    const near = groups.find(({ pos: o }) => (stack.pos.x * o.x + stack.pos.y * o.y + stack.pos.z * o.z) / r2 > minCos);
    if (near) near.places.push(...stack.places);
    else groups.push({ pos: stack.pos, lat: stack.lat, lng: stack.lng, places: stack.places.slice() });
  }
  return groups.map(({ pos, lat, lng, places }) => ({
    pos,
    lat,
    lng,
    dx: 0,
    dy: 0,
    size: dotSize(places.length, band),
    dot: places[0]
  }));
}

function createKindLayer(context: PlaceLayerContext, color: string) {
  const { globe, ctors } = context;
  const scene = globe.scene();
  const radius = globe.getGlobeRadius();
  const uniforms = {
    uColor: { value: hexToRgb(color) },
    uCore: { value: CORE_COLOR },
    uOpacity: { value: DOT_OPACITY },
    uRatio: { value: 1 },
    uViewport: { value: [1, 1] }
  };
  const material = createMaterial(ctors, uniforms);
  const points = new ctors.Points(new ctors.BufferGeometry(), material);
  points.raycast = () => {};
  points.frustumCulled = false;
  points.renderOrder = RENDER_ORDER;
  points.visible = false;
  points.userData = { placeDots: true, count: 0, spread: false, color };

  let layouts: Record<Band, Placed[]> = { far: [], mid: [], spread: [] };
  let shown: Placed[] = [];
  let capacity = 0;
  let dirty = true;

  function fill(band: Band) {
    const list = layouts[band];
    if (list.length > capacity) {
      capacity = list.length;
      points.geometry.dispose();
      points.geometry = new ctors.BufferGeometry();
      points.geometry.setAttribute("position", new ctors.Attribute(new Float32Array(capacity * 3), 3));
      points.geometry.setAttribute("dotLayout", new ctors.Attribute(new Float32Array(capacity * 3), 3));
    }
    const position = points.geometry.getAttribute("position");
    const data = points.geometry.getAttribute("dotLayout");
    if (position && data) {
      list.forEach(({ pos, dx, dy, size }, i) => {
        position.array.set([pos.x, pos.y, pos.z], i * 3);
        data.array.set([dx, dy, size], i * 3);
      });
      position.needsUpdate = true;
      data.needsUpdate = true;
    }
    points.geometry.setDrawRange(0, list.length);
    points.visible = list.length > 0;
    points.userData.count = list.length;
    points.userData.spread = band === "spread";
    shown = list;
    dirty = false;
  }

  function setViewport() {
    const renderer = globe.renderer();
    uniforms.uRatio.value = renderer.getPixelRatio() > 0 ? renderer.getPixelRatio() : 1;
    uniforms.uViewport.value = [renderer.domElement.width || 1, renderer.domElement.height || 1];
  }

  scene.add(points);

  return {
    dirty: () => dirty,
    fill,
    setViewport,
    shown: () => shown,
    setDots(dots: PlaceDotPoint[]) {
      const stacks = new Map<string, Stack>();
      for (const dot of dots) {
        const key = `${dot.lat},${dot.lng}`;
        const stack = stacks.get(key);
        if (stack) stack.places.push(dot);
        else stacks.set(key, { pos: globe.getCoords(dot.lat, dot.lng, DOT_ALTITUDE), lat: dot.lat, lng: dot.lng, places: [dot] });
      }
      const list = Array.from(stacks.values());
      const r2 = (radius * (1 + DOT_ALTITUDE)) ** 2;

      const spread: Placed[] = [];
      const size = dotSize(1, "spread");
      for (const { pos, lat, lng, places } of list) {
        places.forEach((dot, i) => {
          const [dx, dy] = spreadOffset(i, places.length);
          spread.push({ pos, lat, lng, dx, dy, size, dot });
        });
      }
      layouts = { far: groupStacks(list, "far", r2), mid: groupStacks(list, "mid", r2), spread };
      dirty = true;
    },
    dispose() {
      scene.remove(points);
      points.geometry.dispose();
      material.dispose();
    }
  };
}

export function createPlaceDotsLayer(
  context: PlaceLayerContext,
  colors: Record<PlaceLayerKind, string>
): PlaceDotsLayer {
  const { globe, wake } = context;
  const scene = globe.scene();
  const radius = globe.getGlobeRadius();
  const layers = {
    restaurant: createKindLayer(context, colors.restaurant),
    cafe: createKindLayer(context, colors.cafe)
  };
  let band: Band = "far";

  function update() {
    layers.restaurant.setViewport();
    layers.cafe.setViewport();
    const next = nextBand(band, globe.camera().position.length() / radius - 1);
    const changed = next !== band;
    band = next;
    if (changed || layers.restaurant.dirty()) layers.restaurant.fill(band);
    if (changed || layers.cafe.dirty()) layers.cafe.fill(band);
  }

  const previous = scene.onBeforeRender;
  const beforeRender = function (this: unknown, ...args: unknown[]) {
    previous?.apply(this, args);
    update();
  };
  scene.onBeforeRender = beforeRender;

  const TAP_RADIUS_PX = 20;

  function facesCamera(lat: number, lng: number) {
    const camera = globe.camera();
    const pos = globe.getCoords(lat, lng, DOT_ALTITUDE);
    const cam = camera.position;
    return cam.x * pos.x + cam.y * pos.y + cam.z * pos.z > pos.x * pos.x + pos.y * pos.y + pos.z * pos.z;
  }

  return {
    setDots(kind, dots) {
      layers[kind].setDots(dots);
      update();
      wake();
    },
    hitTest(clientX, clientY) {
      if (!globe.getScreenCoords) return null;
      const canvas = globe.renderer().domElement;
      const rect = canvas.getBoundingClientRect();
      const tapX = clientX - rect.left;
      const tapY = clientY - rect.top;
      let best: { dot: PlaceHitDot; x: number; y: number } | null = null;
      let bestDist = Infinity;
      for (const layer of [layers.restaurant, layers.cafe]) {
        for (const item of layer.shown()) {
          if (!facesCamera(item.lat, item.lng)) continue;
          const screen = globe.getScreenCoords(item.lat, item.lng, DOT_ALTITUDE);
          if (!screen) continue;
          const x = screen.x + item.dx;
          const y = screen.y + item.dy;
          const dist = Math.hypot(x - tapX, y - tapY);
          if (dist <= TAP_RADIUS_PX && dist < bestDist) {
            bestDist = dist;
            best = { dot: item.dot, x: rect.left + x, y: rect.top + y };
          }
        }
      }
      return best;
    },
    dispose() {
      if (scene.onBeforeRender === beforeRender) scene.onBeforeRender = previous;
      layers.restaurant.dispose();
      layers.cafe.dispose();
      wake();
    }
  };
}
