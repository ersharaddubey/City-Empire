import { Router } from "express";
import { auth } from "../middleware/auth.js";
import Room from "../models/Room.js";
import User from "../models/User.js";
import { roll,buy,build,playCard,finishTurn,score,mortgage,redeemMortgage,takeLoan,repayLoan,startAuction,bidAuction,closeAuction,proposeTrade,respondTrade,settleDebt,declareBankruptcy } from "../game/engine.js";
import { saveRoom } from "../services/roomService.js";
import { runAiTurn } from "../game/ai.js";
const r=Router();r.use(auth);
async function load(req){const room=await Room.findById(req.params.id);if(!room)throw Error("Room not found");if(!room.members.some(m=>String(m.userId)===String(req.user._id)&&m.status==="active"))throw Error("Active room membership required");return room;}
function actionReceipt(room,req){
 const id=String(req.get("Idempotency-Key")||"").trim();
 if(id.length>128)throw Error("Invalid action id");
 room.state.actionReceipts=room.state.actionReceipts||[];
 return {id,duplicate:Boolean(id&&room.state.actionReceipts.some(receipt=>receipt.id===id&&String(receipt.userId)===String(req.user._id)))};
}
function recordActionReceipt(room,id,action,userId){
 if(!id)return;
 room.state.actionReceipts.push({id,userId:String(userId),action,at:new Date().toISOString()});
 if(room.state.actionReceipts.length>100)room.state.actionReceipts=room.state.actionReceipts.slice(-100);
}
const run=(fn,name)=>(async(req,res,next)=>{try{
 const room=await load(req);
 const actionId=String(req.get("Idempotency-Key")||"").trim();
 if(actionId.length>128)throw Error("Invalid action id");
 room.state.actionReceipts=room.state.actionReceipts||[];
 if(actionId&&room.state.actionReceipts.some(receipt=>receipt.id===actionId&&String(receipt.userId)===String(req.user._id))){
  return res.json({room,result:{duplicate:true},aiEvents:[]});
 }
 const result=fn(room.state,String(req.user._id),req.body);
 const aiEvents=[];
 if(name==="end-turn"){for(let i=0;i<8&&room.state.phase==="playing"&&room.state.players[room.state.turnIndex]?.isAI;i++){const bot=room.state.players[room.state.turnIndex];aiEvents.push(...runAiTurn(room.state,bot.userId,bot.aiDifficulty));}}
 if(actionId){room.state.actionReceipts.push({id:actionId,userId:String(req.user._id),action:name,at:new Date().toISOString()});if(room.state.actionReceipts.length>100)room.state.actionReceipts=room.state.actionReceipts.slice(-100);}
 await saveRoom(room,name);
 req.app.get("io")?.to(String(room._id)).emit("room:state",room);
 res.json({room,result,aiEvents});
 }catch(e){next(e);}});
r.post("/:id/roll",run((s,u)=>roll(s,u),"roll"));
r.post("/:id/purchase",run((s,u,b)=>buy(s,u,b.tileId),"purchase"));
r.post("/:id/business",run((s,u,b)=>build(s,u,b.tileId,b.businessType),"business"));
r.post("/:id/card",run((s,u,b)=>playCard(s,u,b.cardId),"card"));
r.post("/:id/end-turn",run((s,u)=>finishTurn(s,u),"end-turn"));
r.post("/:id/mortgage",run((s,u,b)=>mortgage(s,u,b.tileId),"mortgage"));
r.post("/:id/redeem",run((s,u,b)=>redeemMortgage(s,u,b.tileId),"redeem-mortgage"));
r.post("/:id/loan",run((s,u,b)=>takeLoan(s,u,b.amount),"loan"));
r.post("/:id/loan/repay",run((s,u,b)=>repayLoan(s,u,b.amount),"loan-repayment"));
r.post("/:id/debt/settle",run((s,u)=>settleDebt(s,u),"debt-settlement"));
r.post("/:id/bankruptcy",run((s,u)=>declareBankruptcy(s,u),"bankruptcy"));
r.post("/:id/auction",run((s,u,b)=>startAuction(s,u,b.tileId),"auction-start"));
r.post("/:id/auction/bid",run((s,u,b)=>bidAuction(s,u,b.amount),"auction-bid"));
r.post("/:id/auction/close",run((s,u)=>closeAuction(s,u),"auction-close"));
r.post("/:id/trade",async(req,res,next)=>{try{const room=await load(req);const receipt=actionReceipt(room,req);if(receipt.duplicate)return res.json({room,result:{duplicate:true}});const result=proposeTrade(room.state,String(req.user._id),req.body);recordActionReceipt(room,receipt.id,"trade-proposed",req.user._id);await saveRoom(room,"trade-proposed");req.app.get("io")?.to(String(room._id)).emit("room:state",room);res.json({room,result});}catch(e){next(e);}});
r.post("/:id/trade/:tradeId/respond",async(req,res,next)=>{try{const room=await load(req);if(typeof req.body.accept!=="boolean")throw Error("Trade response must be true or false");const receipt=actionReceipt(room,req);if(receipt.duplicate)return res.json({room,result:{duplicate:true}});const result=respondTrade(room.state,String(req.user._id),req.params.tradeId,req.body.accept);recordActionReceipt(room,receipt.id,"trade-response",req.user._id);await saveRoom(room,"trade-response");req.app.get("io")?.to(String(room._id)).emit("room:state",room);res.json({room,result});}catch(e){next(e);}});
r.get("/leaderboard",async(req,res,next)=>{try{const limit=Math.min(50,Math.max(1,Number(req.query.limit)||10));const users=await User.find().sort({rating:-1,gamesWon:-1,gamesPlayed:-1,createdAt:1}).limit(limit).select("username avatar rating gamesPlayed gamesWon");res.json(users.map((user,index)=>({rank:index+1,id:String(user._id),username:user.username,avatar:user.avatar,rating:user.rating,gamesPlayed:user.gamesPlayed,gamesWon:user.gamesWon})));}catch(e){next(e);}});
r.get("/:id/score",async(req,res,next)=>{try{const room=await load(req);res.json(room.state.players.map(p=>({userId:p.userId,name:p.name,cash:p.cash,netWorth:score(p,room.state.tiles)})).sort((a,b)=>b.netWorth-a.netWorth));}catch(e){next(e);}});
export default r;
