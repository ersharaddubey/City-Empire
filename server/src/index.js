import "dotenv/config";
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
  allowedHeaders: ["Content-Type", "Authorization"]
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
io.on("connection", socket => socket.on("room:join", async ({ roomId } = {}) => {
  try {
    const room = await Room.findById(roomId);
    if (!room || !room.members.some(m => String(m.userId) === socket.user.sub && m.status === "active"))
      return socket.emit("game:error", { message: "Not a member" });
    socket.join(String(roomId));
    socket.join("user:" + String(socket.user.sub));
    socket.emit("room:state", room);
  } catch (err) { socket.emit("game:error", { message: err.message }); }
}));

await connectDB();
server.listen(Number(process.env.PORT || 5000), () => console.log("City Empire API ready"));
