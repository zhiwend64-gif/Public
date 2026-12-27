'use strict';

const crypto = require('crypto');
const logic = require('./gameLogic');

class RoomManager {
  constructor() {
    this.rooms = new Map();       // roomId -> room
    this.socketIndex = new Map(); // socketId -> { roomId, playerId }
  }

  generateRoomId() {
    let id;
    do {
      id = String(Math.floor(100000 + Math.random() * 900000));
    } while (this.rooms.has(id));
    return id;
  }

  generateToken() {
    return crypto.randomBytes(16).toString('hex');
  }

  createRoom(socketId, rawName) {
    const roomId = this.generateRoomId();
    const name = this.sanitizeName(rawName, '玩家1');
    const player = this.makePlayer(socketId, name, 0, false);

    const room = {
      id: roomId,
      status: 'waiting', // waiting | playing | finished
      players: [player],
      hostId: player.id,
      roundNumber: 0,
      lastWinnerId: null,
      currentTurnIndex: 0,
      lastPlay: null,          // { playerId, playerName, seat, cards, pattern }
      passCount: 0,
      isFirstPlayOfFirstRound: false,
      roundHistory: [],
      aiTimer: null,
      createdAt: Date.now(),
    };

    this.rooms.set(roomId, room);
    this.socketIndex.set(socketId, { roomId, playerId: player.id });
    return { room, player };
  }

  joinRoom(socketId, roomId, rawName) {
    const cleanRoomId = String(roomId || '').trim();
    const room = this.rooms.get(cleanRoomId);
    if (!room) return { error: '房间不存在，请检查房间号' };
    if (room.status === 'playing') return { error: '该房间游戏已开始' };
    if (room.players.length >= logic.CONFIG.PLAYER_COUNT) return { error: '房间已满（3/3）' };

    const seat = this.findNextSeat(room);
    const name = this.sanitizeName(rawName, `玩家${seat + 1}`);
    const player = this.makePlayer(socketId, name, seat, false);
    room.players.push(player);
    room.players.sort((a, b) => a.seat - b.seat);
    this.socketIndex.set(socketId, { roomId: room.id, playerId: player.id });
    return { room, player };
  }

  reconnectPlayer(socketId, roomId, token) {
    const room = this.rooms.get(String(roomId || '').trim());
    if (!room) return { error: '房间已过期或不存在' };
    const player = room.players.find((p) => !p.isBot && p.token === token);
    if (!player) return { error: '重连凭证无效' };

    // 清理旧 socket 映射
    if (player.socketId && this.socketIndex.has(player.socketId)) {
      this.socketIndex.delete(player.socketId);
    }
    player.socketId = socketId;
    player.online = true;
    this.socketIndex.set(socketId, { roomId: room.id, playerId: player.id });
    return { room, player };
  }

  addBot(roomId, requesterId) {
    const room = this.rooms.get(roomId);
    if (!room) return { error: '房间不存在' };
    if (room.hostId !== requesterId) return { error: '只有房主可以添加机器人' };
    if (room.status === 'playing') return { error: '游戏进行中无法添加机器人' };
    if (room.players.length >= logic.CONFIG.PLAYER_COUNT) return { error: '房间已满' };

    const seat = this.findNextSeat(room);
    const botNames = ['小明(AI)', '小红(AI)', '阿强(AI)'];
    const name = botNames[seat] || `机器人${seat + 1}`;
    const bot = this.makePlayer(null, name, seat, true);
    room.players.push(bot);
    room.players.sort((a, b) => a.seat - b.seat);
    return { room, bot };
  }

  removeBot(roomId, requesterId, botId) {
    const room = this.rooms.get(roomId);
    if (!room) return { error: '房间不存在' };
    if (room.hostId !== requesterId) return { error: '只有房主可以移除机器人' };
    if (room.status === 'playing') return { error: '游戏进行中无法移除机器人' };
    const idx = room.players.findIndex((p) => p.id === botId && p.isBot);
    if (idx === -1) return { error: '未找到该机器人' };
    room.players.splice(idx, 1);
    return { room };
  }

  leaveRoom(socketId) {
    const info = this.socketIndex.get(socketId);
    if (!info) return null;
    this.socketIndex.delete(socketId);
    const room = this.rooms.get(info.roomId);
    if (!room) return null;

    const player = room.players.find((p) => p.id === info.playerId);
    if (!player) return null;

    // 游戏中离开视为暂时掉线（保留重连机会）
    if (room.status === 'playing') {
      player.online = false;
      return { room, player, removed: false };
    }

    // 等待/结算阶段主动离开则移除座位
    room.players = room.players.filter((p) => p.id !== player.id);
    if (room.hostId === player.id) {
      const nextHuman = room.players.find((p) => !p.isBot);
      if (nextHuman) {
        room.hostId = nextHuman.id;
      } else {
        this.clearAiTimer(room);
        this.rooms.delete(room.id);
        return { room: null, player, removed: true, roomDestroyed: true };
      }
    }
    return { room, player, removed: true, roomDestroyed: false };
  }

  markDisconnected(socketId) {
    const info = this.socketIndex.get(socketId);
    if (!info) return null;
    this.socketIndex.delete(socketId);
    const room = this.rooms.get(info.roomId);
    if (!room) return null;
    const player = room.players.find((p) => p.id === info.playerId);
    if (!player) return null;
    player.online = false;
    return { room, player };
  }

  startGame(roomId, requesterId) {
    const room = this.rooms.get(roomId);
    if (!room) return { error: '房间不存在' };
    if (room.hostId !== requesterId) return { error: '只有房主可以开始游戏' };
    if (room.players.length !== logic.CONFIG.PLAYER_COUNT) {
      return { error: '需要满 3 人才能开始（可点击“添加机器人”补位）' };
    }
    if (room.status === 'playing') return { error: '游戏正在进行中' };

    this.clearAiTimer(room);
    room.roundNumber += 1;
    room.status = 'playing';
    room.lastPlay = null;
    room.passCount = 0;

    // 洗牌发牌
    const deck = logic.shuffle(logic.createDeck());
    room.players.sort((a, b) => a.seat - b.seat);
    for (let i = 0; i < room.players.length; i++) {
      const p = room.players[i];
      p.hand = logic.sortCards(deck.slice(i * 16, (i + 1) * 16));
      p.lastPlayedCards = [];
      p.lastAction = '';
      p.bombCount = 0;
    }

    // 决定先手
    if (room.roundNumber === 1 || !room.lastWinnerId) {
      const sp3Index = room.players.findIndex((p) =>
        p.hand.some((c) => c.id === logic.CONFIG.FIRST_CARD_ID)
      );
      room.currentTurnIndex = sp3Index >= 0 ? sp3Index : 0;
      room.isFirstPlayOfFirstRound = true;
    } else {
      const winnerIdx = room.players.findIndex((p) => p.id === room.lastWinnerId);
      room.currentTurnIndex = winnerIdx >= 0 ? winnerIdx : 0;
      room.isFirstPlayOfFirstRound = false;
    }

    return { room };
  }

  getNextPlayer(room, seatIndex) {
    return room.players[(seatIndex + 1) % room.players.length];
  }

  handlePlay(room, playerId, selectedIds) {
    if (room.status !== 'playing') return { error: '游戏未开始' };
    const currentPlayer = room.players[room.currentTurnIndex];
    if (!currentPlayer || currentPlayer.id !== playerId) {
      return { error: '还没轮到你出牌' };
    }

    const nextPlayer = this.getNextPlayer(room, room.currentTurnIndex);
    const prevPattern = room.lastPlay && room.lastPlay.playerId !== playerId
      ? room.lastPlay.pattern
      : null;

    const validation = logic.validatePlay({
      hand: currentPlayer.hand,
      selectedIds,
      prevPattern,
      isFirstPlayOfFirstRound: room.isFirstPlayOfFirstRound,
      nextPlayerCardCount: nextPlayer.hand.length,
    });

    if (!validation.ok) return { error: validation.error };

    // 扣除手牌
    const usedSet = new Set(validation.cards.map((c) => c.id));
    currentPlayer.hand = currentPlayer.hand.filter((c) => !usedSet.has(c.id));
    currentPlayer.lastPlayedCards = validation.cards;
    currentPlayer.lastAction = 'play';

    room.isFirstPlayOfFirstRound = false;
    room.lastPlay = {
      playerId: currentPlayer.id,
      playerName: currentPlayer.name,
      seat: currentPlayer.seat,
      cards: validation.cards,
      pattern: validation.pattern,
    };
    room.passCount = 0;

    // 炸弹即时结算
    let bombEvent = null;
    if (validation.pattern.type === 'bomb') {
      currentPlayer.bombCount += 1;
      const changes = [];
      for (const p of room.players) {
        if (p.id === currentPlayer.id) {
          p.score += logic.CONFIG.BOMB_SCORE * 2;
          changes.push({ playerId: p.id, name: p.name, delta: logic.CONFIG.BOMB_SCORE * 2 });
        } else {
          p.score -= logic.CONFIG.BOMB_SCORE;
          changes.push({ playerId: p.id, name: p.name, delta: -logic.CONFIG.BOMB_SCORE });
        }
      }
      bombEvent = {
        byPlayerId: currentPlayer.id,
        byPlayerName: currentPlayer.name,
        rankLabel: validation.cards[0].label,
        changes,
      };
    }

    // 报单提醒
    const alarmEvent = currentPlayer.hand.length === 1
      ? { playerId: currentPlayer.id, playerName: currentPlayer.name }
      : null;

    // 判断胜负
    let roundResult = null;
    if (currentPlayer.hand.length === 0) {
      room.status = 'finished';
      room.lastWinnerId = currentPlayer.id;
      const details = logic.settleRound(room.players, currentPlayer.id);
      for (const d of details) {
        const p = room.players.find((x) => x.id === d.playerId);
        if (p) p.score += d.delta;
      }
      roundResult = {
        roundNumber: room.roundNumber,
        winnerId: currentPlayer.id,
        winnerName: currentPlayer.name,
        details,
        revealedHands: room.players.map((p) => ({
          playerId: p.id,
          name: p.name,
          cards: p.hand,
        })),
      };
      room.roundHistory.unshift(roundResult);
      if (room.roundHistory.length > 10) room.roundHistory.pop();
    } else {
      room.currentTurnIndex = (room.currentTurnIndex + 1) % room.players.length;
    }

    return {
      ok: true,
      player: currentPlayer,
      cards: validation.cards,
      pattern: validation.pattern,
      bombEvent,
      alarmEvent,
      roundResult,
    };
  }

  handlePass(room, playerId) {
    if (room.status !== 'playing') return { error: '游戏未开始' };
    const currentPlayer = room.players[room.currentTurnIndex];
    if (!currentPlayer || currentPlayer.id !== playerId) {
      return { error: '还没轮到你' };
    }
    if (!room.lastPlay || room.lastPlay.playerId === playerId) {
      return { error: '你是本轮先手，必须出牌' };
    }

    const nextPlayer = this.getNextPlayer(room, room.currentTurnIndex);
    const beatingPlays = logic.findBeatingPlays(currentPlayer.hand, room.lastPlay.pattern, {
      nextPlayerCardCount: nextPlayer.hand.length,
    });
    if (beatingPlays.length > 0) {
      return { error: '有大必管！你手上有能管住的牌，不能不出' };
    }

    currentPlayer.lastAction = 'pass';
    currentPlayer.lastPlayedCards = [];
    room.passCount += 1;

    // 其余两家都过牌，轮回出牌者重新自由领牌
    if (room.passCount >= logic.CONFIG.PLAYER_COUNT - 1) {
      room.lastPlay = null;
      room.passCount = 0;
      for (const p of room.players) {
        if (p.lastAction === 'pass') p.lastAction = '';
      }
    }

    room.currentTurnIndex = (room.currentTurnIndex + 1) % room.players.length;
    return { ok: true, player: currentPlayer };
  }

  getHint(room, playerId) {
    if (room.status !== 'playing') return [];
    const currentPlayer = room.players[room.currentTurnIndex];
    if (!currentPlayer || currentPlayer.id !== playerId) return [];

    const nextPlayer = this.getNextPlayer(room, room.currentTurnIndex);
    const prevPattern = room.lastPlay && room.lastPlay.playerId !== playerId
      ? room.lastPlay.pattern
      : null;

    return logic.findBeatingPlays(currentPlayer.hand, prevPattern, {
      mustContainCardId: room.isFirstPlayOfFirstRound ? logic.CONFIG.FIRST_CARD_ID : null,
      nextPlayerCardCount: nextPlayer.hand.length,
    });
  }

  /** 构建发给单个玩家的脱敏状态（防作弊：隐藏他人手牌） */
  buildPrivateState(room, viewerPlayerId) {
    const viewer = room.players.find((p) => p.id === viewerPlayerId);
    const currentTurnPlayer = room.status === 'playing'
      ? room.players[room.currentTurnIndex]
      : null;

    let canPass = false;
    let mustBeat = false;
    let nextIsSingleAlarm = false;

    if (viewer && room.status === 'playing' && currentTurnPlayer && currentTurnPlayer.id === viewer.id) {
      const nextPlayer = this.getNextPlayer(room, room.currentTurnIndex);
      nextIsSingleAlarm = nextPlayer.hand.length === 1;
      const prevPattern = room.lastPlay && room.lastPlay.playerId !== viewer.id
        ? room.lastPlay.pattern
        : null;

      if (prevPattern) {
        const beating = logic.findBeatingPlays(viewer.hand, prevPattern, {
          nextPlayerCardCount: nextPlayer.hand.length,
        });
        canPass = beating.length === 0;
        mustBeat = beating.length > 0;
      }
    }

    return {
      roomId: room.id,
      status: room.status,
      hostId: room.hostId,
      roundNumber: room.roundNumber,
      isFirstPlayOfFirstRound: room.isFirstPlayOfFirstRound,
      currentTurnPlayerId: currentTurnPlayer ? currentTurnPlayer.id : null,
      lastPlay: room.lastPlay,
      myPlayerId: viewerPlayerId,
      myHand: viewer ? viewer.hand : [],
      canPass,
      mustBeat,
      nextIsSingleAlarm,
      players: room.players.map((p) => ({
        id: p.id,
        name: p.name,
        seat: p.seat,
        isBot: p.isBot,
        online: p.isBot ? true : p.online,
        score: p.score,
        cardCount: p.hand.length,
        lastPlayedCards: p.lastPlayedCards,
        lastAction: p.lastAction,
        bombCount: p.bombCount,
      })),
      roundHistory: room.roundHistory.slice(0, 5),
    };
  }

  getRoomBySocket(socketId) {
    const info = this.socketIndex.get(socketId);
    if (!info) return null;
    const room = this.rooms.get(info.roomId);
    if (!room) return null;
    const player = room.players.find((p) => p.id === info.playerId);
    if (!player) return null;
    return { room, player };
  }

  makePlayer(socketId, name, seat, isBot) {
    return {
      id: `p_${crypto.randomBytes(6).toString('hex')}`,
      token: isBot ? null : this.generateToken(),
      socketId,
      name,
      seat,
      isBot,
      online: true,
      score: 0,
      hand: [],
      lastPlayedCards: [],
      lastAction: '',
      bombCount: 0,
    };
  }

  findNextSeat(room) {
    const used = new Set(room.players.map((p) => p.seat));
    for (let i = 0; i < logic.CONFIG.PLAYER_COUNT; i++) {
      if (!used.has(i)) return i;
    }
    return 0;
  }

  sanitizeName(name, fallback) {
    const s = String(name || '').trim().slice(0, 12);
    return s || fallback;
  }

  clearAiTimer(room) {
    if (room && room.aiTimer) {
      clearTimeout(room.aiTimer);
      room.aiTimer = null;
    }
  }
}

module.exports = RoomManager;
