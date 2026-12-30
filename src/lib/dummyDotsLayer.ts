import { DUMMY_DOT_COLOR, type DummyActivityDot, type DummySourceNode } from "./dummyActivityDots";

// Base diameter of the visible red self dot (.ilc-globe-self::after in globe.css).
export const DUMMY_DOT_CSS_PX = 6;
// Extra sprite room on each side for the antialiased edge.
const EDGE_PAD_CSS_PX = 1;

// Camera altitude (in globe radii) that switches between grouped and spread dots.
export const SPREAD_BELOW_ALTITUDE = 1.2;
export const GROUP_ABOVE_ALTITUDE = 1.35;

// Grouped dots closer than this many degrees collapse into one.
const GROUP_RADIUS_DEG = 2.5;
// Spacing of spread dots that share a coordinate, in CSS pixels.
const SPREAD_SPACING_PX = 10;

const DOT_ALTITUDE = 0.004; // Same lift as the existing city dots.
const RENDER_ORDER = 4.5; // Above city dots (3-4), below the self dot (5).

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
export type DummyLayerContext = {
  globe: {
    scene(): Scene;
    camera(): { position: { length(): number } };
    renderer(): { getPixelRatio(): number; domElement: HTMLCanvasElement };
    getCoords(lat: number, lng: number, altitude: number): Vec3;
    getGlobeRadius(): number;
  };
  ctors: {
    Points: new (geometry: Geometry, material: Material) => Points;
    PointsMaterial: new () => Material;
    BufferGeometry: new () => Geometry;
    Attribute: new (array: Float32Array, size: number) => Attr;
  };
  nodes: readonly DummySourceNode[];
  wake(): void;
};

export type DummyDotsLayer = { setDots(dots: DummyActivityDot[]): void; dispose(): void };

type Placed = { pos: Vec3; dx: number; dy: number };

function hexToRgb(hex: string): [number, number, number] {
  const value = parseInt(hex.replace("#", ""), 16);
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

function createMaterial(ctors: DummyLayerContext["ctors"], uniforms: Shader["uniforms"]): Material {
  const material = new ctors.PointsMaterial();
  material.transparent = true;
  material.depthTest = true;
  material.depthWrite = false;
  material.sizeAttenuation = false;
  material.blending = 1; // Normal blending, so overlaps never add up to white.
  material.toneMapped = false;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `
      attribute vec2 spread;
      uniform float uPointSize;
      uniform float uRatio;
      uniform vec2 uViewport;
      void main() {
        vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        clip.xy += spread * uRatio * 2.0 / uViewport * clip.w;
        // Same horizon test the self dot uses.
        bool facing = dot(cameraPosition, position) > dot(position, position);
        gl_Position = facing ? clip : vec4(2.0, 2.0, 2.0, 1.0);
        gl_PointSize = uPointSize;
      }`;
    shader.fragmentShader = `
      uniform vec3 uColor;
      uniform float uPointSize;
      uniform float uRadius;
      void main() {
        float dist = length(gl_PointCoord - 0.5) * uPointSize;
        float alpha = clamp(uRadius - dist + 0.5, 0.0, 1.0);
        if (alpha <= 0.0) discard;
        gl_FragColor = vec4(uColor, alpha);
      }`;
  };
  material.customProgramCacheKey = () => "ilc-dummy-activity-dots";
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

export function createDummyDotsLayer(context: DummyLayerContext): DummyDotsLayer {
  const { globe, ctors, wake } = context;
  const scene = globe.scene();
  const radius = globe.getGlobeRadius();
  const uniforms = {
    uColor: { value: hexToRgb(DUMMY_DOT_COLOR) },
    uPointSize: { value: 1 },
    uRadius: { value: 1 },
    uRatio: { value: 1 },
    uViewport: { value: [1, 1] }
  };
  const material = createMaterial(ctors, uniforms);
  const points = new ctors.Points(new ctors.BufferGeometry(), material);
  points.raycast = () => {};
  points.frustumCulled = false;
  points.renderOrder = RENDER_ORDER;
  points.visible = false;
  points.userData = { dummyDots: true, count: 0, spread: false };

  let grouped: Placed[] = [];
  let spread: Placed[] = [];
  let capacity = 0;
  let isSpread = false;
  let dirty = true;

  function fill() {
    const list = isSpread ? spread : grouped;
    if (list.length > capacity) {
      capacity = list.length;
      points.geometry.dispose();
      points.geometry = new ctors.BufferGeometry();
      points.geometry.setAttribute("position", new ctors.Attribute(new Float32Array(capacity * 3), 3));
      points.geometry.setAttribute("spread", new ctors.Attribute(new Float32Array(capacity * 2), 2));
    }
    const position = points.geometry.getAttribute("position");
    const offset = points.geometry.getAttribute("spread");
    if (position && offset) {
      list.forEach(({ pos, dx, dy }, i) => {
        position.array.set([pos.x, pos.y, pos.z], i * 3);
        offset.array.set([dx, dy], i * 2);
      });
      position.needsUpdate = true;
      offset.needsUpdate = true;
    }
    points.geometry.setDrawRange(0, list.length);
    points.visible = list.length > 0;
    points.userData.count = list.length;
    points.userData.spread = isSpread;
    dirty = false;
  }

  function update() {
    const renderer = globe.renderer();
    const ratio = renderer.getPixelRatio() > 0 ? renderer.getPixelRatio() : 1;
    uniforms.uRatio.value = ratio;
    uniforms.uRadius.value = (DUMMY_DOT_CSS_PX / 2) * ratio;
    uniforms.uPointSize.value = (DUMMY_DOT_CSS_PX + EDGE_PAD_CSS_PX * 2) * ratio;
    uniforms.uViewport.value = [renderer.domElement.width || 1, renderer.domElement.height || 1];

    const altitude = globe.camera().position.length() / radius - 1;
    const next = isSpread ? altitude < GROUP_ABOVE_ALTITUDE : altitude <= SPREAD_BELOW_ALTITUDE;
    if (next !== isSpread || dirty) {
      isSpread = next;
      fill();
    }
  }

  const previous = scene.onBeforeRender;
  const beforeRender = function (this: unknown, ...args: unknown[]) {
    previous?.apply(this, args);
    update();
  };
  scene.onBeforeRender = beforeRender;
  scene.add(points);

  return {
    setDots(dots) {
      const stacks = new Map<string, { pos: Vec3; count: number }>();
      for (const dot of dots) {
        const key = `${dot.lat},${dot.lng}`;
        const stack = stacks.get(key);
        if (stack) stack.count++;
        else stacks.set(key, { pos: globe.getCoords(dot.lat, dot.lng, DOT_ALTITUDE), count: 1 });
      }
      const list = Array.from(stacks.values());

      // Distances in 3D space, so the ±180° seam needs no special case.
      const minCos = Math.cos((GROUP_RADIUS_DEG * Math.PI) / 180);
      const r2 = (radius * (1 + DOT_ALTITUDE)) ** 2;
      grouped = [];
      for (const { pos } of list.slice().sort((a, b) => b.count - a.count)) {
        const near = grouped.some(
          ({ pos: other }) => (pos.x * other.x + pos.y * other.y + pos.z * other.z) / r2 > minCos
        );
        if (!near) grouped.push({ pos, dx: 0, dy: 0 });
      }

      spread = [];
      for (const { pos, count } of list) {
        for (let i = 0; i < count; i++) {
          const [dx, dy] = spreadOffset(i, count);
          spread.push({ pos, dx, dy });
        }
      }
      dirty = true;
      update();
      wake();
    },
    dispose() {
      if (scene.onBeforeRender === beforeRender) scene.onBeforeRender = previous;
      scene.remove(points);
      points.geometry.dispose();
      material.dispose();
      wake();
    }
  };
}
