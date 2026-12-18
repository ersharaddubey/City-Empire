import{Router}from"express";import mongoose from "mongoose";import {newGameState,score} from "../game/engine.js";import{auth}from"../middleware/auth.js";import Room from"../models/Room.js";import{createRoom,joinRoom,quitAndClone,resumeRoom}from"../services/roomService.js";const r=Router();r.use(auth);
r.post("/",async(req,res,next)=>{try{res.status(201).json(await createRoom({board:req.body.board==="world"?"world":"india",mode:req.body.mode==="offline"?"offline":"online",matchLength:["quick","classic","empire"].includes(req.body.matchLength)?req.body.matchLength:"classic",user:req.user}));}catch(e){next(e);}});
r.post("/:code/join",async(req,res,next)=>{try{const room=await joinRoom(req.params.code,req.user);req.app.get("io")?.to(String(room._id)).emit("room:state",room);res.json(room);}catch(e){next(e);}});
r.get("/resume",async(req,res,next)=>{try{res.json(await resumeRoom(req.user._id));}catch(e){next(e);}});
r.get("/mine",async(req,res,next)=>{try{res.json(await Room.find({"members.userId":req.user._id,expiresAt:{$gt:new Date()}}).sort({lastActivityAt:-1}).limit(50));}catch(e){next(e);}});
r.get("/history",async(req,res,next)=>{try{
 const limit=Math.min(50,Math.max(1,Number(req.query.limit)||10));
 const rooms=await Room.find({"members.userId":req.user._id,status:"finished",expiresAt:{$gt:new Date()}}).sort({lastActivityAt:-1}).limit(limit);
 res.json(rooms.map(room=>{
  const state=room.state||{};
  const players=state.players||[];
  const standings=(state.finalStandings?.length?state.finalStandings:players.filter(p=>!p.bankrupt).map(p=>({userId:p.userId,name:p.name,netWorth:score(p,state.tiles||[])})).sort((a,b)=>b.netWorth-a.netWorth).map((p,i)=>({...p,rank:i+1})));
  const winner=players.find(p=>String(p.userId)===String(state.winnerId));
  return {roomId:String(room._id),roomCode:room.roomCode,board:room.board,matchLength:room.matchLength||"classic",winnerName:winner?.name||"No winner",completedAt:room.lastActivityAt,standings};
 }));
 }catch(e){next(e);}});
r.get("/:id",async(req,res,next)=>{try{const room=await Room.findById(req.params.id);if(!room)return res.status(404).json({message:"Room not found"});if(!room.members.some(m=>String(m.userId)===String(req.user._id)))return res.status(403).json({message:"Not a member"});res.json(room);}catch(e){next(e);}});
r.post("/:id/quit",async(req,res,next)=>{try{const p=await Room.findById(req.params.id);if(!p||!p.members.some(m=>String(m.userId)===String(req.user._id)&&m.status==="active"))return res.status(404).json({message:"Active membership not found"});const child=await quitAndClone(p._id,req.user._id);if(child){const io=req.app.get("io");for(const member of child.members)io?.to("user:"+String(member.userId)).emit("room:branch",child);}res.json({parentRoomId:p._id,childRoom:child,individualResume:true});}catch(e){next(e);}});
r.post("/:id/ai-fill",async(req,res,next)=>{try{
 const room=await Room.findById(req.params.id);
 if(!room)return res.status(404).json({message:"Room not found"});
 if(room.state.phase==="finished")return res.status(409).json({message:"This match has already finished"});
 if(!room.members.some(m=>String(m.userId)===String(req.user._id)&&m.status==="active"&&m.kind==="human"))return res.status(403).json({message:"Active human room membership required"});
 const difficulty=["easy","medium","hard"].includes(req.body.difficulty)?req.body.difficulty:"medium";
 const requested=Math.max(1,Math.min(3,Number(req.body.count)||1));
 const active=room.members.filter(m=>m.status==="active");
 if(active.length>=4)return res.status(409).json({message:"This room already has four players"});
 const created=[];
 for(let i=0;i<Math.min(requested,4-active.length);i++){
  const userId=new mongoose.Types.ObjectId();
  const seat=[0,1,2,3].find(n=>!active.some(m=>m.seat===n));
  const member={userId,seat,displayName:["Atlas","Nova","Orion"][active.filter(m=>m.kind==="ai").length]||"City AI",kind:"ai",status:"active"};
  const bot=newGameState(room.board,[member],room.matchLength).players[0];
  bot.isAI=true;bot.aiDifficulty=difficulty;
  room.state.players.push(bot);room.members.push(member);active.push(member);created.push({userId:String(userId),name:bot.name,difficulty});
 }
 if(room.state.players.length>=2)room.state.phase="playing";
 room.status="active";room.version++;room.lastActivityAt=new Date();room.expiresAt=new Date(Date.now()+Number(process.env.ROOM_TTL_DAYS||30)*86400000);
 // Room.state is Mixed; persist the newly added AI players and phase change.
 room.markModified("state");
 await room.save();req.app.get("io")?.to(String(room._id)).emit("room:state",room);
 res.json({room,created});
 }catch(e){next(e);}});
export default r;