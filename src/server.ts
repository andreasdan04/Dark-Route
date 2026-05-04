import http from "http";
import fs from "fs";
import path from "path";
import { RawData, WebSocket, WebSocketServer } from "ws";

type StageName = "walmart" | "forest" | "gas" | "bunker";

type RoomEvent = {
  text: string;
  at: number;
};

type Client = {
  id: string;
  ws: WebSocket;
  room: Room | null;
  name: string;
  color: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  stage: StageName;
  flashlight: boolean;
  downed: boolean;
  crouching: boolean;
};

type Room = {
  name: string;
  stageIndex: number;
  completed: Set<string>;
  clients: Set<Client>;
  events: RoomEvent[];
  horror: boolean;
};

type IncomingMessage =
  | { type: "join"; name?: string; room?: string; horror?: boolean }
  | { type: "move"; x?: number; y?: number; z?: number; yaw?: number; flashlight?: boolean; downed?: boolean; crouching?: boolean }
  | { type: "task"; stage?: string; taskId?: string; label?: string }
  | { type: "voice-signal"; target?: string; data?: unknown }
  | { type: "revive"; target?: string }
  | { type: "restart" };

const PORT = Number(process.env.PORT || 4173);
const ROOT = path.resolve(__dirname, "..");
const PUBLIC = path.join(ROOT, "public");
const STAGES: StageName[] = ["walmart", "forest", "gas", "bunker"];
const TASK_COUNTS: Record<StageName, number> = {
  walmart: 7,
  forest: 6,
  gas: 7,
  bunker: 5
};

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml"
};

const rooms = new Map<string, Room>();
const clients = new Map<WebSocket, Client>();

function safeRoomName(value: unknown): string {
  const safe = String(value || "lobby")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "")
    .slice(0, 18);
  return safe || "lobby";
}

function send(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
}

function publicPlayer(client: Client) {
  return {
    id: client.id,
    name: client.name,
    color: client.color,
    x: client.x,
    y: client.y,
    z: client.z,
    yaw: client.yaw,
    stage: client.stage,
    flashlight: client.flashlight,
    downed: client.downed,
    crouching: client.crouching
  };
}

function getRoom(name: string): Room {
  let room = rooms.get(name);
  if (!room) {
    room = {
      name,
      stageIndex: 0,
      completed: new Set<string>(),
      clients: new Set<Client>(),
      events: [],
      horror: false
    };
    rooms.set(name, room);
  }
  return room;
}

function broadcast(room: Room, payload: unknown): void {
  for (const client of room.clients) send(client.ws, payload);
}

function roomState(room: Room) {
  return {
    type: "state",
    room: room.name,
    stage: STAGES[room.stageIndex],
    horror: room.horror,
    completed: Array.from(room.completed),
    players: Array.from(room.clients).map(publicPlayer),
    events: room.events.slice(-8)
  };
}

function pushEvent(room: Room, text: string): void {
  room.events.push({ text, at: Date.now() });
  room.events = room.events.slice(-8);
}

function resetRoom(room: Room): void {
  room.stageIndex = 0;
  room.completed.clear();
  pushEvent(room, "Ruten er startet pa nytt.");
  for (const client of room.clients) client.stage = STAGES[0];
  broadcast(room, { type: "stage", stage: STAGES[0], completed: [], horror: room.horror });
  broadcast(room, roomState(room));
}

function parseMessage(raw: RawData): IncomingMessage | null {
  try {
    const parsed = JSON.parse(raw.toString()) as IncomingMessage;
    return parsed && typeof parsed.type === "string" ? parsed : null;
  } catch {
    return null;
  }
}

function resolveRequestPath(urlPath: string): string | null {
  const requested = urlPath === "/" ? "/index.html" : urlPath;
  const normalized = path.normalize(requested).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(PUBLIC, normalized);
  return filePath.startsWith(PUBLIC) ? filePath : null;
}

function serveFile(req: http.IncomingMessage, res: http.ServerResponse): void {
  const host = req.headers.host || `localhost:${PORT}`;
  const url = new URL(req.url || "/", `http://${host}`);
  const filePath = resolveRequestPath(url.pathname);

  if (!filePath) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(filePath)] || "application/octet-stream",
      "Cache-Control": "no-store"
    });
    res.end(data);
  });
}

const server = http.createServer(serveFile);
const wss = new WebSocketServer({ server });

wss.on("connection", (ws) => {
  const id = Math.random().toString(36).slice(2, 10);
  const client: Client = {
    id,
    ws,
    room: null,
    name: `Player-${id.slice(0, 3)}`,
    color: `hsl(${Math.floor(Math.random() * 360)}, 80%, 62%)`,
    x: 0,
    y: 1.7,
    z: 0,
    yaw: 0,
    stage: STAGES[0],
    flashlight: true,
    downed: false,
    crouching: false
  };
  clients.set(ws, client);
  send(ws, { type: "hello", id });

  ws.on("message", (raw) => {
    const msg = parseMessage(raw);
    if (!msg) return;

    if (msg.type === "join") {
      const roomName = safeRoomName(msg.room);
      const room = getRoom(roomName);
      if (room.clients.size >= 4 && !room.clients.has(client)) {
        send(ws, { type: "full", message: "Rommet er fullt. Maks 4 spillere." });
        return;
      }

      if (client.room) client.room.clients.delete(client);
      client.room = room;
      if (msg.horror) room.horror = true;
      client.name = String(msg.name || client.name).trim().slice(0, 18) || client.name;
      client.stage = STAGES[room.stageIndex];
      room.clients.add(client);
      pushEvent(room, `${client.name} koblet til.`);
      send(ws, {
        type: "joined",
        id,
        room: room.name,
        stage: STAGES[room.stageIndex],
        horror: room.horror,
        completed: Array.from(room.completed)
      });
      broadcast(room, roomState(room));
      return;
    }

    if (!client.room) return;
    const room = client.room;

    if (msg.type === "move") {
      client.x = Number(msg.x) || 0;
      client.y = Number(msg.y) || 1.7;
      client.z = Number(msg.z) || 0;
      client.yaw = Number(msg.yaw) || 0;
      client.flashlight = Boolean(msg.flashlight);
      client.downed = Boolean(msg.downed);
      client.crouching = Boolean(msg.crouching);
      return;
    }

    if (msg.type === "voice-signal") {
      const payload = { type: "voice-signal", from: client.id, data: msg.data };
      if (msg.target) {
        const target = Array.from(room.clients).find((c) => c.id === msg.target);
        if (target) send(target.ws, payload);
      } else {
        for (const other of room.clients) if (other !== client) send(other.ws, payload);
      }
      return;
    }

    if (msg.type === "revive") {
      const target = Array.from(room.clients).find((c) => c.id === msg.target);
      if (target) {
        target.downed = false;
        send(target.ws, { type: "revived", by: client.name });
        pushEvent(room, `${client.name} revivet ${target.name}.`);
        broadcast(room, roomState(room));
      }
      return;
    }

    if (msg.type === "task") {
      const stage = STAGES[room.stageIndex];
      if (msg.stage !== stage) return;
      const taskId = String(msg.taskId || "");
      if (!taskId || room.completed.has(taskId)) return;
      room.completed.add(taskId);
      pushEvent(room, `${client.name}: ${String(msg.label || "oppgave lost")}`);

      if (room.completed.size >= TASK_COUNTS[stage]) {
        if (room.stageIndex >= STAGES.length - 1) {
          pushEvent(room, "Bunkerdoren er lukket. Dere er trygge.");
          broadcast(room, { type: "win" });
          broadcast(room, roomState(room));
          return;
        }
        room.stageIndex += 1;
        room.completed.clear();
        const nextStage = STAGES[room.stageIndex];
        for (const c of room.clients) c.stage = nextStage;
        pushEvent(room, `Neste omrade: ${nextStage}.`);
        broadcast(room, { type: "stage", stage: nextStage, completed: [], horror: room.horror });
      }
      broadcast(room, roomState(room));
      return;
    }

    if (msg.type === "restart") resetRoom(room);
  });

  ws.on("close", () => {
    const closing = clients.get(ws);
    clients.delete(ws);
    if (!closing?.room) return;
    const room = closing.room;
    room.clients.delete(closing);
    pushEvent(room, `${closing.name} koblet fra.`);
    broadcast(room, roomState(room));
    if (room.clients.size === 0) rooms.delete(room.name);
  });
});

setInterval(() => {
  for (const room of rooms.values()) broadcast(room, roomState(room));
}, 100);

server.listen(PORT, () => {
  console.log(`Dark Route running at http://localhost:${PORT}`);
});
