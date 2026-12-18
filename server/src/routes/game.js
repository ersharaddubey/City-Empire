import { Router } from "express";
import { auth } from "../middleware/auth.js";
import Room from "../models/Room.js";
import { roll,buy,build,playCard,finishTurn,score,mortgage,redeemMortgage,takeLoan,repayLoan,startAuction,bidAuction,closeAuction,proposeTrade,respondTrade } from "../game/engine.js";
import { saveRoom } from "../services/roomService.js";
const r=Router();r.use(auth);
function publish(req, room, action) { const io=req.app.get("io"); if(io){io.to(String(room._id)).emit("room:state",room);io.to(String(room._id)).emit("game:event",{action,version:room.version});} }
async function load(req){const room=await Room.findById(req.params.id);if(!room)throw Error("Room not found");if(!room.members.some(m=>String(m.userId)===String(req.user._id)&&m.status==="active"))throw Error("Active room membership required");return room;}
const run=(fn,name)=>(async(req,res,next)=>{try{const room=await load(req);const result=fn(room.state,String(req.user._id),req.body);await saveRoom(room,name);publish(req,room,name);res.json({room,result});}catch(e){next(e);}});
r.post("/:id/roll",run((s,u)=>roll(s,u),"roll"));
r.post("/:id/purchase",run((s,u,b)=>buy(s,u,b.tileId),"purchase"));
r.post("/:id/business",run((s,u,b)=>build(s,u,b.tileId,b.businessType),"business"));
r.post("/:id/card",run((s,u,b)=>playCard(s,u,b.cardId),"card"));
r.post("/:id/end-turn",run((s,u)=>finishTurn(s,u),"end-turn"));
r.post("/:id/mortgage",run((s,u,b)=>mortgage(s,u,b.tileId),"mortgage"));
r.post("/:id/redeem",run((s,u,b)=>redeemMortgage(s,u,b.tileId),"redeem-mortgage"));
r.post("/:id/loan",run((s,u,b)=>takeLoan(s,u,b.amount),"loan"));
r.post("/:id/loan/repay",run((s,u,b)=>repayLoan(s,u,b.amount),"loan-repayment"));
r.post("/:id/auction",run((s,u,b)=>startAuction(s,u,b.tileId),"auction-start"));
r.post("/:id/auction/bid",run((s,u,b)=>bidAuction(s,u,b.amount),"auction-bid"));
r.post("/:id/auction/close",run((s,u)=>closeAuction(s,u),"auction-close"));
r.post("/:id/trade",async(req,res,next)=>{try{const room=await load(req);const result=proposeTrade(room.state,String(req.user._id),req.body);await saveRoom(room,"trade-proposed");publish(req,room,"trade-proposed");res.json({room,result});}catch(e){next(e);}});
r.post("/:id/trade/:tradeId/respond",async(req,res,next)=>{try{const room=await load(req);const result=respondTrade(room.state,String(req.user._id),req.params.tradeId,Boolean(req.body.accept));await saveRoom(room,"trade-response");publish(req,room,"trade-response");res.json({room,result});}catch(e){next(e);}});
r.get("/:id/score",async(req,res,next)=>{try{const room=await load(req);res.json(room.state.players.map(p=>({userId:p.userId,name:p.name,cash:p.cash,netWorth:score(p,room.state.tiles)})).sort((a,b)=>b.netWorth-a.netWorth));}catch(e){next(e);}});
export default r;
