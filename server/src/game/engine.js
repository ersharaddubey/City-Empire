import crypto from "node:crypto";
import { BOARDS } from "./boards.js";
import { drawCard } from "./cards.js";

export const START_CASH = 15000;
const RENT_MULTIPLIERS = [1, 2, 4, 7, 10];
const BUSINESS_TYPES = ["house", "hotel", "mall", "factory", "airport", "port", "hospital", "entertainment"];
const playerOf = (s, id) => s.players.find(p => p.userId === String(id));
const currentPlayer = (s, id) => {
  if (s.phase !== "playing") throw Error("The match has not started");
  const p = s.players[s.turnIndex % s.players.length];
  if (!p || p.userId !== String(id)) throw Error("It is not your turn");
  if (p.bankrupt) throw Error("This player is bankrupt");
  return p;
};
const pay = (s, from, to, amount) => {
  const n = Math.max(0, Math.floor(amount));
  if (!Number.isFinite(n) || from.cash < n) throw Error("Insufficient CE balance");
  from.cash -= n;
  if (to) to.cash += n; else s.bank += n;
  return n;
};
const log = (s, event) => { s.log.push({ ...event, at: new Date().toISOString() }); if (s.log.length > 150) s.log.shift(); };

export const newGameState = (board, members, matchLength = "classic") => ({
  board, matchLength: ["quick","classic","empire"].includes(matchLength) ? matchLength : "classic",
  maxRounds: ({ quick: 10, classic: 25, empire: 50 })[matchLength] || 25,
  interestRate: 0.05, lastInterestRound: 1,
  turnIndex: 0, round: 1, bank: 1000000, lastDice: null, phase: members.length >= 2 ? "playing" : "waiting",
  players: members.map(m => ({ userId: String(m.userId), name: m.displayName || "Player", seat: m.seat, rating: Number(m.rating) || 1000, cash: START_CASH, position: 0, properties: [], businesses: [], cards: [], taxShield: 0, bankrupt: false, inJail: false, jailTurns: 0, loans: 0, mortgage: [], pendingDebt: null, extraTurnUsed: false })),
  tiles: BOARDS[board].map(t => ({ ...t })), log: [], winnerId: null, pendingAuction: null, trades: []
});
export const rollDice = () => [1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)];

function resolveLanding(s, p, tile, dice) {
  const event = { type: "roll", userId: p.userId, dice, tile: tile.name, position: p.position };
  if (["property", "transport"].includes(tile.type) && tile.ownerId && tile.ownerId !== p.userId && !tile.mortgaged) {
    const owner = playerOf(s, tile.ownerId);
    const multiplier = RENT_MULTIPLIERS[Math.min(tile.level || 0, 4)];
    const groupOwned = tile.group && s.tiles.filter(t => t.group === tile.group && t.type === "property").every(t => t.ownerId === tile.ownerId);
    const rentBonus = owner?.rentBonus || 1;
    const rent = Math.round(tile.rent * multiplier * (groupOwned ? 2 : 1) * rentBonus);
    if (owner?.rentBonus) owner.rentBonus = 1;
    const paid = Math.min(p.cash, rent);
    p.cash -= paid; if (owner) owner.cash += paid; else s.bank += paid;
    event.rentDue = rent; event.rentPaid = paid;
    if (paid < rent) { p.pendingDebt = { amount: rent - paid, creditorId: owner?.userId || null, reason: "rent" }; event.debtOutstanding = rent - paid; }
  } else if (["property", "transport"].includes(tile.type) && !tile.ownerId) event.purchaseAvailable = true;
  if (tile.type === "tax") { const amount = p.taxShield ? (p.taxShield--, 0) : tile.amount; const paid = Math.min(p.cash, amount); p.cash -= paid; s.bank += paid; event.taxPaid = paid;
    if (paid < amount) { p.pendingDebt = { amount: amount - paid, creditorId: null, reason: "tax" }; event.debtOutstanding = amount - paid; } }
  if (tile.type === "card") {
    const card = drawCard();
    if (p.cards.length < 3) { p.cards.push(card); event.card = card; }
    else event.cardDiscarded = card.name;
  }
  if (tile.type === "start") event.landedOnStart = true;
  if (tile.type === "goToJail") { p.position = 10; p.inJail = true; p.jailTurns = 0; event.sentToJail = true; }
  if (tile.type === "investment") { p.cash += 500; s.bank -= 500; event.investment = 500; }
  if (tile.type === "business") event.businessOpportunity = true;
  return event;
}
function applyCard(s, p, c) {
  if (c.effect === "cash") { p.cash += c.value; s.bank -= c.value; }
  else if (c.effect === "shield") p.taxShield++;
  else if (c.effect === "extra") p.extraTurn = true;
  else if (c.effect === "opponentTax") s.players.filter(x => x !== p && !x.bankrupt).forEach(x => { const n = Math.min(x.cash, c.value); x.cash -= n; p.cash += n; });
  else if (c.effect === "rent2") p.rentBonus = 2;
  else if (c.effect === "transport2") { p.cash += 500; s.bank -= 500; }
  else if (c.effect === "auction") p.auctionBonus = c.value;
  else if (c.effect === "jailFree") p.jailFree = true;
  else if (c.effect === "repair") { const fee = p.businesses.reduce((n,b) => n + b.level * 100, 0); pay(s,p,null,Math.min(p.cash,fee)); }
}
export function roll(s, userId, dice = rollDice()) {
  if (s.phase !== "playing") throw Error("Waiting for another player to join");
  const p = currentPlayer(s, userId);
  if (p.pendingDebt) throw Error("Resolve your outstanding debt before rolling");
  if (p.hasRolled) throw Error("You have already rolled this turn");
  if (p.inJail) {
    if (p.jailFree) { p.jailFree = false; p.inJail = false; }
    else if (p.jailTurns >= 2) { pay(s,p,null,500); p.inJail = false; }
    else if (dice[0] !== dice[1]) { p.jailTurns++; p.hasRolled = true; log(s,{type:"jail",userId:p.userId,jailTurns:p.jailTurns}); return {type:"jail",dice,message:"You are still in jail. Roll doubles or pay 500 CE."}; }
    else p.inJail = false;
  }
  if (!Array.isArray(dice) || dice.length !== 2 || dice.some(n => !Number.isInteger(n) || n < 1 || n > 6)) throw Error("Invalid dice");
  p.hasRolled = true;
  const total = dice[0] + dice[1], old = p.position;
  p.position = (old + total) % 40;
  if (old + total >= 40) { p.cash += 200; s.bank -= 200; }
  s.lastDice = dice;
  const event = resolveLanding(s,p,s.tiles[p.position],dice);
  if (old + total >= 40) event.startBonus = 200;
  event.total = total; log(s,event); return event;
}
export function buy(s, userId, tileId) {
  const p=currentPlayer(s,userId),t=s.tiles.find(x=>x.id===tileId);
  if(!p.hasRolled) throw Error("Roll the dice first");
  if(!t||!["property","transport"].includes(t.type)||t.ownerId||p.position!==t.position||s.pendingAuction?.tileId===tileId) throw Error("You can buy only the unowned property where you landed and not under auction");
  pay(s,p,null,t.price);t.ownerId=p.userId;p.properties.push(t.id);log(s,{type:"purchase",userId:p.userId,tileId,price:t.price});return s;
}
export function build(s,userId,tileId,type="house") {
  const p=currentPlayer(s,userId),t=s.tiles.find(x=>x.id===tileId);
  if(!t||t.ownerId!==p.userId||t.type!=="property"||t.mortgaged) throw Error("You must own an unmortgaged city");
  const group=s.tiles.filter(x=>x.group===t.group&&x.type==="property");
  if(!group.length||!group.every(x=>x.ownerId===p.userId)) throw Error("Own every city in this colour group before building");
  if(!BUSINESS_TYPES.includes(type)) throw Error("Invalid building type");
  if((t.level||0)>=4) throw Error("This city is fully developed");
  const cost=Math.round(t.price*(type==="house"?.5: type==="hotel"?1.5:.8));
  pay(s,p,null,cost);t.level=(t.level||0)+1;
  const b=p.businesses.find(x=>x.tileId===tileId);
  if(b){b.level=t.level;b.type=t.level===4?"hotel":type;}else p.businesses.push({tileId,type,level:t.level,maintenance:100*t.level});
  log(s,{type:"build",userId:p.userId,tileId,businessType:type,level:t.level,cost});return s;
}
export function mortgage(s,userId,tileId) {
 const p=currentPlayer(s,userId),t=s.tiles.find(x=>x.id===tileId);
 if(!t||t.ownerId!==p.userId||t.mortgaged||t.level) throw Error("Only an undeveloped owned property can be mortgaged");
 t.mortgaged=true;const value=Math.floor(t.price*.5);p.cash+=value;s.bank-=value;p.mortgage.push(tileId);log(s,{type:"mortgage",userId:p.userId,tileId,value});return s;
}
export function redeemMortgage(s,userId,tileId) {
 const p=currentPlayer(s,userId),t=s.tiles.find(x=>x.id===tileId);
 if(!t||t.ownerId!==p.userId||!t.mortgaged) throw Error("Property is not mortgaged to you");
 const cost=Math.ceil(t.price*.55);pay(s,p,null,cost);t.mortgaged=false;p.mortgage=p.mortgage.filter(x=>x!==tileId);log(s,{type:"redeem",userId:p.userId,tileId,cost});return s;
}
export function takeLoan(s,userId,amount) {
 const p=currentPlayer(s,userId),n=Math.floor(amount);
 if(![1000,2000,5000].includes(n)) throw Error("Choose a 1,000, 2,000 or 5,000 CE loan");
 if(p.loans+n>10000) throw Error("Loan limit is 10,000 CE");
 p.cash+=n;s.bank-=n;p.loans+=n;log(s,{type:"loan",userId:p.userId,amount:n});return s;
}
export function repayLoan(s,userId,amount) {
 const p=currentPlayer(s,userId),n=Math.floor(amount);
 if(n<=0||n>p.loans) throw Error("Invalid repayment amount");
 pay(s,p,null,n);p.loans-=n;log(s,{type:"loan_repayment",userId:p.userId,amount:n});return s;
}
export function settleDebt(s,userId) {
 const p=currentPlayer(s,userId),debt=p.pendingDebt;
 if(!debt||debt.amount<=0) throw Error("No outstanding debt to settle");
 if(p.cash<debt.amount) throw Error("Not enough CE to settle this debt. Take a loan, mortgage an eligible property, or declare bankruptcy.");
 const creditor=debt.creditorId?playerOf(s,debt.creditorId):null;
 pay(s,p,creditor,debt.amount);p.pendingDebt=null;
 log(s,{type:"debt_settled",userId:p.userId,amount:debt.amount,creditorId:debt.creditorId});return s;
}
export function declareBankruptcy(s,userId) {
 const p=currentPlayer(s,userId),debt=p.pendingDebt;
 if(!debt) throw Error("Bankruptcy is available only when you have an unpaid debt");
 const creditor=debt.creditorId?playerOf(s,debt.creditorId):null;
 for(const tile of s.tiles.filter(t=>t.ownerId===p.userId)){
   if(creditor){tile.ownerId=creditor.userId;if(!creditor.properties.includes(tile.id))creditor.properties.push(tile.id);}
   else {tile.ownerId=null;tile.level=0;tile.mortgaged=false;}
 }
 if(creditor){creditor.cash+=p.cash;creditor.businesses.push(...(p.businesses||[]));}else{s.bank+=p.cash;}
 s.trades=(s.trades||[]).filter(t=>String(t.fromUserId)!==p.userId&&String(t.toUserId)!==p.userId);
 if(s.pendingAuction){s.pendingAuction.bids=(s.pendingAuction.bids||[]).filter(b=>String(b.userId)!==p.userId);if(String(s.pendingAuction.highestBidder)===p.userId){const best=s.pendingAuction.bids.reduce((top,bid)=>bid.amount>(top?.amount||0)?bid:top,null);s.pendingAuction.highestBid=best?.amount||0;s.pendingAuction.highestBidder=best?.userId||null;}}
 p.cash=0;p.loans=0;p.properties=[];p.businesses=[];p.mortgage=[];p.cards=[];p.pendingDebt=null;p.bankrupt=true;
 log(s,{type:"bankruptcy",userId:p.userId,creditorId:creditor?.userId||null});
 const alive=s.players.filter(x=>!x.bankrupt);
 if(alive.length<=1){s.winnerId=alive[0]?.userId||null;s.phase="finished";}
 else {let next=s.turnIndex,guard=0;do{next=(next+1)%s.players.length;guard++;}while(s.players[next]?.bankrupt&&guard<s.players.length);if(next<=s.turnIndex){s.round++;chargeRoundInterest(s);}s.turnIndex=next;}
 return s;
}
export function startAuction(s,userId,tileId) {
 currentPlayer(s,userId);
 const t=s.tiles.find(x=>x.id===tileId);
 if(!t||t.ownerId||!["property","transport"].includes(t.type)||s.pendingAuction) throw Error("This property cannot be auctioned now");
 s.pendingAuction={tileId,highestBid:0,highestBidder:null,endsAfterRound:s.round+1,bids:[]};log(s,{type:"auction_started",tileId,userId});return s;
}
export function bidAuction(s,userId,amount) {
 if(s.phase!=="playing")throw Error("The match has not started");
 const p=playerOf(s,userId),a=s.pendingAuction;
 if(!p||p.bankrupt||!a) throw Error("No active auction");
 if(s.round>=a.endsAfterRound) throw Error("This auction has closed for new bids");
 const n=Math.floor(amount),discount=p.auctionBonus||0,payable=Math.ceil(n*(1-discount));
 if(n<=a.highestBid||payable>p.cash) throw Error("Bid must exceed the current bid and fit your cash balance");
 a.highestBid=n;a.highestBidder=p.userId;a.bids.push({userId:p.userId,amount:n});log(s,{type:"auction_bid",userId:p.userId,amount:n});return s;
}
export function closeAuction(s,userId) {
 currentPlayer(s,userId);const a=s.pendingAuction;if(!a) throw Error("No active auction");
 if(s.round<a.endsAfterRound) throw Error("Auction is still open for bids");
 if(a.highestBidder){const p=playerOf(s,a.highestBidder),t=s.tiles.find(x=>x.id===a.tileId);const payable=Math.ceil(a.highestBid*(1-(p.auctionBonus||0)));pay(s,p,null,payable);p.auctionBonus=0;t.ownerId=p.userId;p.properties.push(t.id);}
 log(s,{type:"auction_closed",tileId:a.tileId,winnerId:a.highestBidder,amount:a.highestBid});s.pendingAuction=null;return s;
}
export function proposeTrade(s,userId,offer) {
 if(s.phase!=="playing")throw Error("The match has not started");
 const from=playerOf(s,userId),to=playerOf(s,offer.toUserId);
 if(!from||!to||from===to||from.bankrupt||to.bankrupt) throw Error("Invalid trade partner");
 if(!Array.isArray(offer.giveProperties||[])||!Array.isArray(offer.takeProperties||[])) throw Error("Trade properties must be lists");
 const give=[...new Set(offer.giveProperties||[])],take=[...new Set(offer.takeProperties||[])];
 if(give.some(id=>!s.tiles.some(t=>t.id===id&&t.ownerId===from.userId))||take.some(id=>!s.tiles.some(t=>t.id===id&&t.ownerId===to.userId))) throw Error("Trade includes property you do not own");
 const giveCash=Number(offer.giveCash??0),takeCash=Number(offer.takeCash??0);
 if(!Number.isFinite(giveCash)||!Number.isFinite(takeCash)||giveCash<0||takeCash<0) throw Error("Trade cash amounts must be valid non-negative numbers");
 const trade={id:crypto.randomUUID(),fromUserId:from.userId,toUserId:to.userId,giveProperties:give,takeProperties:take,giveCash:Math.floor(giveCash),takeCash:Math.floor(takeCash),status:"pending"};
 if(from.cash<trade.giveCash||to.cash<trade.takeCash) throw Error("Insufficient cash for trade");
 if(!give.length&&!take.length&&!trade.giveCash&&!trade.takeCash) throw Error("Trade offer must include cash or property");
 s.trades.push(trade);log(s,{type:"trade_proposed",tradeId:trade.id});return trade;
}
export function respondTrade(s,userId,tradeId,accept) {
 if(s.phase!=="playing")throw Error("The match has not started");
 const tr=s.trades.find(x=>x.id===tradeId&&x.status==="pending");
 if(!tr||tr.toUserId!==String(userId)) throw Error("Trade not found");
 if(accept){
   const a=playerOf(s,tr.fromUserId),b=playerOf(s,tr.toUserId);
   if(!a||!b||a.bankrupt||b.bankrupt||a.cash<tr.giveCash||b.cash<tr.takeCash) throw Error("Trade is no longer affordable");
   if(tr.giveProperties.some(id=>!s.tiles.some(t=>t.id===id&&t.ownerId===a.userId))||tr.takeProperties.some(id=>!s.tiles.some(t=>t.id===id&&t.ownerId===b.userId))) throw Error("Trade property ownership changed; offer is no longer valid");
   tr.status="accepted";pay(s,a,b,tr.giveCash);pay(s,b,a,tr.takeCash);
   for(const id of tr.giveProperties){const t=s.tiles.find(x=>x.id===id);t.ownerId=b.userId;a.properties=a.properties.filter(x=>x!==id);b.properties.push(id);}
   for(const id of tr.takeProperties){const t=s.tiles.find(x=>x.id===id);t.ownerId=a.userId;b.properties=b.properties.filter(x=>x!==id);a.properties.push(id);}
 } else tr.status="rejected";
 log(s,{type:"trade_"+tr.status,tradeId});return tr;
}
export function playCard(s,userId,cardId) {
 const p=currentPlayer(s,userId),i=p.cards.findIndex(c=>c.id===cardId);if(i<0)throw Error("Card not found");
 const [c]=p.cards.splice(i,1);applyCard(s,p,c);log(s,{type:"card",userId:p.userId,card:c.name});return s;
}
function chargeRoundInterest(s) {
 if(s.lastInterestRound===s.round)return;
 const rate=Number.isFinite(s.interestRate)?s.interestRate:0.05;
 for(const player of s.players){
  if(player.bankrupt||!player.loans)continue;
  const interest=Math.ceil(player.loans*rate);
  const paid=Math.min(player.cash,interest);
  player.cash-=paid;s.bank+=paid;
  if(paid<interest){const outstanding=interest-paid;player.pendingDebt=player.pendingDebt?{...player.pendingDebt,amount:player.pendingDebt.amount+outstanding}:{amount:outstanding,creditorId:null,reason:"loan_interest"};}
  log(s,{type:"loan_interest",userId:player.userId,amount:interest,paid,outstanding:interest-paid});
 }
 s.lastInterestRound=s.round;
}

export function finishTurn(s,userId) {
 if(s.phase!=="playing")throw Error("The match has not started");
 const p=currentPlayer(s,userId);if(p.pendingDebt)throw Error("Settle your outstanding debt or declare bankruptcy before ending your turn");if(!p.hasRolled)throw Error("Roll the dice before ending your turn");
 const maintenanceDue=p.businesses.reduce((sum,b)=>sum+(b.maintenance||0),0);
 const maintenancePaid=Math.min(p.cash,maintenanceDue);
 p.cash-=maintenancePaid;s.bank+=maintenancePaid;
 if(maintenancePaid<maintenanceDue){const outstanding=maintenanceDue-maintenancePaid;p.pendingDebt=p.pendingDebt?{...p.pendingDebt,amount:p.pendingDebt.amount+outstanding}:{amount:outstanding,creditorId:null,reason:"maintenance"};}
 p.hasRolled=false;const alive=s.players.filter(x=>!x.bankrupt);
 if(alive.length<=1){s.winnerId=alive[0]?.userId||null;s.phase="finished";}
 else if (p.extraTurn && !p.extraTurnUsed) { p.extraTurn = false; p.extraTurnUsed = true; log(s,{type:"extra_turn",userId:p.userId}); }
 else { p.extraTurn = false; p.extraTurnUsed = false; let next=s.turnIndex,guard=0;do{next=(next+1)%s.players.length;guard++;}while(s.players[next]?.bankrupt&&guard<s.players.length);if(next<=s.turnIndex){s.round++;chargeRoundInterest(s);}s.turnIndex=next;
   if(s.round>(s.maxRounds||25)){const ranked=alive.map(player=>({player,value:score(player,s.tiles)})).sort((a,b)=>b.value-a.value);s.winnerId=ranked[0]?.player.userId||null;s.phase="finished";s.finalStandings=ranked.map((entry,index)=>({rank:index+1,userId:entry.player.userId,name:entry.player.name,netWorth:entry.value}));}
 }
 log(s,{type:"turn_end",userId:p.userId,round:s.round});return s;
}
export const score=(p,tiles)=>p.cash-p.loans-(p.pendingDebt?.amount||0)+p.properties.reduce((n,id)=>{const t=tiles.find(x=>x.id===id);return n+(t?.mortgaged?0:(t?.price||0)*(1+(t?.level||0)*.5));},0);
