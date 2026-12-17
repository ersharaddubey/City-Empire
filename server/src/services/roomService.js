import crypto from "node:crypto";
import mongoose from "mongoose";
import Room from "../models/Room.js";
import {newGameState} from "../game/engine.js";
const expires=()=>new Date(Date.now()+Number(process.env.ROOM_TTL_DAYS||30)*86400000);
const code=()=>crypto.randomBytes(3).toString("hex").toUpperCase();

export async function createRoom({board,mode,user}){
 const members=[{userId:user._id,seat:0,displayName:user.username,kind:"human"}];
 const room=new Room({roomCode:code(),matchId:crypto.randomUUID(),board,mode,branchId:crypto.randomUUID(),members,state:newGameState(board,members),expiresAt:expires()});
 await room.save();return room;
}
export async function joinRoom(roomCode,user){
 const room=await Room.findOne({roomCode,status:{$in:["waiting","active"]}});
 if(!room)throw Error("Room not found");
 if(room.members.some(m=>String(m.userId)===String(user._id)&&m.status==="active"))return room;
 if(room.members.filter(m=>m.status==="active").length>=4)throw Error("Room full");
 const seat=[0,1,2,3].find(n=>!room.members.some(m=>m.seat===n));
 room.members.push({userId:user._id,seat,displayName:user.username});
 room.status="active";room.state=newGameState(room.board,room.members);
 room.lastActivityAt=new Date();room.expiresAt=expires();await room.save();return room;
}

// Explicit quit forks the current state. The quitter stays active in the parent;
// every survivor is marked left there and becomes active only in the child.
export async function quitAndClone(id,userId){
 const session=await mongoose.startSession();let child=null;
 try{
  await session.withTransaction(async()=>{
   const parent=await Room.findById(id).session(session);
   if(!parent)throw Error("Room not found");
   const active=parent.members.filter(m=>m.status==="active");
   const quitter=active.find(m=>String(m.userId)===String(userId));
   if(!quitter)throw Error("No active membership");
   const survivors=active.filter(m=>String(m.userId)!==String(userId));
   parent.lastActivityAt=new Date();parent.expiresAt=expires();
   if(!survivors.length){parent.status="active";await parent.save({session});return;}
   const snapshot=JSON.parse(JSON.stringify(parent.state));
   for(const member of survivors)member.status="left";
   await parent.save({session});
   const quitterId=String(userId);
   snapshot.players=snapshot.players.filter(p=>String(p.userId)!==quitterId);
   snapshot.tiles=snapshot.tiles.map(t=>t.ownerId===quitterId?{...t,ownerId:null,level:0}:t);
   snapshot.players.forEach(p=>{p.properties=p.properties.filter(tileId=>snapshot.tiles.some(t=>t.id===tileId&&t.ownerId===p.userId));p.businesses=p.businesses.filter(b=>snapshot.tiles.some(t=>t.id===b.tileId&&t.ownerId===p.userId));});
   snapshot.turnIndex=Math.max(0,Math.min(snapshot.turnIndex,snapshot.players.length-1));
   child=new Room({
    roomCode:code(),matchId:parent.matchId,board:parent.board,mode:parent.mode,status:"active",
    parentRoomId:parent._id,branchId:crypto.randomUUID(),branchDepth:parent.branchDepth+1,
    members:survivors.map(m=>({userId:m.userId,seat:m.seat,displayName:m.displayName,kind:m.kind,status:"active"})),
    state:snapshot,version:parent.version+1,lastActivityAt:new Date(),expiresAt:expires(),
    history:[{type:"branch_created",parentRoomId:parent._id,removedPlayerId:quitterId}]
   });
   await child.save({session});
  });
  return child;
 }finally{await session.endSession();}
}
export async function resumeRoom(userId){
 return Room.findOne({members:{$elemMatch:{userId,status:"active"}},status:{$in:["waiting","active"]},expiresAt:{$gt:new Date()}}).sort({lastActivityAt:-1});
}
export async function saveRoom(room,action){
 room.version++;room.lastActivityAt=new Date();room.expiresAt=expires();
 room.history.push({action,version:room.version,at:new Date()});await room.save();return room;
}