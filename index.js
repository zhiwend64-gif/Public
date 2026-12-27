'use strict';

const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const RoomManager = require('./roomManager');
const logic = require('./gameLogic');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
  pingTimeout: 20000,
  pingInterval: 10000,
});

const rooms = new RoomManager();

app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/health', (_req, res) => {
  res.json({ ok: true, rooms: rooms.rooms.size });
});

/** 向房间内所有在线真人玩家推送各自的脱敏状态 */
function broadcastRoomState(room) {
  for (const p of room.players) {
    if (!p.isBot && p.socketId && p.online) {
      io.to(p.socketId).emit('room_state', rooms.buildPrivateState(room, p.id));
    }
  }
}

/** 广播房间内公共特效事件 */
function broadcastRoomEvent(room, eventName, payload) {
  for (const p of room.players) {
    if (!p.isBot && p.socketId && p.online) {
      io.to(p.socketId).emit(eventName, payload);
    }
  }
}

/** 如果当前轮到机器人，延迟后自动出牌 */
function scheduleAiTurnIfNeeded(room) {
  rooms.clearAiTimer(room);
  if (room.status !== 'playing') return;
  const current = room.players[room.currentTurnIndex];
  if (!current || !current.isBot) return;

  const delay = 850 + Math.floor(Math.random() * 550);
  room.aiTimer = setTimeout(() => {
    room.aiTimer = null;
    if (room.status !== 'playing') return;
    const active = room.players[room.currentTurnIndex];
    if (!active || active.id !== current.id || !active.isBot) return;

    const nextPlayer = rooms.getNextPlayer(room, room.currentTurnIndex);
    const prevPattern = room.lastPlay && room.lastPlay.playerId !== active.id
      ? room.lastPlay.pattern
      : null;

    const move = logic.chooseAiMove({
      hand: active.hand,
      prevPattern,
      isFirstPlayOfFirstRound: room.isFirstPlayOfFirstRound,
      nextPlayerCardCount: nextPlayer.hand.length,
    });

    if (move) {
      const res = rooms.handlePlay(room, active.id, move.cards.map((c) => c.id));
      if (res.ok) {
        broadcastRoomEvent(room, 'play_effect', {
          playerId: res.player.id,
          playerName: res.player.name,
          cards: res.cards,
          pattern: res.pattern,
        });
        if (res.bombEvent) broadcastRoomEvent(room, 'bomb_settled', res.bombEvent);
        if (res.alarmEvent) broadcastRoomEvent(room, 'single_alarm', res.alarmEvent);
        if (res.roundResult) broadcastRoomEvent(room, 'round_over', res.roundResult);
      }
    } else {
      const res = rooms.handlePass(room, active.id);
      if (res.ok) {
        broadcastRoomEvent(room, 'pass_effect', {
          playerId: res.player.id,
          playerName: res.player.name,
        });
      }
    }

    broadcastRoomState(room);
    scheduleAiTurnIfNeeded(room);
  }, delay);
}

io.on('connection', (socket) => {
  // 创建房间
  socket.on('create_room', ({ name } = {}, cb) => {
    const { room, player } = rooms.createRoom(socket.id, name);
    socket.join(room.id);
    if (typeof cb === 'function') {
      cb({ ok: true, roomId: room.id, playerId: player.id, token: player.token });
    }
    broadcastRoomState(room);
  });

  // 加入房间
  socket.on('join_room', ({ roomId, name } = {}, cb) => {
    const result = rooms.joinRoom(socket.id, roomId, name);
    if (result.error) {
      if (typeof cb === 'function') cb({ ok: false, error: result.error });
      return;
    }
    socket.join(result.room.id);
    if (typeof cb === 'function') {
      cb({
        ok: true,
        roomId: result.room.id,
        playerId: result.player.id,
        token: result.player.token,
      });
    }
    broadcastRoomEvent(result.room, 'toast', { text: `${result.player.name} 加入了房间` });
    broadcastRoomState(result.room);
  });

  // 断线重连
  socket.on('reconnect_room', ({ roomId, token } = {}, cb) => {
    const result = rooms.reconnectPlayer(socket.id, roomId, token);
    if (result.error) {
      if (typeof cb === 'function') cb({ ok: false, error: result.error });
      return;
    }
    socket.join(result.room.id);
    if (typeof cb === 'function') {
      cb({
        ok: true,
        roomId: result.room.id,
        playerId: result.player.id,
        token: result.player.token,
      });
    }
    broadcastRoomEvent(result.room, 'toast', { text: `${result.player.name} 已重新连接` });
    broadcastRoomState(result.room);
    scheduleAiTurnIfNeeded(result.room);
  });

  // 添加机器人
  socket.on('add_bot', (_payload, cb) => {
    const ctx = rooms.getRoomBySocket(socket.id);
    if (!ctx) return cb?.({ ok: false, error: '未加入房间' });
    const res = rooms.addBot(ctx.room.id, ctx.player.id);
    if (res.error) return cb?.({ ok: false, error: res.error });
    cb?.({ ok: true });
    broadcastRoomEvent(res.room, 'toast', { text: `已添加 ${res.bot.name}` });
    broadcastRoomState(res.room);
  });

  // 移除机器人
  socket.on('remove_bot', ({ botId } = {}, cb) => {
    const ctx = rooms.getRoomBySocket(socket.id);
    if (!ctx) return cb?.({ ok: false, error: '未加入房间' });
    const res = rooms.removeBot(ctx.room.id, ctx.player.id, botId);
    if (res.error) return cb?.({ ok: false, error: res.error });
    cb?.({ ok: true });
    broadcastRoomState(res.room);
  });

  // 开始游戏 / 再来一局
  socket.on('start_game', (_payload, cb) => {
    const ctx = rooms.getRoomBySocket(socket.id);
    if (!ctx) return cb?.({ ok: false, error: '未加入房间' });
    const res = rooms.startGame(ctx.room.id, ctx.player.id);
    if (res.error) return cb?.({ ok: false, error: res.error });
    cb?.({ ok: true });
    const first = res.room.players[res.room.currentTurnIndex];
    const msg = res.room.isFirstPlayOfFirstRound
      ? `第 ${res.room.roundNumber} 局开始！${first.name} 持有♠3先出`
      : `第 ${res.room.roundNumber} 局开始！上一局赢家 ${first.name} 先出`;
    broadcastRoomEvent(res.room, 'toast', { text: msg });
    broadcastRoomState(res.room);
    scheduleAiTurnIfNeeded(res.room);
  });

  // 出牌
  socket.on('play_cards', ({ cardIds } = {}, cb) => {
    const ctx = rooms.getRoomBySocket(socket.id);
    if (!ctx) return cb?.({ ok: false, error: '未加入房间' });
    const res = rooms.handlePlay(ctx.room, ctx.player.id, cardIds);
    if (res.error) return cb?.({ ok: false, error: res.error });

    cb?.({ ok: true });
    broadcastRoomEvent(ctx.room, 'play_effect', {
      playerId: res.player.id,
      playerName: res.player.name,
      cards: res.cards,
      pattern: res.pattern,
    });
    if (res.bombEvent) broadcastRoomEvent(ctx.room, 'bomb_settled', res.bombEvent);
    if (res.alarmEvent) broadcastRoomEvent(ctx.room, 'single_alarm', res.alarmEvent);
    if (res.roundResult) broadcastRoomEvent(ctx.room, 'round_over', res.roundResult);

    broadcastRoomState(ctx.room);
    scheduleAiTurnIfNeeded(ctx.room);
  });

  // 不出
  socket.on('pass_turn', (_payload, cb) => {
    const ctx = rooms.getRoomBySocket(socket.id);
    if (!ctx) return cb?.({ ok: false, error: '未加入房间' });
    const res = rooms.handlePass(ctx.room, ctx.player.id);
    if (res.error) return cb?.({ ok: false, error: res.error });

    cb?.({ ok: true });
    broadcastRoomEvent(ctx.room, 'pass_effect', {
      playerId: res.player.id,
      playerName: res.player.name,
    });
    broadcastRoomState(ctx.room);
    scheduleAiTurnIfNeeded(ctx.room);
  });

  // 提示
  socket.on('request_hint', (_payload, cb) => {
    const ctx = rooms.getRoomBySocket(socket.id);
    if (!ctx) return cb?.({ ok: false, options: [] });
    const options = rooms.getHint(ctx.room, ctx.player.id);
    cb?.({
      ok: true,
      options: options.map((o) => ({
        cardIds: o.cards.map((c) => c.id),
        patternName: o.pattern.name,
      })),
    });
  });

  // 主动退出房间
  socket.on('leave_room', (_payload, cb) => {
    const res = rooms.leaveRoom(socket.id);
    if (res && res.room) {
      socket.leave(res.room.id);
      broadcastRoomEvent(res.room, 'toast', { text: `${res.player.name} 离开了房间` });
      broadcastRoomState(res.room);
    }
    cb?.({ ok: true });
  });

  // 断线
  socket.on('disconnect', () => {
    const res = rooms.markDisconnected(socket.id);
    if (res && res.room) {
      broadcastRoomEvent(res.room, 'toast', { text: `${res.player.name} 已掉线，等待重连...` });
      broadcastRoomState(res.room);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`跑得快服务端已启动: http://localhost:${PORT}`);
});
