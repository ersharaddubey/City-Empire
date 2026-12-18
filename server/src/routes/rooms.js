import{Router}from"express";import{auth}from"../middleware/auth.js";import Room from"../models/Room.js";import{createRoom,joinRoom,quitAndClone,resumeRoom}from"../services/roomService.js";const r=Router();r.use(auth);
const broadcast=(req,room)=>req.app.get("io")?.to(String(room._id)).emit("room:state",room);
r.post("/",async(req,res,next)=>{try{res.status(201).json(await createRoom({board:req.body.board==="world"?"world":"india",mode:req.body.mode==="offline"?"offline":"online",user:req.user}));}catch(e){next(e);}});
r.post("/:code/join",async(req,res,next)=>{try{const room=await joinRoom(req.params.code,req.user);broadcast(req,room);res.json(room);}catch(e){next(e);}});
r.get("/resume",async(req,res,next)=>{try{res.json(await resumeRoom(req.user._id));}catch(e){next(e);}});
r.get("/mine",async(req,res,next)=>{try{res.json(await Room.find({"members.userId":req.user._id,expiresAt:{$gt:new Date()}}).sort({lastActivityAt:-1}).limit(50));}catch(e){next(e);}});
r.get("/:id",async(req,res,next)=>{try{const room=await Room.findById(req.params.id);if(!room)return res.status(404).json({message:"Room not found"});if(!room.members.some(m=>String(m.userId)===String(req.user._id)))return res.status(403).json({message:"Not a member"});res.json(room);}catch(e){next(e);}});
r.post("/:id/quit",async(req,res,next)=>{try{const p=await Room.findById(req.params.id);if(!p||!p.members.some(m=>String(m.userId)===String(req.user._id)&&m.status==="active"))return res.status(404).json({message:"Active membership not found"});const child=await quitAndClone(p._id,req.user._id);
const io=req.app.get("io");
if(io && child){
  const sockets=await io.in(String(p._id)).fetchSockets();
  const survivorIds=new Set(child.members.filter(m=>m.status==="active").map(m=>String(m.userId)));
  for(const socket of sockets){
    if(survivorIds.has(String(socket.user?.sub))){
      await socket.leave(String(p._id));
      await socket.join(String(child._id));
      socket.emit("room:state",child);
    }
  }
}
const parent=await Room.findById(p._id);
broadcast(req,parent);
res.json({parentRoomId:p._id,childRoom:child,individualResume:true});}catch(e){next(e);}});
r.post("/:id/ai-fill",async(req,res)=>res.status(501).json({message:"AI opponents are not available in this playable multiplayer release yet."}));export default r;