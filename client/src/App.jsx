import { useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";

const API = import.meta.env.VITE_API_URL || "http://localhost:5001/api";
const SOCKET_URL = API.replace(/\/api\/?$/, "");
const money = (n = 0) => new Intl.NumberFormat("en-IN").format(n);
const tilePosition = (i) => {
  if (i === 0) return [11, 11];
  if (i <= 9) return [11, 11 - i];
  if (i === 10) return [11, 1];
  if (i <= 19) return [21 - i, 1];
  if (i === 20) return [1, 1];
  if (i <= 29) return [1, i - 19];
  if (i === 30) return [1, 11];
  return [i - 29, 11];
};

export default function App() {
  const [token, setToken] = useState(localStorage.getItem("ce-token") || "");
  const [user, setUser] = useState(null);
  const [mode, setMode] = useState("login");
  const [form, setForm] = useState({ username: "", email: "", password: "" });
  const [board, setBoard] = useState("india");
  const [matchLength, setMatchLength] = useState("classic");
  const [room, setRoom] = useState(null);
  const [roomCode, setRoomCode] = useState("");
  const [leaderboard, setLeaderboard] = useState([]);
  const [recentMatches, setRecentMatches] = useState([]);
  const [selected, setSelected] = useState(null);
  const [tradeTargetId, setTradeTargetId] = useState("");
  const [tradeGivePropertyId, setTradeGivePropertyId] = useState("");
  const [tradeTakePropertyId, setTradeTakePropertyId] = useState("");
  const [tradeGiveCash, setTradeGiveCash] = useState("0");
  const [tradeTakeCash, setTradeTakeCash] = useState("0");
  const [notice, setNotice] = useState("");
  const [chatMessages, setChatMessages] = useState([]);
  const [chatInput, setChatInput] = useState("");
  const [chatReactions, setChatReactions] = useState([]);
  const socketRef = useRef(null);
  const [busy, setBusy] = useState(false);

  async function api(path, opts = {}) {
    const res = await fetch(API + path, {
      ...opts,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}), ...opts.headers }
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || "Request failed");
    return data;
  }

  useEffect(() => {
    if (!token) return;
    api("/auth/me").then(setUser).catch(() => { localStorage.removeItem("ce-token"); setToken(""); });
  }, [token]);

  useEffect(() => {
    const inviteCode = new URLSearchParams(window.location.search).get("room");
    if (inviteCode) setRoomCode(inviteCode.trim().toUpperCase().slice(0, 6));
  }, []);

  useEffect(() => {
    if (!token || !user) return;
    api("/game/leaderboard?limit=10").then(setLeaderboard).catch(() => setLeaderboard([]));
    api("/rooms/history?limit=10").then(setRecentMatches).catch(() => setRecentMatches([]));
  }, [token, user?.id]);

  useEffect(() => {
    setChatMessages(room?.chat || []);
    setChatReactions([]);
  }, [room?._id]);

  useEffect(() => {
    if (!room?._id || !token) return;
    const socket = io(SOCKET_URL, { auth: { token } });
    socketRef.current = socket;
    let chatInitialized = false;
    socket.on("connect", () => { chatInitialized = false; socket.emit("room:join", { roomId: room._id }); });
    socket.on("room:branch", (nextRoom) => { setRoom(nextRoom); setChatMessages(nextRoom.chat || []); });
    socket.on("room:state", (latest) => {
      if (String(latest?._id) === String(room._id)) { setRoom(latest); if (!chatInitialized) { setChatMessages(latest.chat || []); chatInitialized = true; } if (latest.state?.phase === "finished") { api("/auth/me").then(setUser).catch(() => {}); api("/game/leaderboard?limit=10").then(setLeaderboard).catch(() => {}); api("/rooms/history?limit=10").then(setRecentMatches).catch(() => {}); } }
    });
    socket.on("room:chat", (message) => setChatMessages(items => [...items.filter(item => item.id !== message.id), message].slice(-100)));
    socket.on("room:reaction", (reaction) => setChatReactions(items => [...items.slice(-5), reaction]));
    socket.on("game:error", (error) => setNotice(error?.message || "Live connection error"));
    return () => {
      socket.off("room:state");
      socket.off("room:branch");
      socket.off("game:error");
      socket.off("room:chat");
      socket.off("room:reaction");
      if (socketRef.current === socket) socketRef.current = null;
      socket.disconnect();
    };
  }, [room?._id, token]);

  function sendChat(e) {
    e.preventDefault();
    const message = chatInput.trim();
    if (!message || !room?._id) return;
    if (!socketRef.current?.connected) { setNotice("Live chat is reconnecting. Try again in a moment."); return; }
    socketRef.current.emit("room:chat", { roomId: room._id, message });
    setChatInput("");
  }

  function sendReaction(reaction) {
    if (socketRef.current?.connected && room?._id) socketRef.current.emit("room:reaction", { roomId: room._id, reaction });
  }

  async function run(fn, success) {
    setBusy(true);
    try { await fn(); if (success) setNotice(success); }
    catch (e) { setNotice(e.message); }
    finally { setBusy(false); }
  }

  async function auth(e) {
    e.preventDefault();
    await run(async () => {
      const data = await api("/auth/" + mode, { method: "POST", body: JSON.stringify(form) });
      localStorage.setItem("ce-token", data.token); setToken(data.token); setUser(data.user);
    });
  }

  async function createRoom() {
    await run(async () => { const r = await api("/rooms", { method: "POST", body: JSON.stringify({ board, mode: "online", matchLength }) }); setRoom(r); setSelected(null); }, "Your game board is ready.");
  }
  async function joinRoom() {
    await run(async () => { const r = await api("/rooms/" + roomCode.trim().toUpperCase() + "/join", { method: "POST", body: "{}" }); setRoom(r); setSelected(null); }, "Joined the city table.");
  }
  async function resume() {
    await run(async () => { const r = await api("/rooms/resume"); setRoom(r); setSelected(null); }, "Saved game loaded.");
  }

  async function copyRoomCode() {
    if (!room?.roomCode) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(room.roomCode);
      setNotice("Room code copied: " + room.roomCode);
    } catch {
      window.prompt("Copy this City Empire room code:", room.roomCode);
    }
  }

  async function shareRoom() {
    if (!room?.roomCode) return;
    const inviteUrl = new URL(window.location.href);
    inviteUrl.searchParams.set("room", room.roomCode);
    const shareData = { title: "Join my City Empire game", text: "Join my City Empire table with room code " + room.roomCode, url: inviteUrl.toString() };
    const inviteMessage = shareData.text + "\n" + shareData.url;
    try {
      if (navigator.share) {
        await navigator.share(shareData);
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(inviteMessage);
        setNotice("Invite link copied. Send it to your friends.");
      } else {
        window.prompt("Copy this City Empire invite:", inviteMessage);
      }
    } catch (error) {
      if (error?.name !== "AbortError") window.prompt("Copy this City Empire invite:", inviteMessage);
    }
  }
  async function game(action, body = {}) {
    await run(async () => { const data = await api("/game/" + room._id + "/" + action, { method: "POST", body: JSON.stringify(body), headers: { "Idempotency-Key": crypto.randomUUID() } }); setRoom(data.room); if (data.room?.state?.phase === "finished") { api("/auth/me").then(setUser).catch(() => {}); api("/game/leaderboard?limit=10").then(setLeaderboard).catch(() => {}); api("/rooms/history?limit=10").then(setRecentMatches).catch(() => {}); } if (data.result?.duplicate) setNotice("This action was already applied."); else if (action === "roll" && data.result?.dice) setNotice("Dice: " + data.result.dice.join(" + ") + " · " + data.result.tile); setSelected(null); });
  }
  async function quit() {
    await run(async () => { const d = await api("/rooms/" + room._id + "/quit", { method: "POST", body: "{}" }); setRoom(d.childRoom || null); }, "Room branch updated.");
  }

  async function respondTrade(tradeId, accept) {
    await run(async () => {
      const data = await api("/game/" + room._id + "/trade/" + tradeId + "/respond", {
        method: "POST",
        body: JSON.stringify({ accept }),
        headers: { "Idempotency-Key": crypto.randomUUID() }
      });
      setRoom(data.room);
    }, accept ? "Trade accepted." : "Trade declined.");
  }

  async function addAI(difficulty) {
    await run(async () => {
      const data = await api("/rooms/" + room._id + "/ai-fill", {
        method: "POST",
        body: JSON.stringify({ difficulty, count: 1 })
      });
      setRoom(data.room);
      setNotice((data.created || []).map(bot => bot.name + " joined (" + bot.difficulty + ")").join(", ") || "No open seats for AI.");
    });
  }

  const players = room?.state?.players || [];
  const current = players.length ? players[room.state.turnIndex % players.length] : null;
  const me = players.find(p => String(p.userId) === String(user?._id || user?.id));
  const selectedTile = selected == null ? null : room?.state?.tiles?.find(t => t.position === selected);
  const owned = useMemo(() => room?.state?.tiles?.filter(t => t.ownerId && players.some(p => p.userId === t.ownerId)) || [], [room, players]);
  const myTurn = room?.state?.phase === "playing" && current && me && String(current.userId) === String(me.userId);
  const tileOwner = (tile) => players.find(p => String(p.userId) === String(tile.ownerId));

  if (!token || !user) return <main className="auth"><section className="auth-card"><div className="brand-mark">CE</div><p className="eyebrow">YOUR CITY. YOUR EMPIRE.</p><h1>Build a legacy<br/><span>that lasts.</span></h1><p className="muted">Buy cities, grow businesses and build your empire with up to four players.</p><form onSubmit={auth}>{mode === "register" && <input placeholder="Player name" required value={form.username} onChange={e => setForm({ ...form, username: e.target.value })}/>}<input type="email" placeholder="Email address" required value={form.email} onChange={e => setForm({ ...form, email: e.target.value })}/><input type="password" placeholder="Password (8+ characters)" required value={form.password} onChange={e => setForm({ ...form, password: e.target.value })}/><button className="primary" disabled={busy}>{mode === "login" ? "Enter the empire" : "Create account"}</button></form><button className="text-button" onClick={() => setMode(mode === "login" ? "register" : "login")}>{mode === "login" ? "New player? Create account" : "Already registered? Sign in"}</button>{notice && <p className="notice">{notice}</p>}</section></main>;

  return <main className="app-shell">
    <header className="topbar"><div className="brand"><div className="brand-mark small">CE</div><div><b>CITY EMPIRE</b><small>PLAY SMART. BUILD BIG.</small></div></div><div className="top-user"><span className="online-dot"/>{user.username || "Player"}<button className="text-button" onClick={() => { localStorage.removeItem("ce-token"); setToken(""); setUser(null); setRoom(null); }}>Sign out</button></div></header>

    {!room ? <><section className="welcome"><div><p className="eyebrow">THE WORLD IS YOUR BOARD</p><h1>Build your <span>empire.</span></h1><p className="muted">Choose a map, create a table or join your friends.</p></div><div className="welcome-stats"><b>4</b><span>PLAYERS PER TABLE</span><b>40</b><span>TILES PER BOARD</span></div></section>
      <section className="lobby-grid"><div className="panel"><p className="eyebrow">NEW GAME</p><h2>Choose your board</h2><div className="board-choice"><button className={board === "india" ? "chosen" : ""} onClick={() => setBoard("india")}>🇮🇳 India Empire</button><button className={board === "world" ? "chosen" : ""} onClick={() => setBoard("world")}>🌍 World Empire</button></div><p className="eyebrow match-label">MATCH LENGTH</p><div className="board-choice match-choice"><button className={matchLength === "quick" ? "chosen" : ""} onClick={() => setMatchLength("quick")}>Quick · 10 rounds</button><button className={matchLength === "classic" ? "chosen" : ""} onClick={() => setMatchLength("classic")}>Classic · 25 rounds</button><button className={matchLength === "empire" ? "chosen" : ""} onClick={() => setMatchLength("empire")}>Empire · 50 rounds</button></div><button className="primary wide" disabled={busy} onClick={createRoom}>＋ Create new table</button><button className="secondary wide" disabled={busy} onClick={resume}>↻ Continue saved game</button></div>
      <div className="panel join-panel"><p className="eyebrow">PLAY WITH FRIENDS</p><h2>Join a table</h2><p className="muted">Enter the 6-character room code shared by the host.</p><input maxLength={6} placeholder="ROOM CODE" value={roomCode} onChange={e => setRoomCode(e.target.value.toUpperCase())}/><button className="secondary wide" disabled={busy || roomCode.trim().length < 6} onClick={joinRoom}>Join game →</button><div className="feature-pills"><span>Live turn updates</span><span>Shared city market</span><span>Saved progress</span></div></div></section>
      <section className="panel achievements-panel"><p className="eyebrow">YOUR ACHIEVEMENTS</p><h2>Empire milestones</h2>{user?.achievements?.length ? <div className="achievement-list">{user.achievements.map(id=><span className="achievement-badge" key={id}>{({first_match:"First Match",first_victory:"First Victory",empire_builder:"Empire Builder",property_collector:"Property Collector",debt_free:"Debt Free"})[id]||id}</span>)}</div> : <p className="muted">Play matches to unlock your first achievement.</p>}</section>
      <section className="panel match-history-panel"><div className="section-head"><div><p className="eyebrow">YOUR MATCH HISTORY</p><h2>Recent empires</h2></div></div>{recentMatches.length ? recentMatches.map(match=><div className="history-row" key={match.roomId}><div><b>{match.board==="india"?"India":"World"} · {String(match.matchLength).toUpperCase()}</b><small>{match.winnerName} won · {new Date(match.completedAt).toLocaleDateString()}</small></div><strong>{match.standings?.[0]?.netWorth ? "₹"+money(match.standings[0].netWorth)+" CE" : "Completed"}</strong></div>) : <p className="muted">Your completed matches will appear here.</p>}</section>
      <section className="panel leaderboard-panel"><div className="section-head"><div><p className="eyebrow">GLOBAL RANKINGS</p><h2>Top City Builders</h2></div><span className="seat-count">All-time</span></div>{leaderboard.length ? leaderboard.map(player=><div className="player-row" key={player.id}><span className="player-avatar">#{player.rank}</span><div className="player-info"><b>{player.username}</b><small>{player.gamesWon} wins · {player.gamesPlayed} matches</small></div><strong>{player.rating} ELO</strong></div>) : <p className="muted">Complete matches to appear on the leaderboard.</p>}</section>
    </> : <>
      <div className="game-heading"><div><p className="eyebrow">{room.board === "india" ? "🇮🇳 INDIA EMPIRE" : "🌍 WORLD EMPIRE"} · {String(room.matchLength || "classic").toUpperCase()} · ROOM {room.roomCode}</p><h1>City <span>board</span></h1><div className="room-invite-actions"><span className="seat-count">{players.length}/4 players · {4 - players.length} seats open</span><button className="secondary" onClick={copyRoomCode}>Copy code</button><button className="primary" onClick={shareRoom}>Share invite</button></div></div><div className="turn-indicator"><span className="online-dot"/><div><small>{room.state.phase === "finished" ? "MATCH COMPLETE" : room.state.phase === "waiting" ? "WAITING FOR PLAYER" : "NOW PLAYING"}</small><b>{room.state.phase === "finished" ? (players.find(p => p.userId === room.state.winnerId)?.name || "Match ended") + " wins" : room.state.phase === "waiting" ? "Invite a friend or add AI" : current?.name || "Waiting for player"}</b></div></div></div>
      {room.state.phase === "finished" && <section className="panel final-standings"><p className="eyebrow">MATCH COMPLETE</p><h2>{players.find(p => p.userId === room.state.winnerId)?.name || "Winner"} takes the empire</h2>{(room.state.finalStandings || players.filter(p => !p.bankrupt).map(p => ({ userId:p.userId, name:p.name, netWorth:p.cash-(p.loans||0)+p.properties.reduce((sum,id)=>{const tile=room.state.tiles.find(t=>t.id===id);return sum+(tile?.mortgaged?0:(tile?.price||0)*(1+(tile?.level||0)*0.5));},0)})).sort((a,b)=>b.netWorth-a.netWorth)).map((p,i)=><div className="player-row" key={p.userId}><b>#{p.rank || i+1} · {p.name}</b><strong>₹{money(p.netWorth)} CE</strong></div>)}</section>}
      <section className="game-layout">
        <div className="board-wrap"><div className="board-grid">{room.state.tiles.map((tile, i) => { const [row, col] = tilePosition(i); const owner = tileOwner(tile); const activeHere = players.filter(p => p.position === i); return <button key={tile.id} className={"tile tile-" + tile.type + (selected === i ? " selected" : "") + (owner ? " owned" : "")} style={{ gridRow: row, gridColumn: col, "--tile-accent": owner ? "#e6ad4e" : "#6d86a8" }} onClick={() => setSelected(i)}><span className="tile-index">{String(i + 1).padStart(2, "0")}</span><b>{tile.name}</b>{tile.price ? <small>₹{money(tile.price)} CE</small> : tile.amount ? <small>Pay ₹{money(tile.amount)}</small> : <small>{tile.type.toUpperCase()}</small>}{owner && <em>{owner.name}</em>}{tile.level > 0 && <i>LV {tile.level}</i>}{activeHere.length > 0 && <span className="tokens">{activeHere.map(p => <span key={p.userId} title={p.name}>{p.name.slice(0, 1).toUpperCase()}</span>)}</span>}</button>; })}<div className="board-center"><div className="center-brand">CITY <span>EMPIRE</span></div><p className="center-sub">{room.board === "india" ? "INDIA CITY CIRCUIT" : "GLOBAL CITY CIRCUIT"}</p><div className="dice-display" key={`${room.state.round || 1}-${room.state.turnIndex || 0}-${(room.state.lastDice || []).join("-")}`} aria-label={room.state.lastDice ? `Dice: ${room.state.lastDice.join(" and ")}` : "Dice ready"}>{(room.state.lastDice || [0, 0]).map((value, index) => <span className="dice-face" key={index}>{["⚄", "⚀", "⚁", "⚂", "⚃", "⚄", "⚅"][Number(value)] || "⚄"}</span>)}</div><div className="center-turn"><small>ROUND {room.state.round || 1} / {room.state.maxRounds || 25}</small><b>{room.state.phase === "finished" ? "Final standings" : room.state.phase === "waiting" ? "Waiting for player" : (current?.name || "—") + "'s turn"}</b></div><button className="primary roll-button" disabled={busy || !myTurn || room.state.phase !== "playing"} onClick={() => game("roll")}>🎲 Roll dice</button><small className="center-hint">{room.state.phase === "waiting" ? "Invite a friend or add an AI opponent" : myTurn ? "Your move — roll to travel" : "Waiting for the active player"}</small></div></div></div>
        <aside className="game-sidebar">
          <section className="panel bank-panel"><p className="eyebrow">CITY EMPIRE BANK</p><div className="bank-total"><span>YOUR CASH</span><b>₹{money(me?.cash || 0)} <small>CE</small></b></div><div className="bank-row"><span>Bank reserve</span><b>₹{money(room.state.bank)}</b></div><div className="bank-row"><span>Properties owned</span><b>{me?.properties?.length || 0}</b></div><div className="bank-row"><span>Outstanding loans</span><b>₹{money(me?.loans || 0)}</b></div><div className="bank-row"><span>Business assets</span><b>{me?.businesses?.length || 0}</b></div><div className="bank-row"><span>Maintenance / turn</span><b>₹{money((me?.businesses || []).reduce((sum,b) => sum + (b.maintenance || 0), 0))}</b></div></section>
          <section className="panel players-panel"><div className="section-head"><div><p className="eyebrow">THE TABLE</p><h3>Players <span>{players.length}/4</span></h3></div><span className="seat-count">{4 - players.length} seats open</span></div>{players.map((p, i) => <div className={"player-row " + (current?.userId === p.userId ? "active-player" : "")} key={p.userId}><span className="player-avatar">{p.name.slice(0, 1).toUpperCase()}</span><div className="player-info"><b>{p.name}</b><small>Tile {p.position + 1} · {p.properties?.length || 0} cities</small></div><strong>₹{money(p.cash)}</strong></div>)}{Array.from({ length: Math.max(0, 4 - players.length) }, (_, seat) => <div className="player-row empty-seat" key={"open-seat-" + seat}><span className="player-avatar">＋</span><div className="player-info"><b>Open seat</b><small>Share the room code or add an AI player</small></div></div>)}</section>
          <section className="panel ai-panel"><p className="eyebrow">COMPUTER OPPONENTS</p><h3>Add an AI player</h3><p className="muted">Choose a difficulty. You can add up to three computer players.</p><div className="tool-actions"><button className="secondary" disabled={busy || players.length>=4 || room.mode==="offline" || room.state.phase==="finished"} onClick={() => addAI("easy")}>Easy AI</button><button className="secondary" disabled={busy || players.length>=4 || room.mode==="offline"} onClick={() => addAI("medium")}>Medium AI</button><button className="secondary" disabled={busy || players.length>=4 || room.mode==="offline"} onClick={() => addAI("hard")}>Hard AI</button></div></section>
          {me?.pendingDebt && <section className="panel debt-panel"><p className="eyebrow">PAYMENT REQUIRED</p><h3>Outstanding debt · ₹{money(me.pendingDebt.amount)} CE</h3><p className="muted">Use available cash, take a bank loan or mortgage an eligible city. If you cannot pay, declare bankruptcy.</p><div className="tool-actions"><button className="primary" disabled={busy || !myTurn || me.cash < me.pendingDebt.amount} onClick={() => game("debt/settle")}>Settle debt</button><button className="danger" disabled={busy || !myTurn} onClick={() => { if(window.confirm("Declare bankruptcy? Your assets will be transferred to the creditor or returned to the bank.")) game("bankruptcy"); }}>Declare bankruptcy</button></div></section>}
          <section className="panel cards-panel"><p className="eyebrow">YOUR HAND</p><h3>Action cards <span>{me?.cards?.length || 0}/3</span></h3>{me?.cards?.length ? me.cards.map(card => <div className="player-row" key={card.id}><div className="player-info"><b>{card.name}</b><small>Play this card for its effect</small></div><button className="secondary" disabled={busy || !myTurn} onClick={() => game("card", { cardId: card.id })}>Play</button></div>) : <p className="muted">Land on a card tile to collect an action card.</p>}</section>
          <section className="panel action-panel"><p className="eyebrow">CITY MARKET</p><h3>{selectedTile ? selectedTile.name : "Select a tile"}</h3>{selectedTile ? <><p className="muted">{selectedTile.type.toUpperCase()} {selectedTile.price ? "· Price ₹" + money(selectedTile.price) : ""}</p>{tileOwner(selectedTile) ? <p className="owner-note">Owned by {tileOwner(selectedTile).name} · Level {selectedTile.level || 0}</p> : selectedTile.price ? <button className="primary wide" disabled={busy || !myTurn || !me?.hasRolled || me?.position !== selectedTile.position} onClick={() => game("purchase", { tileId: selectedTile.id })}>Buy for ₹{money(selectedTile.price)}</button> : <p className="muted">Special tile — its effect resolves when a player lands here.</p>}{tileOwner(selectedTile)?.userId === me?.userId && selectedTile.type === "property" && <div className="tool-actions">{["house","hotel","mall","factory","airport","port","hospital","entertainment"].map(type => <button className="secondary" key={type} disabled={busy || !myTurn || room.state.phase === "finished"} onClick={() => game("business", { tileId: selectedTile.id, businessType: type })}>Build {type}</button>)}</div>}</> : <p className="muted">Tap any city or special tile on the board to see its price, owner and available action.</p>}<button className="secondary wide" disabled={busy || !myTurn || Boolean(me?.pendingDebt) || room.state.phase !== "playing"} onClick={() => game("end-turn")}>End turn →</button><button className="danger wide" disabled={busy} onClick={quit}>Leave & clone room</button></section>
        </aside>
      </section>
      <section className="panel economy-tools">
        <div><p className="eyebrow">BANK SERVICES</p><h3>Loans & property finance</h3><p className="muted">Loan options: 1,000 / 2,000 / 5,000 CE. Maximum outstanding loan: 10,000 CE. Interest: 5% per completed round.</p>
        <div className="tool-actions"><button className="secondary" disabled={busy || !myTurn} onClick={() => game("loan", { amount: 1000 })}>Take 1,000 CE loan</button><button className="secondary" disabled={busy || !myTurn || !(me?.loans > 0)} onClick={() => game("loan/repay", { amount: Math.min(1000, me?.loans || 0) })}>Repay 1,000 CE</button>
        {selectedTile && tileOwner(selectedTile)?.userId === me?.userId && <><button className="secondary" disabled={busy || !myTurn} onClick={() => game("mortgage", { tileId: selectedTile.id })}>Mortgage selected city</button><button className="secondary" disabled={busy || !myTurn || !selectedTile.mortgaged} onClick={() => game("redeem", { tileId: selectedTile.id })}>Redeem mortgage</button></>}
        {selectedTile && !selectedTile.ownerId && ["property","transport"].includes(selectedTile.type) && <button className="secondary" disabled={busy || !myTurn} onClick={() => game("auction", { tileId: selectedTile.id })}>Start auction</button>}
        {room.state.pendingAuction && <><button className="secondary" disabled={busy} onClick={() => game("auction/bid", { amount: (room.state.pendingAuction.highestBid || 0) + 500 })}>Bid +500 CE</button><button className="secondary" disabled={busy || !myTurn} onClick={() => game("auction/close")}>Close auction</button></>}
        </div></div>
        <div><p className="eyebrow">PLAYER TRADES</p><h3>Trade with a player</h3><p className="muted">Choose what you offer and what you want in return. The other player must accept.</p>
        <div className="trade-form">
          <label>Trade partner<select value={tradeTargetId} onChange={e=>{setTradeTargetId(e.target.value);setTradeTakePropertyId("");}}><option value="">Choose a player</option>{players.filter(p=>p.userId!==me?.userId&&!p.bankrupt&&!p.isAI).map(p=><option key={p.userId} value={p.userId}>{p.name}</option>)}</select></label>
          <label>Your property<select value={tradeGivePropertyId} onChange={e=>setTradeGivePropertyId(e.target.value)}><option value="">No property</option>{room.state.tiles.filter(t=>t.ownerId===me?.userId&&t.type==="property").map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
          <label>Partner property<select value={tradeTakePropertyId} onChange={e=>setTradeTakePropertyId(e.target.value)}><option value="">No property</option>{room.state.tiles.filter(t=>t.ownerId===tradeTargetId&&t.type==="property").map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
          <label>CE you offer<input type="number" min="0" max={me?.cash||0} value={tradeGiveCash} onChange={e=>setTradeGiveCash(e.target.value)}/></label>
          <label>CE you request<input type="number" min="0" max={players.find(p=>p.userId===tradeTargetId)?.cash||0} value={tradeTakeCash} onChange={e=>setTradeTakeCash(e.target.value)}/></label>
          <button className="secondary" disabled={busy||!tradeTargetId||(!tradeGivePropertyId&&!tradeTakePropertyId&&Number(tradeGiveCash)<=0&&Number(tradeTakeCash)<=0)} onClick={()=>game("trade",{toUserId:tradeTargetId,giveProperties:tradeGivePropertyId?[tradeGivePropertyId]:[],takeProperties:tradeTakePropertyId?[tradeTakePropertyId]:[],giveCash:Number(tradeGiveCash)||0,takeCash:Number(tradeTakeCash)||0})}>Send trade offer</button>
        </div>
        {room.state.trades?.filter(t=>t.toUserId===me?.userId&&t.status==="pending").map(t=>{const sender=players.find(p=>p.userId===t.fromUserId);return <div className="player-row trade-offer" key={t.id}><div className="player-info"><b>{sender?.name||"Player"} sent an offer</b><small>Offers ₹{money(t.giveCash)} + {t.giveProperties.length} property · Requests ₹{money(t.takeCash)} + {t.takeProperties.length} property</small></div><button className="secondary" disabled={busy} onClick={()=>respondTrade(t.id,true)}>Accept</button><button className="danger" disabled={busy} onClick={()=>respondTrade(t.id,false)}>Decline</button></div>;})}</div>
      </section>
      <section className="panel chat-panel"><div className="section-head"><div><p className="eyebrow">LIVE ROOM CHAT</p><h3>Talk with the table</h3></div><span className="seat-count">{chatMessages.length}/100</span></div><div className="chat-feed">{chatMessages.length ? chatMessages.slice(-30).map(message=><div className={String(message.userId)===String(me?.userId)?"chat-message own":"chat-message"} key={message.id}><b>{message.username}</b><span>{message.message}</span><small>{new Date(message.createdAt).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}</small></div>) : <p className="muted">Room chat is ready. Say hello to the players.</p>}</div><div className="reaction-bar">{["👏","🔥","🎲","💰","😮","👍"].map(reaction=><button type="button" key={reaction} onClick={()=>sendReaction(reaction)}>{reaction}</button>)}</div>{chatReactions.slice(-3).map((reaction,index)=><span className="reaction-pop" key={reaction.userId+reaction.createdAt+index}>{reaction.reaction} {reaction.username}</span>)}<form className="chat-compose" onSubmit={sendChat}><input maxLength={280} value={chatInput} onChange={e=>setChatInput(e.target.value)} placeholder="Message your room (280 characters max)"/><button className="primary" disabled={!chatInput.trim()}>Send</button></form></section>
      <section className="panel asset-strip"><div><p className="eyebrow">PROPERTY PORTFOLIO</p><h3>City assets across the board</h3></div><div className="asset-list">{owned.length ? owned.map(t => <span key={t.id}>{t.name}<b>₹{money(t.price)}</b></span>) : <p className="muted">No cities purchased yet. Roll the dice and claim your first property.</p>}</div></section>
    </>}
    {notice && <div className="toast" role="status">{notice}<button onClick={() => setNotice("")}>×</button></div>}
    <footer>© CITY EMPIRE · A strategy game of cities, deals and ambition.</footer>
  </main>;
}
