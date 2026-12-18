import "dotenv/config";
import { randomUUID } from "node:crypto";
import express from "express";
import http from "node:http";
import cors from "cors";
import rateLimit from "express-rate-limit";
import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import { connectDB } from "./config/db.js";
import authRoutes from "./routes/auth.js";
import roomRoutes from "./routes/rooms.js";
import gameRoutes from "./routes/game.js";
import Room from "./models/Room.js";
import User from "./models/User.js";

const app = express();
const server = http.createServer(app);
const configuredOrigins = (process.env.CLIENT_ORIGIN || "http://localhost:5173,http://localhost:5174")
  .split(",").map(value => value.trim()).filter(Boolean);

function isAllowedOrigin(origin) {
  if (!origin) return true; // curl, native clients and server-to-server requests
  if (configuredOrigins.includes(origin)) return true;
  // In local development, Vite may select 5174/5175 when the default port is busy.
  if (process.env.NODE_ENV !== "production") {
    try {
      const url = new URL(origin);
      return ["localhost", "127.0.0.1"].includes(url.hostname) &&
        ["http:", "https:"].includes(url.protocol);
    } catch { return false; }
  }
  return false;
}

const corsOptions = {
  origin(origin, callback) {
    if (isAllowedOrigin(origin)) return callback(null, true);
    return callback(new Error("Origin is not allowed by CORS"));
  },
  credentials: true,
  methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  // Custom headers used by authenticated, retry-safe game actions must pass preflight.
  allowedHeaders: ["Content-Type", "Authorization", "Idempotency-Key", "X-Request-ID"]
};
app.use(cors(corsOptions));
app.options("*", cors(corsOptions));
app.use(express.json({ limit: "1mb" }));
app.use("/api", rateLimit({ windowMs: 60000, max: 120 }));
app.get("/api/health", (_, res) => res.json({ ok: true, name: "city-empire-api" }));
app.use("/api/auth", authRoutes);
app.use("/api/rooms", roomRoutes);
app.use("/api/game", gameRoutes);
app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.name === "ZodError" ? 400 : err.status || 500)
    .json({ message: err.message || "Server error" });
});

const io = new Server(server, { cors: corsOptions });
app.set("io", io);
io.use((socket, next) => {
  try {
    socket.user = jwt.verify(socket.handshake.auth?.token, process.env.JWT_SECRET);
    next();
  } catch { next(new Error("Invalid token")); }
});
io.on("connection", socket => {
  socket.on("room:join", async ({ roomId } = {}) => {
    try {
      const room = await Room.findById(roomId);
      if (!room || !room.members.some(m => String(m.userId) === socket.user.sub && m.status === "active"))
        return socket.emit("game:error", { message: "Not a member" });
      socket.join(String(roomId));
      socket.join("user:" + String(socket.user.sub));
      socket.emit("room:state", room);
    } catch (err) { socket.emit("game:error", { message: err.message }); }
  });

  socket.on("room:chat", async ({ roomId, message } = {}) => {
    try {
      const now = Date.now();
      if (socket.lastChatAt && now - socket.lastChatAt < 800)
        return socket.emit("game:error", { message: "Please slow down before sending another message." });
      const text = String(message || "").replace(/[\\u0000-\\u001f\\u007f]/g, " ").replace(/\\s+/g, " ").trim();
      if (!text || text.length > 280)
        return socket.emit("game:error", { message: "Chat messages must be between 1 and 280 characters." });
      const room = await Room.findById(roomId);
      if (!room || !room.members.some(m => String(m.userId) === socket.user.sub && m.status === "active"))
        return socket.emit("game:error", { message: "Not an active room member." });
      const user = await User.findById(socket.user.sub).select("username");
      const entry = { id: randomUUID(), userId: socket.user.sub, username: user?.username || "Player", message: text, createdAt: new Date() };
      const expiresAt = new Date(Date.now() + Number(process.env.ROOM_TTL_DAYS || 30) * 86400000);
      const saved = await Room.updateOne(
        { _id: room._id, members: { $elemMatch: { userId: socket.user.sub, status: "active" } } },
        { $push: { chat: { $each: [entry], $slice: -100 } }, $set: { lastActivityAt: new Date(), expiresAt } }
      );
      if (saved.modifiedCount !== 1) return socket.emit("game:error", { message: "Room membership changed; reconnect before chatting." });
      socket.lastChatAt = now;
      io.to(String(roomId)).emit("room:chat", entry);
    } catch (err) { socket.emit("game:error", { message: err.message }); }
  });

  socket.on("room:reaction", async ({ roomId, reaction } = {}) => {
    try {
      const now = Date.now();
      if (socket.lastReactionAt && now - socket.lastReactionAt < 500) return;
      const allowed = ["👏", "🔥", "🎲", "💰", "😮", "👍"];
      if (!allowed.includes(reaction)) return;
      const room = await Room.findById(roomId);
      if (!room || !room.members.some(m => String(m.userId) === socket.user.sub && m.status === "active")) return;
      const user = await User.findById(socket.user.sub).select("username");
      socket.lastReactionAt = now;
      io.to(String(roomId)).emit("room:reaction", { userId: socket.user.sub, username: user?.username || "Player", reaction, createdAt: new Date() });
    } catch (err) { socket.emit("game:error", { message: err.message }); }
  });
});

await connectDB();
server.listen(Number(process.env.PORT || 5000), () => console.log("City Empire API ready"));
