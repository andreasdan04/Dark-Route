"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const http_1 = __importDefault(require("http"));
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const ws_1 = require("ws");
const PORT = Number(process.env.PORT || 4173);
const ROOT = path_1.default.resolve(__dirname, "..");
const PUBLIC = path_1.default.join(ROOT, "public");
const STAGES = ["walmart", "forest", "gas", "bunker"];
const TASK_COUNTS = {
    walmart: 7,
    forest: 6,
    gas: 7,
    bunker: 5
};
const MIME = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".svg": "image/svg+xml"
};
const rooms = new Map();
const clients = new Map();
function safeRoomName(value) {
    const safe = String(value || "lobby")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, "")
        .slice(0, 18);
    return safe || "lobby";
}
function send(ws, payload) {
    if (ws.readyState === ws_1.WebSocket.OPEN)
        ws.send(JSON.stringify(payload));
}
function publicPlayer(client) {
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
function getRoom(name) {
    let room = rooms.get(name);
    if (!room) {
        room = {
            name,
            stageIndex: 0,
            completed: new Set(),
            clients: new Set(),
            events: [],
            horror: false
        };
        rooms.set(name, room);
    }
    return room;
}
function broadcast(room, payload) {
    for (const client of room.clients)
        send(client.ws, payload);
}
function roomState(room) {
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
function pushEvent(room, text) {
    room.events.push({ text, at: Date.now() });
    room.events = room.events.slice(-8);
}
function resetRoom(room) {
    room.stageIndex = 0;
    room.completed.clear();
    pushEvent(room, "Ruten er startet pa nytt.");
    for (const client of room.clients)
        client.stage = STAGES[0];
    broadcast(room, { type: "stage", stage: STAGES[0], completed: [], horror: room.horror });
    broadcast(room, roomState(room));
}
function parseMessage(raw) {
    try {
        const parsed = JSON.parse(raw.toString());
        return parsed && typeof parsed.type === "string" ? parsed : null;
    }
    catch {
        return null;
    }
}
function resolveRequestPath(urlPath) {
    const requested = urlPath === "/" ? "/index.html" : urlPath;
    const normalized = path_1.default.normalize(requested).replace(/^(\.\.[/\\])+/, "");
    const filePath = path_1.default.join(PUBLIC, normalized);
    return filePath.startsWith(PUBLIC) ? filePath : null;
}
function serveFile(req, res) {
    const host = req.headers.host || `localhost:${PORT}`;
    const url = new URL(req.url || "/", `http://${host}`);
    const filePath = resolveRequestPath(url.pathname);
    if (!filePath) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
    }
    fs_1.default.readFile(filePath, (err, data) => {
        if (err) {
            res.writeHead(404);
            res.end("Not found");
            return;
        }
        res.writeHead(200, {
            "Content-Type": MIME[path_1.default.extname(filePath)] || "application/octet-stream",
            "Cache-Control": "no-store"
        });
        res.end(data);
    });
}
const server = http_1.default.createServer(serveFile);
const wss = new ws_1.WebSocketServer({ server });
wss.on("connection", (ws) => {
    const id = Math.random().toString(36).slice(2, 10);
    const client = {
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
        if (!msg)
            return;
        if (msg.type === "join") {
            const roomName = safeRoomName(msg.room);
            const room = getRoom(roomName);
            if (room.clients.size >= 4 && !room.clients.has(client)) {
                send(ws, { type: "full", message: "Rommet er fullt. Maks 4 spillere." });
                return;
            }
            if (client.room)
                client.room.clients.delete(client);
            client.room = room;
            if (msg.horror)
                room.horror = true;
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
        if (!client.room)
            return;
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
                if (target)
                    send(target.ws, payload);
            }
            else {
                for (const other of room.clients)
                    if (other !== client)
                        send(other.ws, payload);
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
            if (msg.stage !== stage)
                return;
            const taskId = String(msg.taskId || "");
            if (!taskId || room.completed.has(taskId))
                return;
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
                for (const c of room.clients)
                    c.stage = nextStage;
                pushEvent(room, `Neste omrade: ${nextStage}.`);
                broadcast(room, { type: "stage", stage: nextStage, completed: [], horror: room.horror });
            }
            broadcast(room, roomState(room));
            return;
        }
        if (msg.type === "restart")
            resetRoom(room);
    });
    ws.on("close", () => {
        const closing = clients.get(ws);
        clients.delete(ws);
        if (!closing?.room)
            return;
        const room = closing.room;
        room.clients.delete(closing);
        pushEvent(room, `${closing.name} koblet fra.`);
        broadcast(room, roomState(room));
        if (room.clients.size === 0)
            rooms.delete(room.name);
    });
});
setInterval(() => {
    for (const room of rooms.values())
        broadcast(room, roomState(room));
}, 100);
server.listen(PORT, () => {
    console.log(`Dark Route running at http://localhost:${PORT}`);
});
