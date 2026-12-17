import{Router}from"express";import{auth}from"../middleware/auth.js";import Room from"../models/Room.js";import{roll,buy,build,playCard,finishTurn,score}from"../game/engine.js";import{saveRoom}from"../services/roomService.js";const r=Router();r.use(auth);
async function load(req){const room=await Room.findById(req.params.id);if(!room)throw Error("Room not found");if(!room.members.some(m=>String(m.userId)===String(req.user._id)&&m.status==="active"))throw Error("Active room membership required");return room;}
const action=(fn,name)=>(async(req,res,next)=>{try{const room=await load(req);const result=fn(room.state,String(req.user._id),req.body);await saveRoom(room,name);res.json({room,result});}catch(e){next(e);}});
r.post("/:id/roll",async(req,res,next)=>{try{const room=await load(req);const result=roll(room.state,String(req.user._id));await saveRoom(room,"roll");res.json({room,result});}catch(e){next(e);}});
r.post("/:id/purchase",action((s,u,b)=>buy(s,u,b.tileId),"purchase"));
r.post("/:id/business",action((s,u,b)=>build(s,u,b.tileId,b.businessType),"business"));
r.post("/:id/card",action((s,u,b)=>playCard(s,u,b.cardId),"card"));
r.post("/:id/end-turn",action((s,u)=>finishTurn(s,u),"end-turn"));
r.get("/:id/score",async(req,res,next)=>{try{const room=await load(req);res.json(room.state.players.map(p=>({userId:p.userId,name:p.name,cash:p.cash,netWorth:score(p,room.state.tiles)})).sort((a,b)=>b.netWorth-a.netWorth));}catch(e){next(e);}});export default r;