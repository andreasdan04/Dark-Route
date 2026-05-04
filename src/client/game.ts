import * as THREE from "three";

type StageName = "walmart" | "forest" | "gas" | "bunker";

type PlayerNet = {
  id: string;
  name: string;
  color: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  stage: StageName;
  flashlight: boolean;
  downed?: boolean;
  crouching?: boolean;
};

type RoomEvent = {
  text: string;
  at: number;
};

type TaskDef = {
  id: string;
  label: string;
  done: string;
  position: THREE.Vector3;
  radius: number;
  requires?: string[];
  clue?: string;
  reward?: InventoryItem;
};

type PickupDef = {
  id: string;
  label: string;
  position: THREE.Vector3;
  radius: number;
  item: InventoryItem;
  amount?: number;
  mesh: THREE.Object3D;
};

type Monster = {
  group: THREE.Group;
  target: THREE.Vector3;
  home: THREE.Vector3;
  health: number;
  stunned: number;
  respawn: number;
};

type PickupKind = "weapon" | "can" | "bandage";

type FlickerLight = {
  light: THREE.PointLight;
  panel?: THREE.Mesh;
  base: number;
  broken: boolean;
  seed: number;
};

type InventoryItem = "flashlight" | "food" | "key" | "map" | "fuse" | "radio" | "fuel" | "sealCode" | "weapon" | "can" | "bandage";

type Collider = {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
};

const STAGE_TITLES: Record<StageName, string> = {
  walmart: "Walmart",
  forest: "Skog",
  gas: "Bensinstasjoner",
  bunker: "Bunker"
};

const SPAWNS: Record<StageName, THREE.Vector3> = {
  walmart: new THREE.Vector3(0, 1.7, 16),
  forest: new THREE.Vector3(0, 1.7, 30),
  gas: new THREE.Vector3(0, 1.7, 24),
  bunker: new THREE.Vector3(0, 1.7, 13)
};

const canvas = document.querySelector<HTMLCanvasElement>("#game")!;
const joinPanel = document.querySelector<HTMLDivElement>("#joinPanel")!;
const joinButton = document.querySelector<HTMLButtonElement>("#joinButton")!;
const nameInput = document.querySelector<HTMLInputElement>("#nameInput")!;
const roomInput = document.querySelector<HTMLInputElement>("#roomInput")!;
const horrorModeInput = document.querySelector<HTMLInputElement>("#horrorModeInput")!;
const hud = document.querySelector<HTMLDivElement>("#hud")!;
const stageLabel = document.querySelector<HTMLSpanElement>("#stageLabel")!;
const roomLabel = document.querySelector<HTMLSpanElement>("#roomLabel")!;
const statusLabel = document.querySelector<HTMLDivElement>("#statusLabel")!;
const taskList = document.querySelector<HTMLUListElement>("#taskList")!;
const interaction = document.querySelector<HTMLDivElement>("#interaction")!;
const playerList = document.querySelector<HTMLDivElement>("#playerList")!;
const inventoryList = document.querySelector<HTMLDivElement>("#inventoryList")!;
const eventLog = document.querySelector<HTMLDivElement>("#eventLog")!;
const hotbar = document.querySelector<HTMLDivElement>("#hotbar")!;
const nerveFill = document.querySelector<HTMLElement>("#nerveFill")!;
const batteryFill = document.querySelector<HTMLElement>("#batteryFill")!;
const healthFill = document.querySelector<HTMLElement>("#healthFill")!;
const mpFill = document.querySelector<HTMLElement>("#mpFill")!;
const messageBox = document.querySelector<HTMLDivElement>("#message")!;
const winPanel = document.querySelector<HTMLDivElement>("#winPanel")!;
const restartButton = document.querySelector<HTMLButtonElement>("#restartButton")!;

const voiceButton = document.createElement("button");
voiceButton.id = "voiceButton";
voiceButton.className = "voice-button";
voiceButton.textContent = "Start voice";
hud.appendChild(voiceButton);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(74, window.innerWidth / window.innerHeight, 0.08, 180);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.8));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.86;

const listener = new THREE.AudioListener();
camera.add(listener);

const yawRoot = new THREE.Object3D();
const pitchRoot = new THREE.Object3D();
yawRoot.add(pitchRoot);
pitchRoot.add(camera);
scene.add(yawRoot);

const flashlight = new THREE.SpotLight(0xfff2cd, 24, 36, Math.PI / 6.5, 0.48, 1.1);
const flashlightTarget = new THREE.Object3D();
flashlight.position.set(0.18, -0.12, 0.05);
flashlightTarget.position.set(0, 0, -1);
flashlight.target = flashlightTarget;
camera.add(flashlight, flashlightTarget);

let socket: WebSocket | null = null;
let localId = "";
let joined = false;
let currentRoom = "skog";
let currentStage: StageName = "walmart";
let completed = new Set<string>();
let tasks: TaskDef[] = [];
let pickups: PickupDef[] = [];
let colliders: Collider[] = [];
let worldGroup = new THREE.Group();
let avatarGroup = new THREE.Group();
let monsterGroup = new THREE.Group();
let monsters: Monster[] = [];
let nearestTask: TaskDef | null = null;
let nearestPickup: PickupDef | null = null;
let lastMoveSent = 0;
let nerve = 100;
let battery = 100;
let health = 100;
let mp = 100;
let bandageCount = 0;
let downed = false;
let flashlightOn = true;
let horrorMode = false;
let scareCooldown = 0;
let attackCooldown = 0;
let canCount = 0;
let crouching = false;
let lastFootstep = 0;
let stepPhase = 0;
let stageStartedAt = 0;
let lastHintAt = 0;
let currentHintIndex = 0;
let nextHowlAt = 0;
let distractionPoint: THREE.Vector3 | null = null;
let distractionTimer = 0;
let messageTimer = 0;
let yaw = 0;
let pitch = 0;
let foodCount = 0;
const inventory = new Set<InventoryItem>(["flashlight"]);
const stageHints: Record<StageName, string[]> = {
  walmart: [
    "Et papir ved inngangen nevner tre ting dere trenger.",
    "Melkekjoleren har en datokode som passer et stromskap.",
    "Nar strommen er pa, sjekk kasseomradet og sikkerhetsrommet."
  ],
  forest: [
    "Kartet ved skiltet peker mot refleksene i skogen.",
    "Steiner og radio henger sammen. Lytt etter lyset, ikke stemmen.",
    "Rasjoner og tau trengs for a komme videre."
  ],
  gas: [
    "Kiosken og pumpeomradet ma ryddes i riktig rekkefolge.",
    "Generatoren trenger mer enn bare en sikring.",
    "Kvitteringer og blinkende pumper peker mot tunnelen."
  ],
  bunker: [
    "Stromskapene ma aktiveres for monitoren.",
    "Monitoren gir trykket doren trenger.",
    "Forseglingspanelet er siste steg."
  ]
};

const keys = new Set<string>();
const avatars = new Map<string, THREE.Group>();
const players = new Map<string, PlayerNet>();
const remoteStepState = new Map<string, { x: number; z: number; last: number; phase: number }>();
const clock = new THREE.Clock();
const flickerLights: FlickerLight[] = [];
let audioContext: AudioContext | null = null;
let ambientGain: GainNode | null = null;
let heartbeatOsc: OscillatorNode | null = null;
let heartbeatGain: GainNode | null = null;
let localVoiceStream: MediaStream | null = null;
let pushToTalkHeld = false;
const voicePeers = new Map<string, RTCPeerConnection>();
const voiceAudios = new Map<string, HTMLAudioElement>();

scene.add(worldGroup, avatarGroup, monsterGroup);
loadStage("walmart");
animate();

function mat(color: number, roughness = 0.9, metalness = 0.02): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, envMapIntensity: 0.35 });
}

function texture(key: string, base: number, accent: number, repeat: [number, number], pattern: "noise" | "tile" | "stripe" | "grain"): THREE.CanvasTexture {
  const size = 128;
  const canvasTexture = document.createElement("canvas");
  canvasTexture.width = size;
  canvasTexture.height = size;
  const ctx = canvasTexture.getContext("2d")!;
  ctx.fillStyle = `#${base.toString(16).padStart(6, "0")}`;
  ctx.fillRect(0, 0, size, size);
  ctx.globalAlpha = 0.26;

  for (let i = 0; i < 900; i += 1) {
    const v = seeded(i + key.length * 13);
    const x = Math.floor(seeded(i + 20) * size);
    const y = Math.floor(seeded(i + 60) * size);
    const shade = Math.floor(32 + v * 90);
    ctx.fillStyle = `rgba(${shade},${shade},${shade},0.12)`;
    ctx.fillRect(x, y, 1 + Math.floor(v * 2), 1 + Math.floor(v * 2));
  }

  ctx.globalAlpha = 0.34;
  ctx.strokeStyle = `#${accent.toString(16).padStart(6, "0")}`;
  ctx.lineWidth = 2;
  if (pattern === "tile") {
    for (let x = 0; x <= size; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, size);
      ctx.stroke();
    }
    for (let y = 0; y <= size; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
    }
  }
  if (pattern === "stripe") {
    for (let y = -size; y < size * 2; y += 28) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y + 54);
      ctx.stroke();
    }
  }
  if (pattern === "grain") {
    for (let y = 5; y < size; y += 13) {
      ctx.beginPath();
      ctx.moveTo(0, y + Math.sin(y) * 2);
      ctx.bezierCurveTo(30, y + 8, 74, y - 7, size, y + 3);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvasTexture);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);
  return tex;
}

function texturedMat(
  key: string,
  base: number,
  accent: number,
  repeat: [number, number],
  pattern: "noise" | "tile" | "stripe" | "grain",
  roughness = 0.88,
  metalness = 0.02
): THREE.MeshStandardMaterial {
  const tex = texture(key, base, accent, repeat, pattern);
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex,
    roughness,
    metalness,
    envMapIntensity: 0.42
  });
}

function emissiveMat(color: number, intensity = 1): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: intensity,
    roughness: 0.45
  });
}

function addBox(
  group: THREE.Group,
  name: string,
  position: [number, number, number],
  size: [number, number, number],
  color: number,
  collider = true,
  material?: THREE.Material
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), material || mat(color));
  mesh.name = name;
  mesh.position.set(position[0], position[1], position[2]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  if (collider) {
    colliders.push({
      minX: position[0] - size[0] / 2,
      maxX: position[0] + size[0] / 2,
      minZ: position[2] - size[2] / 2,
      maxZ: position[2] + size[2] / 2
    });
  }
  return mesh;
}

function addFloor(group: THREE.Group, width: number, depth: number, color: number, material?: THREE.Material): void {
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), material || mat(color));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);
}

function addBoundary(group: THREE.Group, width: number, depth: number, height: number, color: number, material?: THREE.Material): void {
  addBox(group, "north wall", [0, height / 2, -depth / 2], [width, height, 1], color, true, material);
  addBox(group, "south wall", [0, height / 2, depth / 2], [width, height, 1], color, true, material);
  addBox(group, "west wall", [-width / 2, height / 2, 0], [1, height, depth], color, true, material);
  addBox(group, "east wall", [width / 2, height / 2, 0], [1, height, depth], color, true, material);
}

function addTaskObject(
  group: THREE.Group,
  id: string,
  label: string,
  done: string,
  position: [number, number, number],
  color: number,
  requires: string[] = [],
  clue = "",
  reward?: InventoryItem
): void {
  const core = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 0.8), emissiveMat(color, 0.35));
  core.position.set(position[0], position[1], position[2]);
  core.name = id;
  core.castShadow = true;
  group.add(core);

  const glow = new THREE.PointLight(color, 1.8, 8);
  glow.position.set(position[0], position[1] + 0.6, position[2]);
  group.add(glow);

  tasks.push({
    id,
    label,
    done,
    position: new THREE.Vector3(position[0], position[1], position[2]),
    radius: 4.0,
    requires,
    clue,
    reward
  });
}

function addCheckout(group: THREE.Group, x: number, z: number): void {
  addBox(group, "checkout counter", [x, 0.45, z], [4.2, 0.9, 1.1], 0x35322e, true, texturedMat(`checkout-${x}`, 0x35322e, 0x5d554d, [2, 1], "grain"));
  addBox(group, "register", [x + 1.25, 1.2, z], [0.75, 0.45, 0.55], 0x15191b, false);
}

function addProduct(group: THREE.Group, x: number, y: number, z: number, color: number, seed: number): void {
  const w = 0.22 + seeded(seed + 1) * 0.18;
  const h = 0.28 + seeded(seed + 2) * 0.34;
  const d = 0.18 + seeded(seed + 3) * 0.16;
  const product = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, 0.78));
  product.position.set(x, y + h / 2, z);
  product.rotation.y = (seeded(seed + 4) - 0.5) * 0.15;
  product.castShadow = true;
  product.receiveShadow = true;
  group.add(product);

  if (seeded(seed + 5) > 0.42) {
    const label = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.72, h * 0.32), emissiveMat(0xf2e8d0, 0.08));
    label.position.set(x, y + h * 0.58, z + d / 2 + 0.004);
    label.rotation.y = product.rotation.y;
    group.add(label);
  }
}

function addRetailShelf(group: THREE.Group, x: number, z: number, length: number, rotY: number, seed: number, broken = false): void {
  const shelfGroup = new THREE.Group();
  shelfGroup.position.set(x, 0, z);
  shelfGroup.rotation.y = rotY;
  group.add(shelfGroup);

  const metal = mat(0x4d5558, 0.52, 0.18);
  const board = texturedMat(`retail-board-${seed}`, broken ? 0x3b342d : 0x60594d, 0x8f8168, [5, 1], "grain", 0.76);
  const pegboard = texturedMat(`retail-backing-${seed}`, broken ? 0x302b25 : 0x4e4a40, 0x8a7d65, [7, 3], "tile", 0.84);
  const priceMat = emissiveMat(0xffe9a8, 0.12);
  const shelfDepth = 1.15;
  const levels = [0.45, 1.02, 1.58, 2.14];

  for (const sx of [-length / 2, 0, length / 2]) {
    addBox(shelfGroup, "shelf upright", [sx, 1.25, -shelfDepth / 2], [0.08, 2.45, 0.08], 0x4d5558, false, metal);
    addBox(shelfGroup, "shelf upright", [sx, 1.25, shelfDepth / 2], [0.08, 2.45, 0.08], 0x4d5558, false, metal);
  }
  addBox(shelfGroup, "solid shelf backing", [0, 1.32, 0], [length * 0.98, 2.22, 0.09], 0x4e4a40, false, pegboard);

  for (let level = 0; level < levels.length; level += 1) {
    const y = levels[level] + (broken && level === 2 ? -0.12 : 0);
    const shelf = addBox(shelfGroup, "retail shelf board", [0, y, 0], [length, 0.09, shelfDepth], 0x60594d, false, board);
    shelf.rotation.z = broken && level === 2 ? 0.045 : 0;
    addBox(shelfGroup, "price rail", [0, y + 0.08, shelfDepth / 2 + 0.04], [length * 0.94, 0.08, 0.035], 0xffe9a8, false, priceMat);

    const productCount = broken && level === 1 ? 4 : 10;
    for (let i = 0; i < productCount; i += 1) {
      if (broken && seeded(seed + level * 20 + i) > 0.72) continue;
      const px = -length / 2 + 0.55 + i * ((length - 1.1) / 9) + (seeded(seed + i) - 0.5) * 0.16;
      const side = seeded(seed + level * 44 + i) > 0.5 ? 1 : -1;
      const pz = side * (0.18 + seeded(seed + level * 40 + i) * 0.28);
      const colors = [0xa63d40, 0xd6a842, 0x567c8d, 0x5f8f56, 0xb86443, 0x7486a5, 0xd9d2bd];
      addProduct(shelfGroup, px, y + 0.04, pz, colors[(seed + level + i) % colors.length], seed + level * 31 + i);
    }
  }

  addBox(shelfGroup, "shelf collision", [0, 1.05, 0], [length, 2.1, shelfDepth], 0x000000, false, new THREE.MeshBasicMaterial({ visible: false }));
  const cos = Math.abs(Math.cos(rotY));
  const sin = Math.abs(Math.sin(rotY));
  const halfX = (length * cos + shelfDepth * sin) / 2;
  const halfZ = (length * sin + shelfDepth * cos) / 2;
  colliders.push({ minX: x - halfX, maxX: x + halfX, minZ: z - halfZ, maxZ: z + halfZ });
  if (broken) {
    addBox(shelfGroup, "fallen product tray", [length * 0.18, 0.15, 0.82], [length * 0.35, 0.08, 0.8], 0x4a3d32, false, board).rotation.z = -0.18;
  }
}

function addSign(group: THREE.Group, text: string, position: [number, number, number], size: [number, number], color: number, bg: number, rotY = 0): void {
  const canvasSign = document.createElement("canvas");
  canvasSign.width = 512;
  canvasSign.height = 192;
  const ctx = canvasSign.getContext("2d")!;
  ctx.fillStyle = `#${bg.toString(16).padStart(6, "0")}`;
  ctx.fillRect(0, 0, canvasSign.width, canvasSign.height);
  ctx.strokeStyle = "rgba(255,255,255,0.16)";
  ctx.lineWidth = 10;
  ctx.strokeRect(9, 9, canvasSign.width - 18, canvasSign.height - 18);
  ctx.fillStyle = `#${color.toString(16).padStart(6, "0")}`;
  ctx.font = "900 58px Arial";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, canvasSign.width / 2, canvasSign.height / 2);
  const tex = new THREE.CanvasTexture(canvasSign);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size[0], size[1]), new THREE.MeshStandardMaterial({ map: tex, emissive: bg, emissiveIntensity: 0.08, roughness: 0.72 }));
  mesh.position.set(position[0], position[1], position[2]);
  mesh.rotation.y = rotY;
  group.add(mesh);
}

function addLightPanel(group: THREE.Group, position: [number, number, number], size: [number, number], color: number, intensity: number, flicker = true): void {
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(size[0], size[1]), emissiveMat(color, 0.85));
  panel.position.set(position[0], position[1], position[2]);
  panel.rotation.x = Math.PI / 2;
  group.add(panel);
  const light = new THREE.PointLight(color, intensity, 30, 1.35);
  light.position.set(position[0], position[1] - 1.25, position[2]);
  if (flicker) flickerLights.push({ light, panel, base: intensity, broken: true, seed: position[0] * 17 + position[2] * 31 });
  group.add(light);
}

function addDebris(group: THREE.Group, count: number, bounds: [number, number, number, number], palette: number[]): void {
  for (let i = 0; i < count; i += 1) {
    const x = bounds[0] + seeded(i + palette.length) * (bounds[1] - bounds[0]);
    const z = bounds[2] + seeded(i + 71) * (bounds[3] - bounds[2]);
    const sx = 0.25 + seeded(i + 11) * 0.75;
    const sz = 0.18 + seeded(i + 22) * 0.62;
    const item = new THREE.Mesh(new THREE.BoxGeometry(sx, 0.035, sz), mat(palette[i % palette.length], 0.95));
    item.position.set(x, 0.04, z);
    item.rotation.y = seeded(i + 90) * Math.PI;
    item.receiveShadow = true;
    group.add(item);
  }
}

function addPuddle(group: THREE.Group, x: number, z: number, sx: number, sz: number): void {
  const puddle = new THREE.Mesh(
    new THREE.CircleGeometry(1, 32),
    new THREE.MeshStandardMaterial({ color: 0x0b1113, roughness: 0.18, metalness: 0.05, transparent: true, opacity: 0.64 })
  );
  puddle.position.set(x, 0.025, z);
  puddle.rotation.x = -Math.PI / 2;
  puddle.scale.set(sx, sz, 1);
  puddle.receiveShadow = true;
  group.add(puddle);
}

function addDoor(group: THREE.Group, label: string, position: [number, number, number], rotY = 0, open = true): void {
  const frameMat = texturedMat(`${label}-frame`, 0x1d2021, 0x555d5f, [1, 2], "grain", 0.65, 0.05);
  addBox(group, `${label} frame top`, [position[0], position[1] + 1.9, position[2]], [3.1, 0.25, 0.3], 0x1d2021, false, frameMat).rotation.y = rotY;
  addBox(group, `${label} frame left`, [position[0] - Math.cos(rotY) * 1.45, position[1] + 0.8, position[2] + Math.sin(rotY) * 1.45], [0.22, 2.4, 0.32], 0x1d2021, false, frameMat).rotation.y = rotY;
  addBox(group, `${label} frame right`, [position[0] + Math.cos(rotY) * 1.45, position[1] + 0.8, position[2] - Math.sin(rotY) * 1.45], [0.22, 2.4, 0.32], 0x1d2021, false, frameMat).rotation.y = rotY;
  const door = addBox(group, `${label} door`, [position[0] + (open ? Math.sin(rotY) * 0.72 : 0), position[1] + 0.8, position[2] + (open ? Math.cos(rotY) * 0.72 : 0)], [1.35, 2.25, 0.18], 0x34251d, false, texturedMat(`${label}-door`, 0x34251d, 0x6a4b38, [1, 2], "grain"));
  door.rotation.y = rotY + (open ? Math.PI / 5 : 0);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 10), emissiveMat(0xd8b46a, 0.2));
  knob.position.set(position[0] + Math.cos(rotY) * 0.45, position[1] + 0.85, position[2] - Math.sin(rotY) * 0.45);
  group.add(knob);
}

function addCeilingPanel(group: THREE.Group, x: number, z: number, sx: number, sz: number, broken = false): void {
  const panel = new THREE.Mesh(new THREE.BoxGeometry(sx, 0.12, sz), texturedMat(`ceiling-${x}-${z}`, broken ? 0x171819 : 0x2b2d2e, broken ? 0x4a342c : 0x55595a, [2, 1], "tile", 0.92));
  panel.position.set(x, 5.85 + (broken ? seeded(x + z) * 0.28 : 0), z);
  panel.rotation.z = broken ? (seeded(x) - 0.5) * 0.18 : 0;
  panel.rotation.x = broken ? (seeded(z) - 0.5) * 0.12 : 0;
  panel.receiveShadow = true;
  group.add(panel);
}

function addHangingSign(group: THREE.Group, text: string, x: number, z: number, color: number, bg: number): void {
  addBox(group, `${text} cable a`, [x - 1.1, 5.25, z], [0.035, 1.1, 0.035], 0x111111, false);
  addBox(group, `${text} cable b`, [x + 1.1, 5.25, z], [0.035, 1.1, 0.035], 0x111111, false);
  addSign(group, text, [x, 4.6, z], [3.8, 1.25], color, bg);
}

function addPickup(group: THREE.Group, id: string, label: string, item: InventoryItem, position: [number, number, number], color: number, amount = 1): void {
  const geometry =
    item === "can" ? new THREE.CylinderGeometry(0.22, 0.22, 0.62, 12) :
    item === "weapon" ? new THREE.BoxGeometry(1.15, 0.18, 0.18) :
    new THREE.BoxGeometry(0.55, 0.22, 0.38);
  const mesh = new THREE.Mesh(geometry, item === "weapon" ? mat(color, 0.42, 0.25) : emissiveMat(color, 0.12));
  mesh.position.set(position[0], position[1], position[2]);
  mesh.rotation.y = seeded(id.length) * Math.PI;
  mesh.castShadow = true;
  group.add(mesh);
  pickups.push({
    id,
    label,
    position: new THREE.Vector3(position[0], position[1], position[2]),
    radius: 2.4,
    item,
    amount,
    mesh
  });
}

function addCombatPickups(group: THREE.Group, stage: StageName): void {
  const configs: Record<StageName, Array<[string, string, InventoryItem, [number, number, number], number, number]>> = {
    walmart: [
      ["bat", "Plukk opp brekkjern", "weapon", [-20, 1.0, 18], 0xb8c0c2, 1],
      ["can-a", "Plukk opp metallkanne", "can", [-6, 0.55, 11], 0x8f979c, 1],
      ["bandage-a", "Ta bandasje", "bandage" as InventoryItem, [28, 1.0, 8], 0xe6f0e8, 2]
    ],
    forest: [
      ["axe", "Plukk opp rusten oeks", "weapon", [-16, 1.0, -29], 0xa8b1ac, 1],
      ["can-b", "Plukk opp tom kanne", "can", [8, 0.55, 18], 0x8f979c, 2],
      ["bandage-b", "Ta forstehjelpspakke", "bandage" as InventoryItem, [-24, 1.0, 26], 0xe6f0e8, 1]
    ],
    gas: [
      ["pipe", "Plukk opp metallror", "weapon", [18, 1.0, 24], 0xb8c0c2, 1],
      ["can-c", "Plukk opp metallkanne", "can", [-12, 0.55, 13], 0x8f979c, 3],
      ["bandage-c", "Ta bandasjer fra kiosken", "bandage" as InventoryItem, [-34, 1.0, 8], 0xe6f0e8, 2]
    ],
    bunker: [
      ["crowbar", "Plukk opp tungt brekkjern", "weapon", [-10, 1.0, 14], 0xb8c0c2, 1],
      ["can-d", "Plukk opp metallkanne", "can", [11, 0.55, 12], 0x8f979c, 1],
      ["bandage-d", "Ta nodbandasje", "bandage" as InventoryItem, [17, 1.0, -8], 0xe6f0e8, 1]
    ]
  };
  for (const cfg of configs[stage]) addPickup(group, ...cfg);
}

function addTree(group: THREE.Group, x: number, z: number, scale: number): void {
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18 * scale, 0.28 * scale, 2.2 * scale, 7), mat(0x3f3026));
  trunk.position.set(x, 1.1 * scale, z);
  const crown = new THREE.Mesh(new THREE.ConeGeometry(1.15 * scale, 3.5 * scale, 8), mat(0x102216));
  crown.position.set(x, 3.2 * scale, z);
  trunk.castShadow = crown.castShadow = true;
  group.add(trunk, crown);
  colliders.push({ minX: x - 0.55 * scale, maxX: x + 0.55 * scale, minZ: z - 0.55 * scale, maxZ: z + 0.55 * scale });
}

function seeded(index: number): number {
  return Math.abs(Math.sin(index * 999.17) * 10000) % 1;
}

function loadStage(stage: StageName): void {
  currentStage = stage;
  completed = new Set();
  tasks = [];
  pickups = [];
  colliders = [];
  monsters = [];
  monsterGroup.clear();
  flickerLights.length = 0;
  scene.remove(worldGroup);
  worldGroup = new THREE.Group();
  scene.add(worldGroup);
  scene.background = new THREE.Color(0x050607);
  scene.fog = new THREE.FogExp2(0x050607, 0.035);

  const spawn = SPAWNS[stage];
  yawRoot.position.copy(spawn);
  yaw = 0;
  pitch = 0;
  yawRoot.rotation.y = yaw;
  pitchRoot.rotation.x = pitch;
  stageLabel.textContent = STAGE_TITLES[stage];
  nerve = Math.max(55, nerve);
  battery = Math.max(35, battery);
  winPanel.classList.add("hidden");

  if (stage === "walmart") buildWalmart(worldGroup);
  if (stage === "forest") buildForest(worldGroup);
  if (stage === "gas") buildGas(worldGroup);
  if (stage === "bunker") buildBunker(worldGroup);

  addCombatPickups(worldGroup, stage);
  createMonsters(stage);
  renderTasks();
  renderInventory();
  stageStartedAt = performance.now();
  lastHintAt = stageStartedAt;
  currentHintIndex = 0;
  nextHowlAt = stageStartedAt + 6500 + seeded(stage.length) * 4500;
  showMessage(`${STAGE_TITLES[stage]}: hold sammen og los oppgavene.`);
}

function buildWalmart(group: THREE.Group): void {
  scene.fog = new THREE.FogExp2(0x090b0c, 0.024);
  addFloor(group, 74, 58, 0x202225, texturedMat("walmart-floor", 0x232426, 0x3a3c3f, [18, 14], "tile", 0.82));
  addBoundary(group, 74, 58, 6, 0x2f3438, texturedMat("walmart-wall", 0x2e3438, 0x495057, [10, 2], "noise"));
  addBox(group, "loading door", [0, 2.1, -28.42], [6, 4.2, 0.3], 0x161819, false, texturedMat("metal-door", 0x111719, 0x3e494d, [3, 2], "stripe", 0.58, 0.08));
  addSign(group, "SAVE MORE", [0, 4.1, 28.2], [10, 3], 0xfff3ca, 0x243a6b, Math.PI);
  for (let x = -30; x <= 30; x += 10) {
    for (let z = -23; z <= 23; z += 8) addCeilingPanel(group, x, z, 8.5, 6.5, seeded(x + z) > 0.55);
  }
  addHangingSign(group, "PHARMACY", 24, 5, 0xd9f9ff, 0x244a58);
  addHangingSign(group, "FREEZER", -24, 6, 0xd9f9ff, 0x263b52);
  addHangingSign(group, "EXIT", 0, -20, 0xffe8bc, 0x6a1919);
  addHangingSign(group, "SECURITY", 28, -11, 0xffe8bc, 0x30242a);

  for (let row = 0; row < 6; row += 1) {
    const z = 17 - row * 6.6;
    addRetailShelf(group, -12, z, 13, 0, row * 17 + 3, row === 3);
    addRetailShelf(group, 12, z, 13, 0, row * 19 + 11, row === 1 || row === 5);
  }
  addCheckout(group, -23, 20);
  addCheckout(group, -16.5, 20);
  addCheckout(group, 15, 20);
  addCheckout(group, 22, 20);
  addBox(group, "pharmacy back wall", [33, 1.9, 1], [0.45, 3.8, 12], 0x263538, true, texturedMat("pharmacy", 0x263538, 0x476166, [4, 3], "tile"));
  addBox(group, "pharmacy side wall", [29, 1.9, 7], [8, 3.8, 0.45], 0x263538, true, texturedMat("pharmacy-side", 0x263538, 0x476166, [4, 3], "tile"));
  addBox(group, "pharmacy side wall", [29, 1.9, -5], [8, 3.8, 0.45], 0x263538, true, texturedMat("pharmacy-side2", 0x263538, 0x476166, [4, 3], "tile"));
  addDoor(group, "pharmacy", [25.2, 0.25, 1], Math.PI / 2, true);
  addBox(group, "security room wall", [33, 1.9, -15], [0.45, 3.8, 9], 0x22272b, true, texturedMat("security-wall", 0x22272b, 0x4b5155, [3, 2], "tile"));
  addBox(group, "security room wall", [29, 1.9, -19.5], [8, 3.8, 0.45], 0x22272b, true, texturedMat("security-wall2", 0x22272b, 0x4b5155, [3, 2], "tile"));
  addBox(group, "security room wall", [29, 1.9, -10.5], [8, 3.8, 0.45], 0x22272b, true, texturedMat("security-wall3", 0x22272b, 0x4b5155, [3, 2], "tile"));
  addDoor(group, "security", [25.2, 0.25, -14], Math.PI / 2, true);
  addBox(group, "freezer aisle", [-29, 1.8, 1], [6, 3.6, 22], 0x202b31, false, texturedMat("freezers", 0x202b31, 0x78a5b5, [2, 6], "stripe", 0.35, 0.12));
  addBox(group, "collapsed beam", [-8, 3.4, -7], [13, 0.34, 0.38], 0x2a201a, false, texturedMat("collapsed-beam", 0x2a201a, 0x70513d, [4, 1], "grain")).rotation.z = -0.24;
  addBox(group, "fallen shelf", [6, 0.6, -10], [9, 1.1, 1], 0x3a3129, true, texturedMat("fallen-shelf", 0x3a3129, 0x7c5f45, [4, 1], "grain")).rotation.y = 0.28;
  addDebris(group, 115, [-34, 34, -25, 24], [0x71624d, 0x30424b, 0x6e2929, 0x3b4f35, 0x171819]);
  addPuddle(group, -4, 12, 2.7, 1.2);
  addPuddle(group, 25, -12, 1.8, 2.4);
  addTaskObject(group, "shopping-list", "Les handlelisten ved inngangen", "Handlelisten sier: melk, radio, sikring", [-25, 1.2, 22], 0xffd166, [], "Forste spor er en liste med tre ting.", "map");
  addTaskObject(group, "milk-code", "Finn datokoden pa melkekjoleren", "Koden 1978 er notert", [-31, 1.2, 8], 0x93b7ff, ["shopping-list"], "Datoen pa den eneste hele kartongen er koden.");
  addTaskObject(group, "breaker", "Bruk koden og skru pa nodstrom", "Nodstrom er pa", [-30, 1.2, -21], 0xffd166, ["milk-code"], "1978 apner skapet.", "fuse");
  addTaskObject(group, "manager-key", "Finn lasenokkelen ved kasse 3", "Lasenokkelen er funnet", [17, 1.1, 20], 0x8febba, ["breaker"], "Kun en kasse har blinkende register.", "key");
  addTaskObject(group, "food-cache", "Plukk med hermetikk fra apotekhyllen", "Mat lagt i inventory", [30, 1.1, 5], 0xd9f99d, ["shopping-list"], "Mat kan brukes med Q.", "food");
  addTaskObject(group, "security-room", "Deaktiver kameraene i sikkerhetsrommet", "Kameraene er nede", [29, 1.2, -14], 0x93b7ff, ["manager-key", "breaker"], "Nokkelen passer i sikkerhetsrommet.");
  addTaskObject(group, "walmart-exit", "Lukk opp vareutgangen til skogen", "Vareutgangen er apen", [0, 1.2, -26.5], 0xff5e5b, ["security-room", "food-cache"], "Ingen drar ut uten mat og avslatt alarm.");
  addLights(group, [
    [-24, 5.6, 18],
    [-8, 5.6, 9],
    [12, 5.6, -2],
    [28, 5.6, -17]
  ], 0xf2dfba);
  for (const pos of [[-21, 5.7, 2], [0, 5.7, 15], [20, 5.7, 9], [0, 5.7, -18]]) addLightPanel(group, pos as [number, number, number], [5.4, 0.42], 0xffefd0, 4.6);
  addLightPanel(group, [27, 5.7, -14], [3.2, 0.34], 0x8fb7ff, 5.2, false);
  addLightPanel(group, [-30, 5.7, 9], [3.6, 0.34], 0xd5f0ff, 4.9, false);
  addLightPanel(group, [-12, 4.8, 12], [3.8, 0.28], 0xffefd0, 4.4, false);
  addLightPanel(group, [12, 4.8, 12], [3.8, 0.28], 0xffefd0, 4.4, false);
}

function buildForest(group: THREE.Group): void {
  scene.fog = new THREE.FogExp2(0x07100c, 0.055);
  addFloor(group, 128, 128, 0x111810, texturedMat("forest-ground", 0x10190f, 0x26331c, [18, 18], "noise", 0.96));
  addBoundary(group, 128, 128, 2.8, 0x07100c);
  addBox(group, "mud path", [0, 0.018, 0], [7, 0.035, 118], 0x3d3425, false, texturedMat("mud-path", 0x3a2f21, 0x6a5637, [2, 28], "noise", 0.97));
  addBox(group, "fallen sign", [-24, 0.25, 26], [4.4, 0.5, 0.35], 0x6c5a38, false, texturedMat("fallen-sign", 0x6c5a38, 0xb4975d, [2, 1], "grain"));
  addBox(group, "radio tower", [25, 3.4, -7], [0.7, 6.8, 0.7], 0x333c42, true, texturedMat("radio-metal", 0x333c42, 0x718087, [1, 5], "stripe", 0.55, 0.16));
  addBox(group, "forest gate", [0, 1.5, -58], [8, 3, 0.5], 0x2e2e2e, false, texturedMat("forest-gate", 0x2e2e2e, 0x57514a, [4, 1], "grain"));
  addSign(group, "NO SIGNAL", [25, 5.1, -7.5], [4.6, 1.7], 0xffe2a0, 0x242b2f);

  for (let i = 0; i < 160; i += 1) {
    const x = (seeded(i) - 0.5) * 120;
    const z = (seeded(i + 42) - 0.5) * 120;
    if (Math.abs(x) < 5 || Math.hypot(x + 24, z - 26) < 7 || Math.hypot(x - 25, z + 7) < 7 || Math.hypot(x + 18, z + 31) < 7) continue;
    addTree(group, x, z, 0.75 + seeded(i + 9) * 0.75);
  }
  addPuddle(group, -6, 12, 2.2, 3.1);
  addPuddle(group, 10, -25, 3.5, 1.8);
  addDebris(group, 95, [-55, 55, -55, 55], [0x2a2118, 0x182817, 0x443522]);
  addTaskObject(group, "trail-map", "Finn rutekartet ved det veltede skiltet", "Rutekart funnet", [-24, 0.9, 26], 0xffd166, [], "Kartet viser: folg refleksene, ikke stemmen.", "map");
  addTaskObject(group, "rune-stones", "Trykk steinene i rekkefolgen pa kartet", "Steinene sluttet a hviske", [18, 1.0, 31], 0x93b7ff, ["trail-map"], "Rekkefolgen er nord, vest, sor.");
  addTaskObject(group, "radio", "Still inn radiosenderen pa 88.3", "Radiosenderen peker mot veien", [25, 1.2, -7], 0x93b7ff, ["rune-stones"], "Kartets refleks peker mot 88.3.", "radio");
  addTaskObject(group, "campsite-food", "Ta rasjoner fra den forlatte campen", "Mer mat lagt i inventory", [-18, 1.0, -31], 0xd9f99d, ["trail-map"], "Noen etterlot rasjoner.", "food");
  addTaskObject(group, "bridge-rope", "Fest tauet over ravinen", "Tauet holder", [0, 1.0, -43], 0xffd166, ["radio", "campsite-food"], "Du trenger radiosignal og mat for turen.");
  addTaskObject(group, "forest-gate", "Apne porten mot bensinstasjonene", "Porten er apen", [0, 1.2, -56], 0xff5e5b, ["bridge-rope"], "Porten apner bare nar tauet er festet.");
  addLights(group, [[0, 3, 46], [25, 4, -7], [18, 3, 31], [0, 3, -56]], 0xc7e8b6);
}

function buildGas(group: THREE.Group): void {
  scene.fog = new THREE.FogExp2(0x090908, 0.038);
  addFloor(group, 112, 86, 0x1d1d1a, texturedMat("gas-asphalt", 0x1c1c19, 0x3a362d, [20, 16], "noise", 0.93));
  addBoundary(group, 112, 86, 4, 0x171713);
  addBox(group, "north station", [-32, 1.7, 5], [15, 3.4, 12], 0x31373a, false, texturedMat("gas-north", 0x31373a, 0x5b686b, [4, 3], "tile"));
  addBox(group, "south station", [31, 1.7, -8], [16, 3.4, 11], 0x38312d, false, texturedMat("gas-south", 0x38312d, 0x6d5b51, [4, 3], "tile"));
  addBox(group, "tunnel door", [0, 1.7, -41.5], [7, 3.4, 0.5], 0x161819, false, texturedMat("tunnel-door", 0x15191a, 0x596369, [4, 2], "stripe", 0.48, 0.12));
  addDoor(group, "kiosk", [-24.5, 0.25, 11.1], 0, true);
  addDoor(group, "last-stop", [24.5, 0.25, -2.3], Math.PI, true);
  addSign(group, "24 GAS", [-32, 4.25, 11.2], [5.5, 2], 0xfff1b5, 0x7a2323);
  addSign(group, "LAST STOP", [31, 4.25, -2.2], [6, 2], 0xd9f9ff, 0x233b42, Math.PI);

  for (const x of [-24, -8, 10, 28]) {
    addBox(group, "pump", [x, 0.9, 13], [1, 1.8, 1], 0xb43030, true, texturedMat(`pump-${x}`, 0xb43030, 0xf2b057, [1, 2], "stripe", 0.55, 0.08));
    addBox(group, "pump canopy", [x, 3.4, 13], [6, 0.45, 3.2], 0xd7c997, false, mat(0xd7c997, 0.58));
  }

  addBox(group, "generator", [10, 0.8, 29], [2.8, 1.6, 1.4], 0x242a2b, true, texturedMat("generator-case", 0x242a2b, 0x556267, [2, 1], "noise", 0.5, 0.16));
  addPuddle(group, -14, 7, 3.2, 1.4);
  addPuddle(group, 22, 20, 2.4, 1.8);
  addDebris(group, 90, [-50, 50, -37, 35], [0x211d18, 0x5f4e37, 0x32383a, 0x7c2924]);
  addTaskObject(group, "fuse", "Finn sikringen i kiosken", "Sikringen er funnet", [-35, 1.2, 4], 0xffd166, [], "Kiosken har en sikring bak disken.", "fuse");
  addTaskObject(group, "fuel-can", "Finn dieselkanna bak pumpe 4", "Diesel lagt i inventory", [28, 1.2, 13], 0xd9f99d, ["fuse"], "Pumpe 4 lekker, men kanna er hel.", "fuel");
  addTaskObject(group, "generator", "Fyll og start generatoren", "Generatoren gar", [10, 1.2, 29], 0x8febba, ["fuse", "fuel-can"], "Sikring forst, diesel etterpa.");
  addTaskObject(group, "alarm", "Slukk alarmen ved pumpe 2", "Alarmen er stille", [-8, 1.2, 13], 0x93b7ff, ["generator"], "Blinkende rode lys viser riktig pumpe.");
  addTaskObject(group, "receipt-riddle", "Los kvitteringsgaten: 2-4-1", "Dorkoden er funnet", [34, 1.2, -8], 0xffd166, ["alarm"], "Tallet star pa kvitteringene i feil rekkefolge.");
  addTaskObject(group, "food-vending", "Knus automaten og ta mat", "Mat lagt i inventory", [-29, 1.2, 9], 0xd9f99d, ["generator"], "Automaten lyser nar generatoren gar.", "food");
  addTaskObject(group, "tunnel", "Apne vedlikeholdstunnelen", "Tunnelen er apen", [0, 1.2, -39.5], 0xff5e5b, ["receipt-riddle", "food-vending"], "Koden og mat trengs for siste etappe.");
  addLights(group, [[-32, 4.8, 5], [-8, 4.2, 13], [31, 4.8, -8], [0, 3.5, -39], [10, 3.8, 29]], 0xffe0ad);
  for (const pos of [[-24, 3.8, 13], [-8, 3.8, 13], [10, 3.8, 13], [28, 3.8, 13]]) addLightPanel(group, pos as [number, number, number], [4.7, 0.36], 0xffe0ad, 1.1);
}

function buildBunker(group: THREE.Group): void {
  scene.fog = new THREE.FogExp2(0x070909, 0.028);
  addFloor(group, 54, 58, 0x242627, texturedMat("bunker-floor", 0x242627, 0x4c5354, [12, 14], "tile", 0.72, 0.04));
  addBoundary(group, 54, 58, 4.5, 0x333637, texturedMat("bunker-wall", 0x333637, 0x596062, [8, 4], "noise", 0.76, 0.03));
  addBox(group, "safe core", [0, 1.8, -8], [12, 3.6, 10], 0x242728, true, texturedMat("safe-core", 0x242728, 0x5c6668, [4, 3], "tile", 0.64, 0.08));
  addBox(group, "bunker door", [0, 1.8, -27.5], [10, 3.6, 0.5], 0x171b1c, false, texturedMat("bunker-door", 0x171b1c, 0x646c70, [5, 2], "stripe", 0.45, 0.16));
  addSign(group, "SAFE ZONE", [0, 3.4, -27.15], [5.5, 1.6], 0x9fffd2, 0x17352d);
  addDebris(group, 45, [-24, 24, -24, 20], [0x3c4142, 0x222627, 0x60615a]);
  addTaskObject(group, "switch-left", "Aktiver venstre stromskap", "Venstre stromskap er aktivt", [-19, 1.2, 9], 0xffd166, [], "Venstre skap styrer oksygen.");
  addTaskObject(group, "switch-right", "Aktiver hoyre stromskap", "Hoyre stromskap er aktivt", [19, 1.2, -7], 0x93b7ff, [], "Hoyre skap styrer doren.");
  addTaskObject(group, "seal-code", "Finn forseglingskoden pa monitoren", "Forseglingskode funnet", [0, 1.2, 8], 0xd9f99d, ["switch-left", "switch-right"], "Monitoren viser 0-4-5 etter strom.", "sealCode");
  addTaskObject(group, "pressure-valve", "Juster trykkventilen til 45", "Trykket er stabilt", [-18, 1.2, -18], 0xffd166, ["seal-code"], "Koden sier hvilket trykk som holder.");
  addTaskObject(group, "seal-door", "Forsegl bunkerdoren", "Bunkerdoren er forseglet", [0, 1.2, -25.5], 0x8febba, ["pressure-valve"], "Forsegl doren for a vinne.");
  addLights(group, [[-19, 3, 9], [19, 3, -7], [0, 3.2, -25], [0, 3.1, 8]], 0xd5f0ff);
  for (const pos of [[-11, 3.9, 16], [11, 3.9, 16], [0, 3.9, -12]]) addLightPanel(group, pos as [number, number, number], [4.2, 0.32], 0xd5f0ff, 1.2);
}

function addLights(group: THREE.Group, positions: number[][], color: number): void {
  const ambient = new THREE.HemisphereLight(0xa7adb0, 0x050607, 0.64);
  group.add(ambient);
  for (let i = 0; i < positions.length; i += 1) {
    const pos = positions[i];
    const broken = i % 2 === 1;
    const light = new THREE.PointLight(color, broken ? 3.2 : 4.2, 30, 1.25);
    light.position.set(pos[0], pos[1] - 0.85, pos[2]);
    flickerLights.push({ light, base: light.intensity, broken, seed: pos[0] * 13 + pos[2] * 29 + i * 101 });
    group.add(light);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 10), emissiveMat(color, broken ? 0.55 : 0.9));
    bulb.position.copy(light.position);
    group.add(bulb);
  }
}

function createMonsterMesh(): THREE.Group {
  const monster = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CapsuleGeometry(horrorMode ? 0.72 : 0.52, horrorMode ? 3.2 : 2.4, 6, 14),
    new THREE.MeshStandardMaterial({ color: 0x020203, roughness: 1, transparent: true, opacity: horrorMode ? 0.94 : 0.86 })
  );
  body.position.y = horrorMode ? 1.95 : 1.55;
  const eye = new THREE.Mesh(new THREE.SphereGeometry(horrorMode ? 0.13 : 0.09, 10, 10), emissiveMat(0xff2222, horrorMode ? 3.5 : 1.4));
  eye.position.set(0.18, horrorMode ? 2.85 : 2.25, -0.4);
  const eye2 = eye.clone();
  eye2.position.x = -0.18;
  monster.add(body, eye, eye2);
  if (horrorMode) {
    for (let i = 0; i < 8; i += 1) {
      const limb = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.06, 2.4, 6), mat(0x050505, 1));
      limb.position.set((i % 2 === 0 ? -0.55 : 0.55) + (seeded(i) - 0.5) * 0.35, 1.1 + seeded(i + 3) * 1.4, -0.05 + seeded(i + 8) * 0.2);
      limb.rotation.z = (i % 2 === 0 ? 1 : -1) * (0.75 + seeded(i + 11) * 0.45);
      limb.rotation.x = seeded(i + 15) * 0.7;
      limb.castShadow = true;
      monster.add(limb);
    }
    const aura = new THREE.PointLight(0xff1a1a, 2.8, 9);
    aura.position.set(0, 2.2, 0);
    monster.add(aura);
  }
  return monster;
}

function createMonsters(stage: StageName): void {
  monsters = [];
  monsterGroup.clear();
  const counts: Record<StageName, number> = { walmart: horrorMode ? 2 : 1, forest: horrorMode ? 4 : 2, gas: horrorMode ? 3 : 2, bunker: horrorMode ? 2 : 1 };
  const offsets = [
    new THREE.Vector3(10, 0, -16),
    new THREE.Vector3(-24, 0, -26),
    new THREE.Vector3(30, 0, 8),
    new THREE.Vector3(-18, 0, 28)
  ];
  for (let i = 0; i < counts[stage]; i += 1) {
    const group = createMonsterMesh();
    const home = SPAWNS[stage].clone().add(offsets[i % offsets.length]);
    group.position.copy(home);
    monsterGroup.add(group);
    monsters.push({ group, target: SPAWNS[stage].clone(), home, health: horrorMode ? 3 : 2, stunned: 0, respawn: 0 });
  }
}

function renderTasks(): void {
  taskList.innerHTML = "";
  const elapsed = Math.floor((performance.now() - stageStartedAt) / 1000);
  const remaining = Math.max(0, (horrorMode ? 900 : 720) - elapsed);
  const timer = document.createElement("li");
  timer.textContent = `Tid igjen: ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")}`;
  taskList.appendChild(timer);
  const progress = document.createElement("li");
  progress.textContent = `Progresjon: ${completed.size}/${tasks.length}`;
  taskList.appendChild(progress);
  const hint = document.createElement("li");
  hint.textContent = currentHintIndex === 0 ? "Hint kommer hvis dere bruker for lang tid." : `Hint: ${stageHints[currentStage][currentHintIndex - 1]}`;
  taskList.appendChild(hint);
}

function renderPlayers(events: RoomEvent[] = []): void {
  playerList.innerHTML = "";
  for (const player of players.values()) {
    const row = document.createElement("div");
    row.className = "player";
    const swatch = document.createElement("span");
    swatch.className = "swatch";
    swatch.style.background = player.color;
    row.append(swatch, document.createTextNode(player.name + (player.id === localId ? " (deg)" : "")));
    playerList.appendChild(row);
  }

  eventLog.innerHTML = "";
  for (const event of events.slice(-5).reverse()) {
    const row = document.createElement("div");
    row.className = "event";
    row.textContent = event.text;
    eventLog.appendChild(row);
  }
}

function itemName(item: InventoryItem): string {
  return {
    flashlight: "Lommelykt",
    food: `Mat x${foodCount}`,
    key: "Lasenokkel",
    map: "Kart og spor",
    fuse: "Sikring",
    radio: "Radio",
    fuel: "Dieselkanne",
    sealCode: "Forseglingskode",
    weapon: "Vapen",
    can: `Metallkanne x${canCount}`,
    bandage: `Bandasje x${bandageCount}`
  }[item];
}

function renderInventory(): void {
  inventoryList.innerHTML = "";
  hotbar.innerHTML = "";
  const items = Array.from(inventory).filter((item) => !["map", "fuse", "fuel", "sealCode"].includes(item));
  if (!items.includes("food") && foodCount > 0) items.push("food");
  if (!items.includes("can") && canCount > 0) items.push("can");
  if (!items.includes("bandage") && bandageCount > 0) items.push("bandage");
  const usableItems = items.slice(0, 5);
  for (let i = 0; i < 5; i += 1) {
    const slot = document.createElement("div");
    slot.className = `slot${usableItems[i] ? "" : " empty"}`;
    slot.textContent = usableItems[i] ? itemName(usableItems[i]) : `${i + 1}`;
    hotbar.appendChild(slot);
  }
  for (const item of usableItems) {
    if (item === "food" && foodCount <= 0) continue;
    if (item === "can" && canCount <= 0) continue;
    if (item === "bandage" && bandageCount <= 0) continue;
    const row = document.createElement("div");
    row.className = "inventory-item";
    row.textContent = itemName(item);
    inventoryList.appendChild(row);
  }
}

function hasHotbarSpace(item: InventoryItem): boolean {
  if (inventory.has(item) || item === "food" || item === "can" || item === "bandage") return true;
  const visible = Array.from(inventory).filter((entry) => !["map", "fuse", "fuel", "sealCode"].includes(entry));
  return visible.length < 5;
}

function applyTaskReward(task: TaskDef): void {
  if (!task.reward) return;
  if (task.reward === "food") {
    foodCount += horrorMode ? 1 : 2;
    inventory.add("food");
  } else {
    inventory.add(task.reward);
  }
  renderInventory();
}

function collectPickup(pickup: PickupDef): void {
  if (!hasHotbarSpace(pickup.item)) {
    showMessage("Inventory er fullt. Du har bare 5 slots.");
    return;
  }
  if (pickup.item === "can") {
    canCount += pickup.amount || 1;
    inventory.add("can");
  } else if (pickup.item === "bandage") {
    bandageCount += pickup.amount || 1;
    inventory.add("bandage");
  } else {
    inventory.add(pickup.item);
  }
  worldGroup.remove(pickup.mesh);
  pickups = pickups.filter((p) => p.id !== pickup.id);
  playSting(520, 0.08, 0.1);
  showMessage(pickup.label);
  renderInventory();
}

function eatFood(): void {
  if (foodCount <= 0) {
    showMessage("Du har ikke mat i inventory.");
    return;
  }
  foodCount -= 1;
  if (foodCount <= 0) inventory.delete("food");
  nerve = Math.min(100, nerve + 24);
  playSting(180, 0.07, 0.08);
  showMessage("Du spiste litt mat og fikk nervene under kontroll.");
  renderInventory();
}

function useBandage(): void {
  if (bandageCount <= 0) {
    showMessage("Du har ingen bandasje.");
    return;
  }
  bandageCount -= 1;
  if (bandageCount <= 0) inventory.delete("bandage");
  health = Math.min(100, health + 42);
  downed = false;
  playSting(260, 0.08, 0.09);
  showMessage("Du bandasjerte deg selv.");
  renderInventory();
}

function reviveNearby(): void {
  if (mp < 25) {
    showMessage("Du har for lite MP til revive.");
    return;
  }
  const nearDowned = Array.from(players.values()).find((p) => p.id !== localId && p.downed && p.stage === currentStage && new THREE.Vector3(p.x, p.y, p.z).distanceTo(yawRoot.position) < 3.2);
  if (!nearDowned) return;
  mp -= 25;
  socket?.send(JSON.stringify({ type: "revive", target: nearDowned.id }));
  playSting(310, 0.16, 0.14);
  showMessage(`Du reviver ${nearDowned.name}.`);
}

function startAudio(): void {
  if (audioContext) {
    if (audioContext.state === "suspended") audioContext.resume();
    return;
  }
  audioContext = new AudioContext();
  ambientGain = audioContext.createGain();
  ambientGain.gain.value = 0.045;
  ambientGain.connect(audioContext.destination);

  const lowDrone = audioContext.createOscillator();
  lowDrone.type = "sawtooth";
  lowDrone.frequency.value = horrorMode ? 39 : 48;
  const filter = audioContext.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 180;
  lowDrone.connect(filter);
  filter.connect(ambientGain);
  lowDrone.start();

  const noiseBuffer = audioContext.createBuffer(1, audioContext.sampleRate * 2, audioContext.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = (Math.random() * 2 - 1) * 0.2;
  const noise = audioContext.createBufferSource();
  noise.buffer = noiseBuffer;
  noise.loop = true;
  const noiseFilter = audioContext.createBiquadFilter();
  noiseFilter.type = "bandpass";
  noiseFilter.frequency.value = horrorMode ? 730 : 520;
  const noiseGain = audioContext.createGain();
  noiseGain.gain.value = horrorMode ? 0.035 : 0.018;
  noise.connect(noiseFilter);
  noiseFilter.connect(noiseGain);
  noiseGain.connect(audioContext.destination);
  noise.start();

  heartbeatOsc = audioContext.createOscillator();
  heartbeatOsc.type = "sine";
  heartbeatOsc.frequency.value = 62;
  heartbeatGain = audioContext.createGain();
  heartbeatGain.gain.value = 0;
  heartbeatOsc.connect(heartbeatGain);
  heartbeatGain.connect(audioContext.destination);
  heartbeatOsc.start();
}

function playSting(freq: number, duration: number, volume: number): void {
  if (!audioContext) return;
  const osc = audioContext.createOscillator();
  const gain = audioContext.createGain();
  osc.type = "triangle";
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(volume, audioContext.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audioContext.currentTime + duration);
  osc.connect(gain);
  gain.connect(audioContext.destination);
  osc.start();
  osc.stop(audioContext.currentTime + duration);
}

function updateAudio(): void {
  if (!audioContext || !ambientGain || !heartbeatGain) return;
  const danger = THREE.MathUtils.clamp((100 - nerve) / 100, 0, 1);
  ambientGain.gain.setTargetAtTime((horrorMode ? 0.075 : 0.045) + danger * 0.04, audioContext.currentTime, 0.25);
  heartbeatGain.gain.setTargetAtTime(danger > 0.35 ? danger * 0.09 : 0, audioContext.currentTime, 0.08);
  if (heartbeatOsc) heartbeatOsc.frequency.setTargetAtTime(58 + danger * 42, audioContext.currentTime, 0.12);
}

function updateVoiceVolumes(): void {
  for (const [id, audio] of voiceAudios) {
    const player = players.get(id);
    if (!player) {
      audio.volume = 0;
      continue;
    }
    const distance = Math.hypot(player.x - yawRoot.position.x, player.z - yawRoot.position.z);
    audio.volume = THREE.MathUtils.clamp((24 - distance) / 24, 0, 1);
  }
}

async function startVoiceChat(): Promise<void> {
  if (!socket || !localId || localVoiceStream) return;
  try {
    localVoiceStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
    setPushToTalk(false);
    voiceButton.textContent = "PTT ready";
    for (const player of players.values()) {
      if (player.id !== localId) await ensureVoicePeer(player.id, true);
    }
  } catch {
    showMessage("Mikrofon ble ikke aktivert.");
  }
}

function setPushToTalk(enabled: boolean): void {
  pushToTalkHeld = enabled;
  localVoiceStream?.getAudioTracks().forEach((track) => {
    track.enabled = enabled;
  });
  if (localVoiceStream) voiceButton.textContent = enabled ? "Talking" : "Hold V";
}

async function ensureVoicePeer(id: string, initiator: boolean): Promise<RTCPeerConnection> {
  let peer = voicePeers.get(id);
  if (peer) return peer;
  peer = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
  voicePeers.set(id, peer);
  localVoiceStream?.getTracks().forEach((track) => peer?.addTrack(track, localVoiceStream!));
  peer.onicecandidate = (event) => {
    if (event.candidate) socket?.send(JSON.stringify({ type: "voice-signal", target: id, data: { candidate: event.candidate } }));
  };
  peer.ontrack = (event) => {
    let audio = voiceAudios.get(id);
    if (!audio) {
      audio = new Audio();
      audio.autoplay = true;
      audio.playsInline = true;
      voiceAudios.set(id, audio);
    }
    audio.srcObject = event.streams[0];
  };
  if (initiator) {
    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);
    socket?.send(JSON.stringify({ type: "voice-signal", target: id, data: { description: peer.localDescription } }));
  }
  return peer;
}

async function handleVoiceSignal(from: string, data: { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }): Promise<void> {
  if (!localVoiceStream) return;
  const peer = await ensureVoicePeer(from, false);
  if (data.description) {
    await peer.setRemoteDescription(data.description);
    if (data.description.type === "offer") {
      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);
      socket?.send(JSON.stringify({ type: "voice-signal", target: from, data: { description: peer.localDescription } }));
    }
  }
  if (data.candidate) await peer.addIceCandidate(data.candidate);
}

function playFootstep(volume: number, pitchValue: number): void {
  if (!audioContext) return;
  const osc = audioContext.createOscillator();
  const gain = audioContext.createGain();
  const filter = audioContext.createBiquadFilter();
  const noiseBuffer = audioContext.createBuffer(1, Math.floor(audioContext.sampleRate * 0.08), audioContext.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
  const noise = audioContext.createBufferSource();
  noise.buffer = noiseBuffer;
  osc.type = "triangle";
  osc.frequency.value = pitchValue;
  filter.type = "lowpass";
  filter.frequency.value = 520;
  gain.gain.setValueAtTime(volume, audioContext.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audioContext.currentTime + 0.13);
  osc.connect(filter);
  noise.connect(filter);
  filter.connect(gain);
  gain.connect(audioContext.destination);
  osc.start();
  noise.start();
  osc.stop(audioContext.currentTime + 0.13);
  noise.stop(audioContext.currentTime + 0.08);
}

function playHowl(): void {
  if (!audioContext) return;
  const osc = audioContext.createOscillator();
  const gain = audioContext.createGain();
  const filter = audioContext.createBiquadFilter();
  osc.type = "sawtooth";
  osc.frequency.setValueAtTime(horrorMode ? 96 : 132, audioContext.currentTime);
  osc.frequency.exponentialRampToValueAtTime(horrorMode ? 34 : 52, audioContext.currentTime + 1.2);
  filter.type = "bandpass";
  filter.frequency.value = horrorMode ? 380 : 520;
  gain.gain.setValueAtTime(horrorMode ? 0.32 : 0.22, audioContext.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audioContext.currentTime + 1.45);
  osc.connect(filter);
  filter.connect(gain);
  gain.connect(audioContext.destination);
  osc.start();
  osc.stop(audioContext.currentTime + 1.45);
}

function showMessage(text: string): void {
  messageBox.textContent = text;
  messageBox.classList.remove("hidden");
  messageTimer = 3.8;
}

function requirementsMet(task: TaskDef): boolean {
  return (task.requires || []).every((id) => completed.has(id));
}

function completeTask(task: TaskDef): void {
  if (!socket || completed.has(task.id) || !requirementsMet(task)) return;
  completed.add(task.id);
  applyTaskReward(task);
  showMessage("Dere fant noe nytt. Progresjonen er oppdatert.");
  playSting(420, 0.12, 0.16);
  socket.send(JSON.stringify({ type: "task", stage: currentStage, taskId: task.id, label: "progresjon oppdatert" }));
  renderTasks();
}

function connect(): void {
  currentRoom = roomInput.value.trim() || "skog";
  horrorMode = horrorModeInput.checked;
  inventory.clear();
  inventory.add("flashlight");
  health = 100;
  mp = 100;
  downed = false;
  canCount = 0;
  bandageCount = 0;
  foodCount = horrorMode ? 0 : 1;
  if (foodCount > 0) inventory.add("food");
  renderInventory();
  startAudio();
  const protocol = location.protocol === "https:" ? "wss" : "ws";
  socket = new WebSocket(`${protocol}://${location.host}`);

  socket.addEventListener("open", () => {
    socket?.send(JSON.stringify({ type: "join", name: nameInput.value.trim() || "Spiller", room: currentRoom, horror: horrorMode }));
    statusLabel.textContent = "koblet til";
  });

  socket.addEventListener("message", (event) => {
    const msg = JSON.parse(event.data);
    if (msg.type === "hello") localId = msg.id;
    if (msg.type === "full") {
      showMessage(msg.message);
      return;
    }
    if (msg.type === "joined") {
      joined = true;
      joinPanel.classList.add("hidden");
      hud.classList.remove("hidden");
      roomLabel.textContent = `rom: ${msg.room}`;
      horrorMode = Boolean(msg.horror);
      if (msg.stage) loadStage(msg.stage);
      completed = new Set(msg.completed || []);
      renderTasks();
      canvas.requestPointerLock();
    }
    if (msg.type === "stage") {
      completed = new Set(msg.completed || []);
      horrorMode = Boolean(msg.horror);
      loadStage(msg.stage);
    }
    if (msg.type === "state") {
      currentRoom = msg.room;
      const incomingHorror = Boolean(msg.horror);
      if (incomingHorror !== horrorMode) {
        horrorMode = incomingHorror;
        createMonsters(currentStage);
      }
      if (msg.stage && msg.stage !== currentStage) loadStage(msg.stage);
      completed = new Set(msg.completed || []);
      players.clear();
      for (const player of msg.players as PlayerNet[]) players.set(player.id, player);
      if (localVoiceStream) {
        for (const player of players.values()) {
          if (player.id !== localId && !voicePeers.has(player.id)) ensureVoicePeer(player.id, true);
        }
      }
      roomLabel.textContent = `rom: ${msg.room}`;
      renderTasks();
      renderPlayers(msg.events || []);
    }
    if (msg.type === "win") {
      document.exitPointerLock();
      winPanel.classList.remove("hidden");
      showMessage("Dere er inne i bunkeren. Doren holder.");
    }
    if (msg.type === "revived") {
      downed = false;
      health = 55;
      nerve = Math.max(nerve, 45);
      showMessage(`${msg.by} revivet deg.`);
    }
    if (msg.type === "voice-signal") {
      handleVoiceSignal(msg.from, msg.data);
    }
  });

  socket.addEventListener("close", () => {
    statusLabel.textContent = "frakoblet";
    showMessage("Tilkoblingen ble brutt. Start serveren og prov igjen.");
  });
}

function updateAvatars(): void {
  for (const [id, avatar] of avatars) {
    if (!players.has(id) || id === localId) {
      avatarGroup.remove(avatar);
      avatars.delete(id);
    }
  }
  for (const player of players.values()) {
    if (player.id === localId || player.stage !== currentStage) continue;
    let avatar = avatars.get(player.id);
    if (!avatar) {
      avatar = createAvatar(player.color);
      avatars.set(player.id, avatar);
      avatarGroup.add(avatar);
    }
    avatar.position.lerp(new THREE.Vector3(player.x, player.y - 1.7, player.z), 0.35);
    avatar.rotation.y = player.yaw;
    avatar.visible = true;
    const step = remoteStepState.get(player.id) || { x: player.x, z: player.z, last: 0, phase: 0 };
    const moved = Math.hypot(player.x - step.x, player.z - step.z);
    const now = performance.now();
    if (moved > 0.08 && now - step.last > (player.crouching ? 760 : 420)) {
      const distance = Math.hypot(player.x - yawRoot.position.x, player.z - yawRoot.position.z);
      const volume = THREE.MathUtils.clamp((24 - distance) / 24, 0, 1) * (player.crouching ? 0.055 : 0.16);
      if (volume > 0.006) playFootstep(volume, player.crouching ? 82 : 118 + (step.phase % 2) * 22);
      step.last = now;
      step.phase += 1;
    }
    step.x = player.x;
    step.z = player.z;
    remoteStepState.set(player.id, step);
  }
}

function createAvatar(color: string): THREE.Group {
  const group = new THREE.Group();
  const suit = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 1.1, 4, 10), new THREE.MeshStandardMaterial({ color }));
  suit.position.y = 1.05;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 14), mat(0xd9c2a6));
  head.position.y = 1.82;
  const lamp = new THREE.SpotLight(0xfff2cd, 4, 12, Math.PI / 6, 0.6);
  lamp.position.set(0, 1.6, -0.2);
  lamp.target.position.set(0, 1.5, -1.2);
  group.add(suit, head, lamp, lamp.target);
  return group;
}

function movePlayer(dt: number): void {
  const move = new THREE.Vector3();
  const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));

  if (keys.has("KeyW")) move.add(forward);
  if (keys.has("KeyS")) move.sub(forward);
  if (keys.has("KeyD")) move.add(right);
  if (keys.has("KeyA")) move.sub(right);

  if (move.lengthSq() > 0) move.normalize();
  crouching = keys.has("KeyC");
  const speed = downed ? 0 : crouching ? 1.7 : keys.has("ShiftLeft") || keys.has("ShiftRight") ? 6.4 : 4.2;
  const delta = move.multiplyScalar(speed * dt);
  tryMove(delta.x, delta.z);
  if (delta.lengthSq() > 0.0005 && performance.now() - lastFootstep > (crouching ? 720 : 390)) {
    startAudio();
    lastFootstep = performance.now();
    stepPhase += 1;
    playFootstep(crouching ? 0.055 : 0.18, crouching ? 86 : 128 + (stepPhase % 2) * 24);
  }
}

function tryMove(dx: number, dz: number): void {
  const radius = 0.42;
  const nextX = yawRoot.position.x + dx;
  if (!hitsCollider(nextX, yawRoot.position.z, radius)) yawRoot.position.x = nextX;
  const nextZ = yawRoot.position.z + dz;
  if (!hitsCollider(yawRoot.position.x, nextZ, radius)) yawRoot.position.z = nextZ;
}

function hitsCollider(x: number, z: number, radius: number): boolean {
  return colliders.some((c) => x + radius > c.minX && x - radius < c.maxX && z + radius > c.minZ && z - radius < c.maxZ);
}

function tryMonsterMove(monster: Monster, dx: number, dz: number): void {
  const radius = horrorMode ? 0.62 : 0.5;
  const pos = monster.group.position;
  const nextX = pos.x + dx;
  if (!hitsCollider(nextX, pos.z, radius)) pos.x = nextX;
  const nextZ = pos.z + dz;
  if (!hitsCollider(pos.x, nextZ, radius)) pos.z = nextZ;
  pos.y = 0;
}

function updateInteraction(): void {
  nearestTask = null;
  nearestPickup = null;
  let nearestDistance = Infinity;
  for (const pickup of pickups) {
    const distance = pickup.position.distanceTo(yawRoot.position);
    if (distance < pickup.radius && distance < nearestDistance) {
      nearestPickup = pickup;
      nearestDistance = distance;
    }
  }
  if (nearestPickup) {
    interaction.textContent = `Trykk E: ${nearestPickup.label}`;
    interaction.classList.remove("hidden");
    return;
  }
  for (const task of tasks) {
    const distance = task.position.distanceTo(yawRoot.position);
    if (distance < task.radius && distance < nearestDistance && !completed.has(task.id)) {
      nearestTask = task;
      nearestDistance = distance;
    }
  }

  if (!nearestTask) {
    const reviveTarget = Array.from(players.values()).find((p) => p.id !== localId && p.downed && p.stage === currentStage && new THREE.Vector3(p.x, p.y, p.z).distanceTo(yawRoot.position) < 3.2);
    if (reviveTarget) {
      interaction.textContent = `Trykk R: revive ${reviveTarget.name}`;
      interaction.classList.remove("hidden");
      return;
    }
    interaction.classList.add("hidden");
    return;
  }

  const locked = !requirementsMet(nearestTask);
  interaction.textContent = locked ? "Noe mangler. Vent pa hint eller let videre." : "Trykk E: undersok";
  interaction.classList.remove("hidden");
}

function updateHintsAndTimer(now: number): void {
  const interval = horrorMode ? 85000 : 105000;
  if (now - lastHintAt > interval && currentHintIndex < stageHints[currentStage].length) {
    showMessage(`Hint: ${stageHints[currentStage][currentHintIndex]}`);
    currentHintIndex += 1;
    lastHintAt = now;
  }
  renderTasks();
}

function updateMonsters(dt: number): void {
  if (monsters.length === 0) return;
  const player = yawRoot.position;
  const stageSpeed: Record<StageName, number> = { walmart: 1.2, forest: 1.6, gas: 1.8, bunker: 1.35 };
  const horrorBoost = horrorMode ? 1.55 : 1;
  let closest = Infinity;
  for (const monster of monsters) {
    if (monster.respawn > 0) {
      monster.respawn -= dt;
      monster.group.visible = false;
      if (monster.respawn <= 0) {
        monster.group.visible = true;
        monster.health = horrorMode ? 3 : 2;
        monster.group.position.copy(monster.home);
      }
      continue;
    }
    monster.stunned = Math.max(0, monster.stunned - dt);
    const distance = monster.group.position.distanceTo(player);
    closest = Math.min(closest, distance);
    const hearing = crouching ? 7 : 22;
    const target = distractionPoint && distractionTimer > 0 ? distractionPoint : distance < hearing || flashlightOn ? player : monster.home;
    monster.target.lerp(target, 0.02);
    const direction = monster.target.clone().sub(monster.group.position);
    direction.y = 0;
    if (direction.lengthSq() > 0.01 && monster.stunned <= 0) {
      direction.normalize();
      const step = direction.multiplyScalar(stageSpeed[currentStage] * horrorBoost * (crouching ? 0.74 : 1) * dt);
      tryMonsterMove(monster, step.x, step.z);
      monster.group.lookAt(player.x, 0.8, player.z);
    }
    if (distance < (horrorMode ? 1.9 : 1.35) && scareCooldown === 0 && !downed) {
      scareCooldown = 2.5;
      takeDamage(horrorMode ? 45 : 32);
    }
  }
  distractionTimer = Math.max(0, distractionTimer - dt);
  if (distractionTimer <= 0) distractionPoint = null;
  const pressureRadius = horrorMode ? 20 : 13;
  const pressure = THREE.MathUtils.clamp((pressureRadius - closest) / pressureRadius, 0, 1);
  nerve = THREE.MathUtils.clamp(nerve - pressure * (horrorMode ? 17 : 10) * dt + (pressure < 0.08 ? 2 * dt : 0), 0, 100);
  scareCooldown = Math.max(0, scareCooldown - dt);
}

function takeDamage(amount: number): void {
  health = Math.max(0, health - amount);
  nerve = Math.max(8, nerve - amount * 0.45);
  playSting(72, 0.55, horrorMode ? 0.28 : 0.18);
  if (health <= 0) {
    downed = true;
    health = 0;
    showMessage("Du er nede. En annen spiller kan revive deg med R.");
  } else {
    showMessage("Monstret traff deg. Bruk B for bandasje.");
  }
}

function updateFlashlight(dt: number): void {
  if (flashlightOn && battery > 0) {
    battery = Math.max(0, battery - dt * (horrorMode ? 3.1 : 2.3));
  } else {
    battery = Math.min(100, battery + dt * 1.25);
  }
  if (battery <= 0) flashlightOn = false;
  flashlight.visible = flashlightOn;
  flashlight.intensity = flashlightOn ? 24 + Math.sin(performance.now() * 0.013) * 2.8 : 0;
  nerveFill.style.width = `${nerve}%`;
  batteryFill.style.width = `${battery}%`;
  healthFill.style.width = `${health}%`;
  mp = Math.min(100, mp + dt * (crouching ? 5 : 2));
  mpFill.style.width = `${mp}%`;
}

function updateAtmosphere(now: number): void {
  for (let i = 0; i < flickerLights.length; i += 1) {
    const entry = flickerLights[i];
    const pulse = 1 + Math.sin(now * 0.004 + entry.seed) * 0.05;
    let multiplier = pulse;
    if (entry.broken) {
      const tick = Math.floor(now * 0.018 + entry.seed);
      const burst = seeded(tick) > 0.72 ? 0.08 + seeded(tick + 3) * 0.2 : 1;
      const stutter = seeded(Math.floor(now * 0.055) + entry.seed) > 0.92 ? 0 : 1;
      const fastBuzz = 0.78 + Math.abs(Math.sin(now * 0.05 + entry.seed)) * 0.42;
      multiplier = burst * stutter * fastBuzz;
    }
    entry.light.intensity = Math.max(entry.broken ? 0.03 : entry.base * 0.82, entry.base * multiplier);
    if (entry.panel) {
      const material = entry.panel.material as THREE.MeshStandardMaterial;
      material.emissiveIntensity = entry.broken ? THREE.MathUtils.clamp(multiplier, 0.04, 1.2) : 0.9;
    }
  }
  renderer.toneMappingExposure = horrorMode ? 0.92 + Math.sin(now * 0.002) * 0.03 : 1.08;
  if (joined && now > nextHowlAt) {
    playHowl();
    nextHowlAt = now + (horrorMode ? 9000 : 15000) + seeded(Math.floor(now)) * 9000;
  }
  updateAudio();
}

function sendMove(now: number): void {
  if (!socket || socket.readyState !== WebSocket.OPEN || now - lastMoveSent < 50) return;
  lastMoveSent = now;
  socket.send(JSON.stringify({
    type: "move",
    x: yawRoot.position.x,
    y: yawRoot.position.y,
    z: yawRoot.position.z,
    yaw,
    flashlight: flashlightOn,
    downed,
    crouching
  }));
}

function attackMonster(): void {
  if (!inventory.has("weapon") || attackCooldown > 0 || downed) {
    if (!inventory.has("weapon")) showMessage("Du trenger et vapen for a angripe.");
    return;
  }
  attackCooldown = 0.85;
  const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  let hit: Monster | null = null;
  let best = Infinity;
  for (const monster of monsters) {
    if (!monster.group.visible || monster.respawn > 0) continue;
    const toMonster = monster.group.position.clone().sub(yawRoot.position);
    const distance = toMonster.length();
    toMonster.y = 0;
    toMonster.normalize();
    const facing = forward.dot(toMonster);
    if (distance < 3.2 && facing > 0.45 && distance < best) {
      hit = monster;
      best = distance;
    }
  }
  if (!hit) {
    playSting(160, 0.08, 0.08);
    return;
  }
  hit.health -= 1;
  hit.stunned = horrorMode ? 1.2 : 1.8;
  playSting(90, 0.18, 0.18);
  showMessage(hit.health <= 0 ? "Monstret trekker seg tilbake." : "Du slo monstret tilbake.");
  if (hit.health <= 0) {
    hit.respawn = horrorMode ? 16 : 24;
    hit.group.visible = false;
  }
}

function throwCan(): void {
  if (canCount <= 0 || downed) {
    showMessage("Du har ingen metallkanne a kaste.");
    return;
  }
  canCount -= 1;
  if (canCount <= 0) inventory.delete("can");
  const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  distractionPoint = yawRoot.position.clone().add(forward.multiplyScalar(13));
  distractionPoint.y = 0;
  distractionTimer = horrorMode ? 7 : 10;
  playSting(620, 0.05, 0.18);
  setTimeout(() => playSting(130, 0.22, 0.22), 170);
  showMessage("Du kastet en metallkanne. Monstre lytter etter lyden.");
  renderInventory();
}

function animate(): void {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const now = performance.now();

  if (joined && document.pointerLockElement === canvas) movePlayer(dt);
  attackCooldown = Math.max(0, attackCooldown - dt);
  updateFlashlight(dt);
  updateAtmosphere(now);
  updateVoiceVolumes();
  updateMonsters(dt);
  updateInteraction();
  updateHintsAndTimer(now);
  updateAvatars();
  sendMove(now);

  if (messageTimer > 0) {
    messageTimer -= dt;
    if (messageTimer <= 0) messageBox.classList.add("hidden");
  }

  renderer.render(scene, camera);
}

joinButton.addEventListener("click", connect);
voiceButton.addEventListener("click", () => {
  startVoiceChat();
});
restartButton.addEventListener("click", () => {
  inventory.clear();
  inventory.add("flashlight");
  foodCount = 0;
  canCount = 0;
  bandageCount = 0;
  health = 100;
  mp = 100;
  downed = false;
  renderInventory();
  socket?.send(JSON.stringify({ type: "restart" }));
  winPanel.classList.add("hidden");
  canvas.requestPointerLock();
});

canvas.addEventListener("click", () => {
  if (joined) startAudio();
  if (joined && document.pointerLockElement !== canvas) canvas.requestPointerLock();
  else attackMonster();
});

window.addEventListener("keydown", (event) => {
  if (joined) startAudio();
  keys.add(event.code);
  if (event.code === "KeyF") flashlightOn = !flashlightOn && battery > 2;
  if (event.code === "KeyQ") eatFood();
  if (event.code === "KeyB") useBandage();
  if (event.code === "KeyG") throwCan();
  if (event.code === "KeyR") reviveNearby();
  if (event.code === "KeyT") startVoiceChat();
  if (event.code === "KeyV") setPushToTalk(true);
  if (event.code === "KeyE" && nearestPickup) collectPickup(nearestPickup);
  else if (event.code === "KeyE" && nearestTask && requirementsMet(nearestTask)) completeTask(nearestTask);
});

window.addEventListener("keyup", (event) => {
  keys.delete(event.code);
  if (event.code === "KeyV") setPushToTalk(false);
});

window.addEventListener("mousemove", (event) => {
  if (document.pointerLockElement !== canvas) return;
  yaw -= event.movementX * 0.0022;
  pitch -= event.movementY * 0.0022;
  pitch = THREE.MathUtils.clamp(pitch, -1.35, 1.35);
  yawRoot.rotation.y = yaw;
  pitchRoot.rotation.x = pitch;
});

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
