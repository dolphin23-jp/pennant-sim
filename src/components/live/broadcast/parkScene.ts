import type { BallparkArchetype } from '../../../data/ballparks';
import { cameraBasis, viewProjection, type CameraBasis } from './camera';
import { shade, type Rgb } from './colors';
import { MOUND_HEIGHT, MOUND, type FenceProfile, type P3 } from './fieldGeometry';
import {
  GROUND_RECT,
  MOUND_RECT,
  PLATE_RECT,
  paintCrowd,
  paintGround,
  paintNet,
  paintPadding,
  paintRoof,
  paintSky,
  paintWall,
  type GroundLook,
  type SkyLight,
  type WorldRect,
} from './parkPaint';
import { crowdZone, outward, standsProfile, type StadiumShape } from './stadium';

/*
 * The park in WebGL: the painted ground in true perspective, the walls, the stands full of
 * fans, the sky (or a dome's roof), the light towers and the big screen. Built once per
 * game; each frame only sets the camera and draws.
 */

export interface ParkSetup {
  archetype: BallparkArchetype;
  fence: FenceProfile;
  shape: StadiumShape;
  grass: Rgb;
  dirt: Rgb;
  fenceColor: Rgb;
  home: Rgb;
  away: Rgb;
  sky: SkyLight;
  seed: string;
}

type TextureKey =
  | 'ground'
  | 'plate'
  | 'mound'
  | 'crowdHome'
  | 'crowdAway'
  | 'crowdNeutral'
  | 'sky'
  | 'wall'
  | 'roof'
  | 'padding'
  | 'net'
  | 'solid';

interface Group {
  texture: TextureKey;
  /** Drawn without testing depth (the close-ups painted on the ground). */
  overlay?: boolean;
  /** Not fogged or lit (the sky). */
  unlit?: boolean;
  /** See-through (the backstop's net): blended, and hides nothing behind it. */
  blend?: boolean;
  vertices: number[];
  indices: number[];
}

class Mesh {
  readonly groups = new Map<string, Group>();
  group(
    key: string,
    texture: TextureKey,
    options: Partial<Pick<Group, 'overlay' | 'unlit' | 'blend'>> = {},
  ) {
    let group = this.groups.get(key);
    if (!group) {
      group = { texture, vertices: [], indices: [], ...options };
      this.groups.set(key, group);
    }
    return group;
  }
}

/** Add a vertex (position, uv, colour) and return its index. */
function vertex(group: Group, p: P3, u: number, v: number, color: Rgb, alpha = 1) {
  group.vertices.push(p.x, p.y, p.z, u, v, color[0] / 255, color[1] / 255, color[2] / 255, alpha);
  return group.vertices.length / 9 - 1;
}

function quad(group: Group, a: number, b: number, c: number, d: number) {
  group.indices.push(a, b, c, a, c, d);
}

const WHITE: Rgb = [255, 255, 255];

function groundQuad(
  mesh: Mesh,
  key: string,
  texture: TextureKey,
  rect: WorldRect,
  z: number,
  overlay = false,
) {
  const group = mesh.group(key, texture, { overlay });
  const a = vertex(group, { x: rect.x0, y: rect.y0, z }, 0, 1, WHITE);
  const b = vertex(group, { x: rect.x1, y: rect.y0, z }, 1, 1, WHITE);
  const c = vertex(group, { x: rect.x1, y: rect.y1, z }, 1, 0, WHITE);
  const d = vertex(group, { x: rect.x0, y: rect.y1, z }, 0, 0, WHITE);
  quad(group, a, b, c, d);
}

/** The pitcher's mound: a low dome of dirt (a ring of rings), its top painted. */
function moundMesh(mesh: Mesh) {
  const group = mesh.group('mound', 'mound', {});
  const rings = 8;
  const steps = 36;
  const radius = 2.74;
  const index: number[][] = [];
  for (let ring = 0; ring <= rings; ring++) {
    const r = (ring / rings) * radius;
    const height = MOUND_HEIGHT * Math.cos(((ring / rings) * Math.PI) / 2) ** 1.4 + 0.01;
    const row: number[] = [];
    for (let step = 0; step <= steps; step++) {
      const angle = (step / steps) * Math.PI * 2;
      const point = {
        x: MOUND.x + Math.cos(angle) * r,
        y: MOUND.y + Math.sin(angle) * r,
        z: height,
      };
      row.push(
        vertex(
          group,
          point,
          (point.x - MOUND_RECT.x0) / (MOUND_RECT.x1 - MOUND_RECT.x0),
          (MOUND_RECT.y1 - point.y) / (MOUND_RECT.y1 - MOUND_RECT.y0),
          WHITE,
        ),
      );
    }
    index.push(row);
  }
  for (let ring = 0; ring < rings; ring++)
    for (let step = 0; step < steps; step++)
      quad(
        group,
        index[ring]![step]!,
        index[ring]![step + 1]!,
        index[ring + 1]![step + 1]!,
        index[ring + 1]![step]!,
      );
}

function buildMesh(setup: ParkSetup): Mesh {
  const mesh = new Mesh();
  const { shape } = setup;
  groundQuad(mesh, 'ground', 'ground', GROUND_RECT, 0);
  groundQuad(mesh, 'plate', 'plate', PLATE_RECT, 0, true);
  moundMesh(mesh);

  // The wall: padding in the outfield, low walls and the backstop elsewhere.
  const wall = mesh.group('wall', 'wall');
  const sideWall = mesh.group('sideWall', 'padding');
  const sideColor = shade(setup.fenceColor, -0.45);
  let along = 0;
  for (let index = 0; index < shape.wall.length - 1; index++) {
    const a = shape.wall[index]!;
    const b = shape.wall[index + 1]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const outfield =
      Math.abs(shape.angles[index]!) <= 45 && Math.abs(shape.angles[index + 1]!) <= 45.5;
    const group = outfield ? wall : sideWall;
    const ha = shape.heights[index]!;
    const hb = shape.heights[index + 1]!;
    const color = outfield ? WHITE : sideColor;
    const u0 = along / 6;
    const u1 = (along + length) / 6;
    const p0 = vertex(group, { x: a.x, y: a.y, z: 0 }, u0, 1, color);
    const p1 = vertex(group, { x: b.x, y: b.y, z: 0 }, u1, 1, color);
    const p2 = vertex(group, { x: b.x, y: b.y, z: hb }, u1, 0, color);
    const p3 = vertex(group, { x: a.x, y: a.y, z: ha }, u0, 0, color);
    quad(group, p0, p1, p2, p3);
    along += length;
  }

  // The net over the backstop and along the first rows behind the plate.
  const net = mesh.group('net', 'net', { blend: true });
  along = 0;
  for (let index = 0; index < shape.wall.length - 1; index++) {
    const a = shape.wall[index]!;
    const b = shape.wall[index + 1]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (Math.abs(shape.angles[index]!) >= 140 && Math.abs(shape.angles[index + 1]!) >= 140) {
      const top = 6.5;
      const p0 = vertex(net, { x: a.x, y: a.y, z: shape.heights[index]! }, along / 3, 1, WHITE);
      const p1 = vertex(
        net,
        { x: b.x, y: b.y, z: shape.heights[index + 1]! },
        (along + length) / 3,
        1,
        WHITE,
      );
      const p2 = vertex(net, { x: b.x, y: b.y, z: top }, (along + length) / 3, 0, WHITE);
      const p3 = vertex(net, { x: a.x, y: a.y, z: top }, along / 3, 0, WHITE);
      quad(net, p0, p1, p2, p3);
      along += length;
    }
  }

  // The stands: rows of stations outward from the wall's top.
  const stations = shape.wall.map((point, index) => {
    const angle = shape.angles[index]!;
    const dir = outward(point, shape.center);
    return standsProfile(angle, setup.archetype).map(([out, up]) => ({
      x: point.x + dir.x * out,
      y: point.y + dir.y * out,
      z: shape.heights[index]! + up,
    }));
  });
  along = 0;
  const fascia = shade(setup.home, -0.35);
  const concrete: Rgb = [66, 70, 80];
  for (let index = 0; index < shape.wall.length - 1; index++) {
    const angle = (shape.angles[index]! + shape.angles[index + 1]!) / 2;
    const zone = crowdZone(angle);
    const a = stations[index]!;
    const b = stations[index + 1]!;
    const length = Math.hypot(
      shape.wall[index + 1]!.x - shape.wall[index]!.x,
      shape.wall[index + 1]!.y - shape.wall[index]!.y,
    );
    const levels = Math.min(a.length, b.length);
    for (let level = 0; level < levels - 1; level++) {
      const a0 = a[level]!;
      const a1 = a[level + 1]!;
      const b0 = b[level]!;
      const b1 = b[level + 1]!;
      const rise = a1.z - a0.z;
      const run = Math.hypot(a1.x - a0.x, a1.y - a0.y);
      const seating = run > 6 && rise > 2;
      const steep = rise > run * 1.2;
      let group: Group;
      let color: Rgb = WHITE;
      if (seating && zone !== 'blank') {
        group = mesh.group(
          `crowd-${zone}`,
          zone === 'home' ? 'crowdHome' : zone === 'away' ? 'crowdAway' : 'crowdNeutral',
        );
        // The upper deck sits in a little shadow.
        if (level >= 3) color = [214, 214, 220];
      } else {
        group = mesh.group('stands-solid', 'solid');
        color = zone === 'blank' && seating ? [22, 46, 34] : steep ? fascia : concrete;
      }
      const slope = Math.hypot(run, rise);
      const u0 = along / 14;
      const u1 = (along + length) / 14;
      const v0 = 0;
      const v1 = seating ? slope / 7 : 1;
      const p0 = vertex(group, a0, u0, v1, color);
      const p1 = vertex(group, b0, u1, v1, color);
      const p2 = vertex(group, b1, u1, v0, color);
      const p3 = vertex(group, a1, u0, v0, color);
      quad(group, p0, p1, p2, p3);
    }
    along += length;
  }

  // A dome's roof from the top of the stands, or light towers and open sky.
  if (setup.archetype === 'dome' || setup.archetype === 'glassRoof') {
    const roof = mesh.group('roof', 'roof');
    const rim = stations.map((row) => row.at(-1)!);
    const rings = 10;
    const apex = setup.archetype === 'dome' ? 64 : 58;
    const center = { x: shape.center.x, y: shape.center.y };
    const rows: number[][] = [];
    for (let ring = 0; ring <= rings; ring++) {
      const t = ring / rings;
      const row = rim.map((point, index) => {
        const p = {
          x: center.x + (point.x - center.x) * (1 - t),
          y: center.y + (point.y - center.y) * (1 - t),
          z: point.z + (apex - point.z) * (1 - (1 - t) ** 2),
        };
        return vertex(roof, p, (index / rim.length) * 12, t * 4, WHITE);
      });
      rows.push(row);
    }
    for (let ring = 0; ring < rings; ring++)
      for (let index = 0; index < rim.length - 1; index++)
        quad(
          roof,
          rows[ring]![index]!,
          rows[ring]![index + 1]!,
          rows[ring + 1]![index + 1]!,
          rows[ring + 1]![index]!,
        );
  }
  if (setup.archetype !== 'dome') {
    // The sky: a tall drum far round the park.
    const sky = mesh.group('sky', 'sky', { unlit: true });
    const segments = 72;
    const radius = 430;
    const center = { x: 0, y: 60 };
    for (let segment = 0; segment < segments; segment++) {
      const a0 = (segment / segments) * Math.PI * 2;
      const a1 = ((segment + 1) / segments) * Math.PI * 2;
      const u0 = (segment / segments) * 3;
      const u1 = ((segment + 1) / segments) * 3;
      const at = (angle: number, z: number): P3 => ({
        x: center.x + Math.sin(angle) * radius,
        y: center.y + Math.cos(angle) * radius,
        z,
      });
      const p0 = vertex(sky, at(a0, 6), u0, 1, WHITE);
      const p1 = vertex(sky, at(a1, 6), u1, 1, WHITE);
      const p2 = vertex(sky, at(a1, 300), u1, 0, WHITE);
      const p3 = vertex(sky, at(a0, 300), u0, 0, WHITE);
      quad(sky, p0, p1, p2, p3);
    }
    // Light towers: a dark mast and a bank of lamps facing the field.
    const mast = mesh.group('towers', 'solid');
    for (const lamp of shape.towers) {
      const toField = outward(shape.center, lamp);
      const side = { x: -toField.y, y: toField.x };
      const width = 9;
      const corners = (z0: number, z1: number, half: number, color: Rgb) => {
        const p0 = vertex(
          mast,
          { x: lamp.x - side.x * half, y: lamp.y - side.y * half, z: z0 },
          0,
          0,
          color,
        );
        const p1 = vertex(
          mast,
          { x: lamp.x + side.x * half, y: lamp.y + side.y * half, z: z0 },
          0,
          0,
          color,
        );
        const p2 = vertex(
          mast,
          { x: lamp.x + side.x * half, y: lamp.y + side.y * half, z: z1 },
          0,
          0,
          color,
        );
        const p3 = vertex(
          mast,
          { x: lamp.x - side.x * half, y: lamp.y - side.y * half, z: z1 },
          0,
          0,
          color,
        );
        quad(mast, p0, p1, p2, p3);
      };
      corners(20, lamp.z - 4, 0.6, [40, 44, 52]);
      corners(
        lamp.z - 4,
        lamp.z + 3,
        width / 2,
        setup.sky === 'day' ? [190, 196, 204] : [255, 250, 232],
      );
    }
  }

  // The big screen over center field.
  const screen = mesh.group('screen', 'solid');
  const { center: middle, width, height } = shape.screen;
  const frame: Rgb = [24, 26, 30];
  const glow: Rgb = setup.sky === 'day' ? [40, 60, 80] : [30, 70, 120];
  const panel = (inset: number, color: Rgb, depth: number) => {
    const p0 = vertex(
      screen,
      { x: middle.x - width / 2 + inset, y: middle.y + depth, z: middle.z - height / 2 + inset },
      0,
      0,
      color,
    );
    const p1 = vertex(
      screen,
      { x: middle.x + width / 2 - inset, y: middle.y + depth, z: middle.z - height / 2 + inset },
      0,
      0,
      color,
    );
    const p2 = vertex(
      screen,
      { x: middle.x + width / 2 - inset, y: middle.y + depth, z: middle.z + height / 2 - inset },
      0,
      0,
      color,
    );
    const p3 = vertex(
      screen,
      { x: middle.x - width / 2 + inset, y: middle.y + depth, z: middle.z + height / 2 - inset },
      0,
      0,
      color,
    );
    quad(screen, p0, p1, p2, p3);
  };
  panel(0, frame, 0.3);
  panel(0.8, glow, 0);
  return mesh;
}

// --- WebGL ------------------------------------------------------------------------------

const VERTEX = `
attribute vec3 aPos;
attribute vec2 aUv;
attribute vec4 aColor;
uniform mat4 uMvp;
varying vec2 vUv;
varying vec4 vColor;
varying vec3 vWorld;
void main() {
  gl_Position = uMvp * vec4(aPos, 1.0);
  vUv = aUv;
  vColor = aColor;
  vWorld = aPos;
}`;

const FRAGMENT = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D uTex;
uniform vec3 uEye;
uniform vec3 uLight;
uniform vec3 uFog;
uniform float uFogDensity;
varying vec2 vUv;
varying vec4 vColor;
varying vec3 vWorld;
void main() {
  vec4 color = texture2D(uTex, vUv) * vColor;
  color.rgb *= uLight;
  // Per fragment: the ground is one big quad, and a distance interpolated across it is wrong.
  float fog = 1.0 - exp(-distance(vWorld, uEye) * uFogDensity);
  color.rgb = mix(color.rgb, uFog, clamp(fog, 0.0, 1.0));
  gl_FragColor = color;
}`;

export interface SceneLight {
  light: [number, number, number];
  fog: [number, number, number];
  fogDensity: number;
}

export const SCENE_LIGHT: Record<SkyLight, SceneLight> = {
  day: { light: [1.02, 1.01, 0.98], fog: [0.8, 0.86, 0.9], fogDensity: 0.0016 },
  dusk: { light: [1.0, 0.9, 0.82], fog: [0.62, 0.48, 0.5], fogDensity: 0.002 },
  night: { light: [0.96, 0.98, 1.04], fog: [0.07, 0.09, 0.15], fogDensity: 0.0022 },
  indoor: { light: [0.98, 0.97, 0.95], fog: [0.2, 0.21, 0.24], fogDensity: 0.0018 },
};

function canvas(width: number, height: number) {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  return element;
}

function paintTextures(
  setup: ParkSetup,
  groundSize: number,
): Record<TextureKey, HTMLCanvasElement> {
  const look: GroundLook = {
    archetype: setup.archetype,
    grass: setup.grass,
    dirt: setup.dirt,
    fence: setup.fence,
    stadium: setup.shape,
    seed: setup.seed,
  };
  const make = (width: number, height: number, paint: (ctx: CanvasRenderingContext2D) => void) => {
    const element = canvas(width, height);
    const ctx = element.getContext('2d');
    if (ctx) paint(ctx);
    return element;
  };
  return {
    ground: make(groundSize, groundSize, (ctx) => paintGround(ctx, groundSize, GROUND_RECT, look)),
    plate: make(1024, 1024, (ctx) => paintGround(ctx, 1024, PLATE_RECT, look)),
    mound: make(512, 512, (ctx) => paintGround(ctx, 512, MOUND_RECT, look)),
    crowdHome: make(1024, 512, (ctx) => paintCrowd(ctx, 1024, 512, setup.home, `${setup.seed}:h`)),
    crowdAway: make(1024, 512, (ctx) => paintCrowd(ctx, 1024, 512, setup.away, `${setup.seed}:a`)),
    crowdNeutral: make(1024, 512, (ctx) => paintCrowd(ctx, 1024, 512, null, `${setup.seed}:n`)),
    sky: make(1024, 512, (ctx) => paintSky(ctx, 1024, 512, setup.sky, setup.seed)),
    wall: make(256, 64, (ctx) => paintWall(ctx, 256, 64, setup.fenceColor)),
    padding: make(256, 64, (ctx) => paintPadding(ctx, 256, 64)),
    net: make(128, 128, (ctx) => paintNet(ctx, 128, 128)),
    roof: make(1024, 256, (ctx) => paintRoof(ctx, 1024, 256, setup.archetype === 'glassRoof')),
    solid: make(4, 4, (ctx) => {
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, 4, 4);
    }),
  };
}

export interface ParkScene {
  draw(basis: CameraBasis): void;
  dispose(): void;
}

/** Build the park in a WebGL context; null if the context cannot (the caller falls back). */
export function createParkScene(gl: WebGLRenderingContext, setup: ParkSetup): ParkScene | null {
  const compile = (type: number, source: string) => {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return null;
    return shader;
  };
  const vertexShader = compile(gl.VERTEX_SHADER, VERTEX);
  const fragmentShader = compile(gl.FRAGMENT_SHADER, FRAGMENT);
  const program = gl.createProgram();
  if (!vertexShader || !fragmentShader || !program) return null;
  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;

  const maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  const groundSize = Math.min(2048, maxTexture);
  const painted = paintTextures(setup, groundSize);
  const anisotropy =
    gl.getExtension('EXT_texture_filter_anisotropic') ??
    gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic');
  const textures = new Map<TextureKey, WebGLTexture>();
  for (const [key, source] of Object.entries(painted) as Array<[TextureKey, HTMLCanvasElement]>) {
    const texture = gl.createTexture();
    if (!texture) return null;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const repeat =
      key.startsWith('crowd') ||
      key === 'wall' ||
      key === 'roof' ||
      key === 'sky' ||
      key === 'padding' ||
      key === 'net';
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    if (anisotropy)
      gl.texParameterf(
        gl.TEXTURE_2D,
        anisotropy.TEXTURE_MAX_ANISOTROPY_EXT,
        Math.min(8, gl.getParameter(anisotropy.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number),
      );
    textures.set(key, texture);
  }

  const mesh = buildMesh(setup);
  const uintIndex = Boolean(gl.getExtension('OES_element_index_uint'));
  const buffers: Array<{
    group: Group;
    vertices: WebGLBuffer;
    indices: WebGLBuffer;
    count: number;
    wide: boolean;
  }> = [];
  const order = [
    'sky',
    'ground',
    'mound',
    'plate',
    'wall',
    'sideWall',
    'stands-solid',
    'crowd-home',
    'crowd-away',
    'crowd-neutral',
    'roof',
    'towers',
    'screen',
    'net',
  ];
  for (const key of order) {
    const group = mesh.groups.get(key);
    if (!group || group.indices.length === 0) continue;
    const wide = group.vertices.length / 9 > 65535;
    if (wide && !uintIndex) continue;
    const vertices = gl.createBuffer();
    const indices = gl.createBuffer();
    if (!vertices || !indices) return null;
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(group.vertices), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    gl.bufferData(
      gl.ELEMENT_ARRAY_BUFFER,
      wide ? new Uint32Array(group.indices) : new Uint16Array(group.indices),
      gl.STATIC_DRAW,
    );
    buffers.push({ group, vertices, indices, count: group.indices.length, wide });
  }

  const location = {
    pos: gl.getAttribLocation(program, 'aPos'),
    uv: gl.getAttribLocation(program, 'aUv'),
    color: gl.getAttribLocation(program, 'aColor'),
    mvp: gl.getUniformLocation(program, 'uMvp'),
    eye: gl.getUniformLocation(program, 'uEye'),
    tex: gl.getUniformLocation(program, 'uTex'),
    light: gl.getUniformLocation(program, 'uLight'),
    fog: gl.getUniformLocation(program, 'uFog'),
    fogDensity: gl.getUniformLocation(program, 'uFogDensity'),
  };
  const lighting = SCENE_LIGHT[setup.sky];

  return {
    draw(basis) {
      gl.viewport(0, 0, basis.width, basis.height);
      const [fr, fg, fb] = lighting.fog;
      gl.clearColor(fr, fg, fb, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.disable(gl.CULL_FACE);
      gl.useProgram(program);
      gl.uniformMatrix4fv(location.mvp, false, viewProjection(basis));
      gl.uniform3f(location.eye, basis.position.x, basis.position.y, basis.position.z);
      gl.uniform1i(location.tex, 0);
      gl.activeTexture(gl.TEXTURE0);
      for (const buffer of buffers) {
        const { group } = buffer;
        gl.bindTexture(gl.TEXTURE_2D, textures.get(group.texture) ?? null);
        if (group.unlit) {
          gl.uniform3f(location.light, 1, 1, 1);
          gl.uniform1f(location.fogDensity, 0);
        } else {
          gl.uniform3f(location.light, ...lighting.light);
          gl.uniform1f(location.fogDensity, lighting.fogDensity);
        }
        gl.uniform3f(location.fog, ...lighting.fog);
        if (group.overlay) gl.disable(gl.DEPTH_TEST);
        else gl.enable(gl.DEPTH_TEST);
        gl.depthMask(group.texture !== 'sky' && !group.blend);
        if (group.blend) {
          gl.enable(gl.BLEND);
          gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        } else gl.disable(gl.BLEND);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer.vertices);
        gl.enableVertexAttribArray(location.pos);
        gl.vertexAttribPointer(location.pos, 3, gl.FLOAT, false, 36, 0);
        gl.enableVertexAttribArray(location.uv);
        gl.vertexAttribPointer(location.uv, 2, gl.FLOAT, false, 36, 12);
        gl.enableVertexAttribArray(location.color);
        gl.vertexAttribPointer(location.color, 4, gl.FLOAT, false, 36, 20);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer.indices);
        gl.drawElements(
          gl.TRIANGLES,
          buffer.count,
          buffer.wide ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT,
          0,
        );
      }
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    },
    dispose() {
      for (const buffer of buffers) {
        gl.deleteBuffer(buffer.vertices);
        gl.deleteBuffer(buffer.indices);
      }
      for (const texture of textures.values()) gl.deleteTexture(texture);
      gl.deleteProgram(program);
    },
  };
}

export { cameraBasis };
