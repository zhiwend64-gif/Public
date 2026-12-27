'use strict';

// ====== 1. 游戏规则引擎 ======
// ====== 可配置规则常量 ======
const CONFIG = {
  PLAYER_COUNT: 3,
  CARDS_PER_PLAYER: 16,
  BOMB_SCORE: 10,         // 每家付给炸弹打出者的分数（打出者 +20，其余两家各 -10）
  FULL_SHUT_COUNT: 16,    // 全关判定张数（一张未出）
  FULL_SHUT_MULTIPLIER: 2,// 全关翻倍倍数
  SINGLE_SAFE_COUNT: 1,   // 剩1张不扣分
  FIRST_CARD_ID: 'S3',    // 首局必出黑桃3
};

const SUITS = [
  { key: 'S', symbol: '♠', color: 'black', order: 4 },
  { key: 'H', symbol: '♥', color: 'red', order: 3 },
  { key: 'C', symbol: '♣', color: 'black', order: 2 },
  { key: 'D', symbol: '♦', color: 'red', order: 1 },
];

const SUIT_MAP = Object.fromEntries(SUITS.map((s) => [s.key, s]));

const RANK_LABELS = {
  3: '3',
  4: '4',
  5: '5',
  6: '6',
  7: '7',
  8: '8',
  9: '9',
  10: '10',
  11: 'J',
  12: 'Q',
  13: 'K',
  14: 'A',
  15: '2',
};

/**
 * 生成 48 张跑得快牌组：
 * 去掉大王、小王、3个2（只留红桃2）、1个A（去掉方块A）
 * 3~K 共 11*4=44 张 + 3张A + 1张红桃2 = 48 张
 */
function createDeck() {
  const deck = [];
  for (let rank = 3; rank <= 13; rank++) {
    for (const suit of SUITS) {
      deck.push(makeCard(suit.key, rank));
    }
  }
  // 3 个 A（保留黑桃、红桃、梅花）
  for (const suitKey of ['S', 'H', 'C']) {
    deck.push(makeCard(suitKey, 14));
  }
  // 1 个 2（仅保留红桃2）
  deck.push(makeCard('H', 15));
  return deck;
}

function makeCard(suitKey, rank) {
  const suit = SUIT_MAP[suitKey];
  const label = RANK_LABELS[rank];
  return {
    id: `${suitKey}${label}`,
    suit: suitKey,
    suitSymbol: suit.symbol,
    color: suit.color,
    rank,
    label,
  };
}

/** 洗牌（Fisher-Yates） */
function shuffle(cards) {
  const arr = cards.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** 排序手牌：点数从大到小，同点数按花色 ♠ > ♥ > ♣ > ♦ */
function sortCards(cards) {
  return cards.slice().sort((a, b) => {
    if (b.rank !== a.rank) return b.rank - a.rank;
    return SUIT_MAP[b.suit].order - SUIT_MAP[a.suit].order;
  });
}

/** 统计各点数出现次数 */
function getRankCounts(cards) {
  const map = new Map();
  for (const c of cards) {
    map.set(c.rank, (map.get(c.rank) || 0) + 1);
  }
  return map;
}

/** 判断一组已排序的整数是否严格连续 */
function isConsecutive(nums) {
  for (let i = 1; i < nums.length; i++) {
    if (nums[i] !== nums[i - 1] + 1) return false;
  }
  return true;
}

/** 查找最长的连续三张（飞机主体） */
function findConsecutiveTripleRuns(rankCounts, minLen = 2) {
  const tripleRanks = [];
  for (const [rank, count] of rankCounts.entries()) {
    if (count >= 3 && rank <= 14) {
      tripleRanks.push(rank);
    }
  }
  tripleRanks.sort((a, b) => a - b);

  const runs = [];
  for (let i = 0; i < tripleRanks.length; i++) {
    let j = i;
    while (j + 1 < tripleRanks.length && tripleRanks[j + 1] === tripleRanks[j] + 1) {
      j++;
    }
    const maxLen = j - i + 1;
    if (maxLen >= minLen) {
      for (let len = minLen; len <= maxLen; len++) {
        for (let start = i; start <= j - len + 1; start++) {
          runs.push({
            ranks: tripleRanks.slice(start, start + len),
            seqLength: len,
            mainRank: tripleRanks[start + len - 1],
          });
        }
      }
    }
    i = j;
  }
  return runs;
}

/**
 * 识别牌型
 * 返回 null 表示非法牌型
 * 合法返回：{ type, name, mainRank, count, seqLength?, wingType? }
 */
function identifyPattern(cards) {
  if (!Array.isArray(cards) || cards.length === 0) return null;
  const len = cards.length;
  const counts = getRankCounts(cards);
  const uniqueRanks = Array.from(counts.keys()).sort((a, b) => a - b);
  const countValues = Array.from(counts.values()).sort((a, b) => b - a);

  // 单张
  if (len === 1) {
    return { type: 'single', name: '单张', mainRank: uniqueRanks[0], count: 1 };
  }

  // 对子
  if (len === 2 && uniqueRanks.length === 1) {
    return { type: 'pair', name: '对子', mainRank: uniqueRanks[0], count: 2 };
  }

  // 三张（纯三张）
  if (len === 3 && uniqueRanks.length === 1) {
    return { type: 'triple', name: '三张', mainRank: uniqueRanks[0], count: 3 };
  }

  // 炸弹（4张相同）
  if (len === 4 && uniqueRanks.length === 1) {
    return { type: 'bomb', name: '炸弹', mainRank: uniqueRanks[0], count: 4 };
  }

  // 三带一（4张，且恰好为 3+1）
  if (len === 4 && countValues[0] === 3 && countValues[1] === 1) {
    let mainRank = 0;
    for (const [r, c] of counts.entries()) {
      if (c === 3) mainRank = r;
    }
    return { type: 'triple_one', name: '三带一', mainRank, count: 4 };
  }

  // 三带二（5张，含恰好3张同点数，允许带对子或2张散牌）
  if (len === 5 && countValues[0] === 3) {
    let mainRank = 0;
    for (const [r, c] of counts.entries()) {
      if (c === 3) mainRank = r;
    }
    return { type: 'triple_two', name: '三带二', mainRank, count: 5 };
  }

  // 顺子（5张及以上，不含2，严格连续）
  if (len >= 5 && uniqueRanks.length === len && uniqueRanks[uniqueRanks.length - 1] <= 14) {
    if (isConsecutive(uniqueRanks)) {
      return {
        type: 'straight',
        name: '顺子',
        mainRank: uniqueRanks[uniqueRanks.length - 1],
        count: len,
        seqLength: len,
      };
    }
  }

  // 连对（3对及以上，不含2，严格连续）
  if (
    len >= 6 &&
    len % 2 === 0 &&
    countValues.every((v) => v === 2) &&
    uniqueRanks[uniqueRanks.length - 1] <= 14
  ) {
    if (isConsecutive(uniqueRanks)) {
      return {
        type: 'pair_seq',
        name: '连对',
        mainRank: uniqueRanks[uniqueRanks.length - 1],
        count: len,
        seqLength: len / 2,
      };
    }
  }

  // 飞机 / 飞机带翅膀（2个及以上连续三张，不含2）
  if (len >= 6) {
    const runs = findConsecutiveTripleRuns(counts, 2);
    // 优先匹配最长的连续三张（避免 333444555 被误判）
    runs.sort((a, b) => b.seqLength - a.seqLength || b.mainRank - a.mainRank);
    for (const run of runs) {
      const tripleCards = run.seqLength * 3;
      const wingCount = len - tripleCards;
      // 不带翅膀
      if (wingCount === 0) {
        return {
          type: 'airplane',
          name: '飞机',
          mainRank: run.mainRank,
          count: len,
          seqLength: run.seqLength,
          wingType: 'none',
        };
      }
      // 带单翼（每个三张带1张）
      if (wingCount === run.seqLength) {
        return {
          type: 'airplane',
          name: '飞机带翅膀',
          mainRank: run.mainRank,
          count: len,
          seqLength: run.seqLength,
          wingType: 'single',
        };
      }
      // 带双翼（每个三张带2张，支持任意2张散牌或对子）
      if (wingCount === run.seqLength * 2) {
        return {
          type: 'airplane',
          name: '飞机带翅膀',
          mainRank: run.mainRank,
          count: len,
          seqLength: run.seqLength,
          wingType: 'double',
        };
      }
    }
  }

  return null;
}

/** 判断 nextPattern 是否能管住 prevPattern */
function canBeat(prevPattern, nextPattern) {
  if (!nextPattern) return false;
  if (!prevPattern) return true;

  if (nextPattern.type === 'bomb') {
    if (prevPattern.type !== 'bomb') return true;
    return nextPattern.mainRank > prevPattern.mainRank;
  }
  if (prevPattern.type === 'bomb') return false;

  if (nextPattern.type !== prevPattern.type) return false;
  if (nextPattern.count !== prevPattern.count) return false;
  if (prevPattern.seqLength && nextPattern.seqLength !== prevPattern.seqLength) return false;
  if (prevPattern.wingType && nextPattern.wingType !== prevPattern.wingType) return false;

  return nextPattern.mainRank > prevPattern.mainRank;
}

/** 获取手牌中按点数分组的 Map<rank, Card[]>（每个数组内按花色降序） */
function groupByRank(hand) {
  const sorted = sortCards(hand);
  const groups = new Map();
  for (const c of sorted) {
    if (!groups.has(c.rank)) groups.set(c.rank, []);
    groups.get(c.rank).push(c);
  }
  return groups;
}

/** 从 remainingCards 中挑选 k 张“杂牌”（优先拆最小的单张，尽量不拆炸弹） */
function pickKickers(hand, usedIds, k) {
  if (k === 0) return [];
  const used = new Set(usedIds);
  const rest = hand.filter((c) => !used.has(c.id));
  if (rest.length < k) return null;

  const groups = groupByRank(rest);
  // 优先级：单张从小到大 -> 对子从小到大 -> 三张从小到大 -> 炸弹从小到大
  const ranks = Array.from(groups.keys()).sort((a, b) => a - b);
  const ordered = [];
  for (const targetSize of [1, 2, 3, 4]) {
    for (const r of ranks) {
      if (groups.get(r).length === targetSize) {
        ordered.push(...groups.get(r));
      }
    }
  }
  return ordered.slice(0, k);
}

/**
 * 查找所有能管住 prevPattern 的出牌方案（用于提示、有大必管、AI决策）
 * options: { mustContainCardId?: string, nextPlayerCardCount?: number }
 */
function findBeatingPlays(hand, prevPattern, options = {}) {
  const { mustContainCardId = null, nextPlayerCardCount = 16 } = options;
  const sorted = sortCards(hand);
  const groups = groupByRank(sorted);
  const ranksAsc = Array.from(groups.keys()).sort((a, b) => a - b);
  const maxRank = ranksAsc.length > 0 ? ranksAsc[ranksAsc.length - 1] : 0;

  const results = [];
  const seenKeys = new Set();

  function tryAdd(cards) {
    if (!cards || cards.length === 0) return;
    if (mustContainCardId && !cards.some((c) => c.id === mustContainCardId)) return;
    const pat = identifyPattern(cards);
    if (!pat) return;
    if (!canBeat(prevPattern, pat)) return;
    // 报单必顶：下家只剩1张时，出单张必须出手中最大的单张
    if (nextPlayerCardCount === 1 && pat.type === 'single' && pat.mainRank < maxRank) {
      return;
    }
    const key = cards.map((c) => c.id).sort().join(',');
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    results.push({ cards: sortCards(cards), pattern: pat });
  }

  // 如果没有上家出牌（主动领牌）
  if (!prevPattern) {
    // 若下家报单且必须包含指定牌（例如首局黑桃3）
    if (mustContainCardId) {
      const targetCard = sorted.find((c) => c.id === mustContainCardId);
      if (!targetCard) return [];
      // 优先出含黑桃3的顺子/连对/飞机/三带二/对子/单张
      addAllPatternsOfType('airplane', null, 2);
      addAllPatternsOfType('pair_seq', null, 3);
      addAllPatternsOfType('straight', null, 5);
      addAllPatternsOfType('triple_two', null, 5);
      addAllPatternsOfType('triple_one', null, 4);
      addAllPatternsOfType('triple', null, 3);
      addAllPatternsOfType('pair', null, 2);
      addAllPatternsOfType('bomb', null, 4);
      tryAdd([targetCard]);
      return results;
    }

    // 普通主动出牌：如果下家报单，优先推荐非单张牌型（对子、顺子等）或最大单张
    if (nextPlayerCardCount === 1) {
      addAllPatternsOfType('airplane', null, 2);
      addAllPatternsOfType('pair_seq', null, 3);
      addAllPatternsOfType('straight', null, 5);
      addAllPatternsOfType('triple_two', null, 5);
      addAllPatternsOfType('triple_one', null, 4);
      addAllPatternsOfType('triple', null, 3);
      addAllPatternsOfType('pair', null, 2);
      addAllPatternsOfType('bomb', null, 4);
      if (groups.has(maxRank)) {
        tryAdd([groups.get(maxRank)[0]]);
      }
      return results;
    }

    // 常规领牌：顺子/连对/飞机/三带二/对子/单张/炸弹
    for (const r of ranksAsc) {
      tryAdd([groups.get(r)[0]]);
    }
    addAllPatternsOfType('pair', null, 2);
    addAllPatternsOfType('triple_two', null, 5);
    addAllPatternsOfType('triple_one', null, 4);
    addAllPatternsOfType('triple', null, 3);
    addAllPatternsOfType('straight', null, 5);
    addAllPatternsOfType('pair_seq', null, 3);
    addAllPatternsOfType('airplane', null, 2);
    addAllPatternsOfType('bomb', null, 4);
    return results;
  }

  function addAllPatternsOfType(type, prev, minSeq) {
    if (type === 'single') {
      for (const r of ranksAsc) {
        if (!prev || r > prev.mainRank) {
          tryAdd([groups.get(r)[0]]);
        }
      }
    } else if (type === 'pair') {
      for (const r of ranksAsc) {
        const g = groups.get(r);
        if (g.length >= 2 && (!prev || r > prev.mainRank)) {
          tryAdd(g.slice(0, 2));
        }
      }
    } else if (type === 'triple') {
      for (const r of ranksAsc) {
        const g = groups.get(r);
        if (g.length >= 3 && (!prev || r > prev.mainRank)) {
          tryAdd(g.slice(0, 3));
        }
      }
    } else if (type === 'triple_one') {
      for (const r of ranksAsc) {
        const g = groups.get(r);
        if (g.length >= 3 && (!prev || r > prev.mainRank)) {
          const base = g.slice(0, 3);
          const kickers = pickKickers(sorted, base.map((c) => c.id), 1);
          if (kickers) tryAdd(base.concat(kickers));
        }
      }
    } else if (type === 'triple_two') {
      for (const r of ranksAsc) {
        const g = groups.get(r);
        if (g.length >= 3 && (!prev || r > prev.mainRank)) {
          const base = g.slice(0, 3);
          const kickers = pickKickers(sorted, base.map((c) => c.id), 2);
          if (kickers) tryAdd(base.concat(kickers));
        }
      }
    } else if (type === 'straight') {
      const seqRanks = ranksAsc.filter((r) => r <= 14);
      const targetLen = prev ? prev.seqLength : minSeq || 5;
      const startLen = prev ? targetLen : targetLen;
      const maxLen = prev ? targetLen : seqRanks.length;
      for (let len = startLen; len <= maxLen; len++) {
        for (let i = 0; i <= seqRanks.length - len; i++) {
          const slice = seqRanks.slice(i, i + len);
          if (isConsecutive(slice) && (!prev || slice[slice.length - 1] > prev.mainRank)) {
            const cards = slice.map((r) => groups.get(r)[0]);
            tryAdd(cards);
          }
        }
      }
    } else if (type === 'pair_seq') {
      const pairRanks = ranksAsc.filter((r) => r <= 14 && groups.get(r).length >= 2);
      const targetLen = prev ? prev.seqLength : minSeq || 3;
      const maxLen = prev ? targetLen : pairRanks.length;
      for (let len = targetLen; len <= maxLen; len++) {
        for (let i = 0; i <= pairRanks.length - len; i++) {
          const slice = pairRanks.slice(i, i + len);
          if (isConsecutive(slice) && (!prev || slice[slice.length - 1] > prev.mainRank)) {
            const cards = [];
            for (const r of slice) cards.push(...groups.get(r).slice(0, 2));
            tryAdd(cards);
          }
        }
      }
    } else if (type === 'airplane') {
      const tripleRanks = ranksAsc.filter((r) => r <= 14 && groups.get(r).length >= 3);
      const targetLen = prev ? prev.seqLength : minSeq || 2;
      const maxLen = prev ? targetLen : tripleRanks.length;
      for (let len = targetLen; len <= maxLen; len++) {
        for (let i = 0; i <= tripleRanks.length - len; i++) {
          const slice = tripleRanks.slice(i, i + len);
          if (isConsecutive(slice) && (!prev || slice[slice.length - 1] > prev.mainRank)) {
            const base = [];
            for (const r of slice) base.push(...groups.get(r).slice(0, 3));
            const baseIds = base.map((c) => c.id);
            const wingTypes = prev ? [prev.wingType] : ['double', 'single', 'none'];
            for (const wt of wingTypes) {
              const k = wt === 'none' ? 0 : wt === 'single' ? len : len * 2;
              const kickers = pickKickers(sorted, baseIds, k);
              if (kickers) tryAdd(base.concat(kickers));
            }
          }
        }
      }
    } else if (type === 'bomb') {
      for (const r of ranksAsc) {
        const g = groups.get(r);
        if (g.length === 4) {
          if (!prev || prev.type !== 'bomb' || r > prev.mainRank) {
            tryAdd(g);
          }
        }
      }
    }
  }

  // 跟牌：同类型更大的牌
  if (prevPattern.type !== 'bomb') {
    addAllPatternsOfType(prevPattern.type, prevPattern);
  }
  // 炸弹可以管任意非炸弹，或管更小的炸弹
  addAllPatternsOfType('bomb', prevPattern);

  // 排序：优先非炸弹、尽量小点数（省大牌）
  results.sort((a, b) => {
    const aBomb = a.pattern.type === 'bomb' ? 1 : 0;
    const bBomb = b.pattern.type === 'bomb' ? 1 : 0;
    if (aBomb !== bBomb) return aBomb - bBomb;
    return a.pattern.mainRank - b.pattern.mainRank;
  });

  return results;
}

/** 校验一次出牌是否完全符合所有跑得快规则 */
function validatePlay({ hand, selectedIds, prevPattern, isFirstPlayOfFirstRound, nextPlayerCardCount }) {
  if (!Array.isArray(selectedIds) || selectedIds.length === 0) {
    return { ok: false, error: '请选择要出的牌' };
  }
  const handMap = new Map(hand.map((c) => [c.id, c]));
  const uniqueIds = new Set(selectedIds);
  if (uniqueIds.size !== selectedIds.length) {
    return { ok: false, error: '不能重复选择同一张牌' };
  }

  const cards = [];
  for (const id of selectedIds) {
    const card = handMap.get(id);
    if (!card) {
      return { ok: false, error: '手牌校验失败：包含不属于你的牌' };
    }
    cards.push(card);
  }

  const pattern = identifyPattern(cards);
  if (!pattern) {
    return { ok: false, error: '不符合合法牌型' };
  }

  // 首局第一手必须包含黑桃3
  if (isFirstPlayOfFirstRound && !cards.some((c) => c.id === CONFIG.FIRST_CARD_ID)) {
    return { ok: false, error: '首局第一手必须包含黑桃3（♠3）' };
  }

  // 必须能管住上家
  if (prevPattern && !canBeat(prevPattern, pattern)) {
    return { ok: false, error: '所选牌无法管住上家' };
  }

  // 报单必顶：下家只剩1张牌时，出单张必须出手中最大的单张
  if (nextPlayerCardCount === 1 && pattern.type === 'single') {
    const maxRank = Math.max(...hand.map((c) => c.rank));
    if (pattern.mainRank < maxRank) {
      return { ok: false, error: '下家已报单！出单张必须出手中最大的单张' };
    }
  }

  return { ok: true, cards: sortCards(cards), pattern };
}

/** 简单聪明的 AI 出牌决策 */
function chooseAiMove({ hand, prevPattern, isFirstPlayOfFirstRound, nextPlayerCardCount }) {
  const mustContainCardId = isFirstPlayOfFirstRound ? CONFIG.FIRST_CARD_ID : null;
  const options = findBeatingPlays(hand, prevPattern, { mustContainCardId, nextPlayerCardCount });
  if (options.length === 0) return null; // 不出

  // 主动领牌：优先出长牌型（顺子/连对/飞机/三带二），下家报单则避免出小单张
  if (!prevPattern) {
    const nonBombs = options.filter((o) => o.pattern.type !== 'bomb');
    const pool = nonBombs.length > 0 ? nonBombs : options;
    // 尽量一次多出牌
    pool.sort((a, b) => {
      if (b.cards.length !== a.cards.length) return b.cards.length - a.cards.length;
      return a.pattern.mainRank - b.pattern.mainRank;
    });
    // 如果下家报单，优先不出单张
    if (nextPlayerCardCount === 1) {
      const nonSingle = pool.filter((o) => o.pattern.type !== 'single');
      if (nonSingle.length > 0) return nonSingle[0];
    }
    return pool[0];
  }

  // 跟牌：选择最小能管住的牌（有大必管）
  return options[0];
}

/** 计算本局结束后的得分结算 */
function settleRound(players, winnerId) {
  const details = [];
  let winnerGain = 0;

  for (const p of players) {
    if (p.id === winnerId) continue;
    const remain = p.hand.length;
    let loss = 0;
    let tag = '';
    if (remain <= CONFIG.SINGLE_SAFE_COUNT) {
      loss = 0;
      tag = '剩1张免扣';
    } else if (remain >= CONFIG.FULL_SHUT_COUNT) {
      loss = remain * CONFIG.FULL_SHUT_MULTIPLIER;
      tag = '全关×2';
    } else {
      loss = remain;
    }
    winnerGain += loss;
    details.push({
      playerId: p.id,
      name: p.name,
      remain,
      delta: -loss,
      tag,
    });
  }

  const winner = players.find((p) => p.id === winnerId);
  details.unshift({
    playerId: winner.id,
    name: winner.name,
    remain: 0,
    delta: winnerGain,
    tag: '本局赢家',
  });

  return details;
}

const logic = {
  CONFIG,
  createDeck,
  shuffle,
  sortCards,
  identifyPattern,
  canBeat,
  findBeatingPlays,
  validatePlay,
  chooseAiMove,
  settleRound,
};

// ====== 2. 房间与断线重连管理 ======
const crypto = require('crypto');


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

// ====== 3. 内嵌前端页面（无需任何文件夹） ======
const INDEX_HTML = "<!DOCTYPE html>\n<html lang=\"zh-CN\">\n<head>\n  <meta charset=\"UTF-8\" />\n  <meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover\" />\n  <title>跑得快 · 三人48张联机版</title>\n  <style>\n:root {\n  --felt-center: #1f7a4c;\n  --felt-mid: #165c39;\n  --felt-edge: #0c3621;\n  --gold: #f5c542;\n  --gold-dark: #c9971c;\n  --danger: #e53935;\n  --danger-bg: #ffebee;\n  --card-w: 68px;\n  --card-h: 98px;\n  --shadow-lg: 0 12px 30px rgba(0, 0, 0, 0.35);\n}\n\n* {\n  box-sizing: border-box;\n  -webkit-tap-highlight-color: transparent;\n  user-select: none;\n}\n\nhtml, body {\n  margin: 0;\n  padding: 0;\n  width: 100%;\n  height: 100%;\n  overflow: hidden;\n  font-family: -apple-system, BlinkMacSystemFont, \"PingFang SC\", \"Microsoft YaHei\", sans-serif;\n  background: radial-gradient(circle at 50% 42%, var(--felt-center) 0%, var(--felt-mid) 58%, var(--felt-edge) 100%);\n  color: #fff;\n}\n\n.hidden {\n  display: none !important;\n}\n\n/* ====== 按钮 ====== */\n.btn {\n  border: none;\n  border-radius: 10px;\n  padding: 10px 18px;\n  font-size: 15px;\n  font-weight: 700;\n  cursor: pointer;\n  transition: transform 0.12s ease, opacity 0.12s ease, filter 0.12s ease;\n  box-shadow: 0 4px 10px rgba(0, 0, 0, 0.25);\n}\n.btn:active:not(:disabled) {\n  transform: scale(0.95);\n}\n.btn:disabled {\n  opacity: 0.42;\n  cursor: not-allowed;\n  filter: grayscale(0.4);\n}\n.btn-lg {\n  width: 100%;\n  padding: 13px;\n  font-size: 16px;\n}\n.btn-sm {\n  padding: 7px 14px;\n  font-size: 13px;\n}\n.btn-mini {\n  padding: 5px 10px;\n  font-size: 12px;\n  border-radius: 7px;\n  background: rgba(255, 255, 255, 0.18);\n  color: #fff;\n  box-shadow: none;\n}\n.btn-primary {\n  background: linear-gradient(180deg, #27ae60, #1e8449);\n  color: #fff;\n}\n.btn-gold {\n  background: linear-gradient(180deg, #ffd452, #e0a81e);\n  color: #2b1d00;\n}\n.btn-secondary {\n  background: linear-gradient(180deg, #607d8b, #455a64);\n  color: #fff;\n}\n.btn-danger {\n  background: rgba(229, 57, 53, 0.85);\n  color: #fff;\n}\n\n/* ====== 大厅 ====== */\n.lobby-view {\n  width: 100%;\n  height: 100%;\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  padding: 16px;\n}\n\n.lobby-card {\n  width: 100%;\n  max-width: 420px;\n  background: rgba(10, 40, 25, 0.86);\n  border: 2px solid rgba(245, 197, 66, 0.45);\n  border-radius: 20px;\n  padding: 28px 24px;\n  box-shadow: var(--shadow-lg);\n  text-align: center;\n  backdrop-filter: blur(8px);\n}\n\n.logo-badge {\n  font-size: 24px;\n  letter-spacing: 8px;\n  color: var(--gold);\n  margin-bottom: 6px;\n}\n\n.lobby-card h1 {\n  margin: 0;\n  font-size: 28px;\n  letter-spacing: 1px;\n}\n\n.subtitle {\n  margin: 8px 0 20px;\n  font-size: 13px;\n  color: #cde8d8;\n}\n\n.form-group {\n  text-align: left;\n  margin-bottom: 14px;\n}\n\n.form-group label {\n  display: block;\n  font-size: 13px;\n  margin-bottom: 6px;\n  color: #d7f2e2;\n}\n\ninput[type=\"text\"] {\n  width: 100%;\n  padding: 11px 13px;\n  border-radius: 10px;\n  border: 1.5px solid rgba(255, 255, 255, 0.25);\n  background: rgba(255, 255, 255, 0.95);\n  color: #1a1a1a;\n  font-size: 15px;\n  user-select: text;\n}\n\n.divider {\n  margin: 16px 0;\n  position: relative;\n  font-size: 12px;\n  color: #b7dec7;\n}\n.divider::before,\n.divider::after {\n  content: \"\";\n  position: absolute;\n  top: 50%;\n  width: 24%;\n  height: 1px;\n  background: rgba(255, 255, 255, 0.2);\n}\n.divider::before { left: 0; }\n.divider::after { right: 0; }\n\n.join-row {\n  display: flex;\n  gap: 8px;\n}\n.join-row input {\n  flex: 1;\n}\n.join-row .btn {\n  white-space: nowrap;\n}\n\n.error-text {\n  min-height: 18px;\n  margin: 10px 0 4px;\n  font-size: 13px;\n  color: #ff8a80;\n}\n\n.rule-brief {\n  margin-top: 12px;\n  display: flex;\n  flex-wrap: wrap;\n  justify-content: center;\n  gap: 6px;\n}\n.rule-brief span {\n  font-size: 11px;\n  background: rgba(255, 255, 255, 0.12);\n  padding: 3px 8px;\n  border-radius: 999px;\n  color: #e6f5ec;\n}\n\n/* ====== 牌桌布局 ====== */\n.game-view {\n  width: 100%;\n  height: 100%;\n  display: flex;\n  flex-direction: column;\n  position: relative;\n}\n\n.top-bar {\n  height: 44px;\n  padding: 0 12px;\n  background: rgba(0, 0, 0, 0.28);\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  z-index: 20;\n  flex-shrink: 0;\n}\n\n.top-left, .top-right {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n}\n\n.pill {\n  font-size: 12px;\n  padding: 4px 10px;\n  border-radius: 999px;\n  background: rgba(255, 255, 255, 0.14);\n  white-space: nowrap;\n}\n.pill-accent {\n  background: rgba(245, 197, 66, 0.25);\n  color: var(--gold);\n  border: 1px solid rgba(245, 197, 66, 0.45);\n}\n\n.table-area {\n  flex: 1;\n  position: relative;\n  border: 6px solid #5c3a21;\n  border-radius: 18px;\n  margin: 6px;\n  box-shadow: inset 0 0 60px rgba(0, 0, 0, 0.45);\n  overflow: hidden;\n}\n\n/* ====== 对手座位 ====== */\n.opponent-seat {\n  position: absolute;\n  top: 14px;\n  width: 170px;\n  z-index: 10;\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n}\n.seat-left {\n  left: 14px;\n  align-items: flex-start;\n}\n.seat-right {\n  right: 14px;\n  align-items: flex-end;\n}\n\n.seat-card {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  background: rgba(0, 0, 0, 0.38);\n  padding: 8px 10px;\n  border-radius: 12px;\n  border: 2px solid transparent;\n  position: relative;\n  min-width: 145px;\n  transition: border-color 0.2s, box-shadow 0.2s;\n}\n\n.seat-card.active-turn {\n  border-color: var(--gold);\n  box-shadow: 0 0 16px rgba(245, 197, 66, 0.7);\n}\n\n.seat-card.offline {\n  opacity: 0.55;\n}\n\n.avatar {\n  width: 34px;\n  height: 34px;\n  border-radius: 50%;\n  background: linear-gradient(135deg, #2e86c1, #1b4f72);\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  font-weight: 800;\n  font-size: 14px;\n  flex-shrink: 0;\n  border: 2px solid rgba(255, 255, 255, 0.5);\n}\n.avatar-self {\n  width: 28px;\n  height: 28px;\n  font-size: 12px;\n  background: linear-gradient(135deg, #f39c12, #b9770e);\n}\n\n.player-meta {\n  display: flex;\n  flex-direction: column;\n  min-width: 0;\n}\n.player-name {\n  font-size: 13px;\n  font-weight: 700;\n  white-space: nowrap;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  max-width: 90px;\n}\n.player-score {\n  font-size: 11px;\n  color: #ffe082;\n}\n\n/* 剩余牌数醒目徽章 */\n.card-count-badge {\n  position: absolute;\n  top: -8px;\n  right: -8px;\n  min-width: 28px;\n  height: 28px;\n  padding: 0 6px;\n  border-radius: 999px;\n  background: #263238;\n  border: 2px solid #fff;\n  color: #fff;\n  font-size: 14px;\n  font-weight: 800;\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  box-shadow: 0 3px 8px rgba(0, 0, 0, 0.4);\n}\n.card-count-badge.warn-high,\n.card-count-badge.warn-single {\n  background: var(--danger);\n  border-color: #ffeb3b;\n  color: #fff;\n  animation: pulseBadge 0.9s infinite alternate;\n}\n\n.card-count-inline {\n  font-size: 12px;\n  padding: 2px 8px;\n  border-radius: 999px;\n  background: rgba(0, 0, 0, 0.35);\n}\n.card-count-inline.warn-red {\n  background: var(--danger);\n  color: #fff;\n  font-weight: 700;\n}\n\n.alarm-tag {\n  background: var(--danger);\n  color: #fff;\n  font-size: 12px;\n  font-weight: 800;\n  padding: 3px 9px;\n  border-radius: 999px;\n  border: 1.5px solid #ffeb3b;\n  animation: blinkAlarm 0.7s infinite alternate;\n}\n\n.played-zone {\n  min-height: 54px;\n  display: flex;\n  align-items: center;\n  margin-top: 2px;\n}\n\n.pass-label {\n  background: rgba(0, 0, 0, 0.55);\n  color: #eceff1;\n  font-size: 13px;\n  font-weight: 700;\n  padding: 5px 12px;\n  border-radius: 8px;\n}\n\n/* ====== 中央区域 ====== */\n.table-center {\n  position: absolute;\n  top: 28%;\n  left: 50%;\n  transform: translate(-50%, -20%);\n  z-index: 12;\n  display: flex;\n  flex-direction: column;\n  align-items: center;\n  width: min(440px, 86%);\n  pointer-events: auto;\n}\n\n.waiting-panel {\n  width: 100%;\n  background: rgba(10, 38, 24, 0.92);\n  border: 2px solid rgba(245, 197, 66, 0.5);\n  border-radius: 16px;\n  padding: 16px;\n  text-align: center;\n  box-shadow: var(--shadow-lg);\n}\n.waiting-panel h2 {\n  margin: 0 0 12px;\n  font-size: 18px;\n}\n.waiting-players {\n  display: flex;\n  justify-content: center;\n  gap: 8px;\n  flex-wrap: wrap;\n  margin-bottom: 12px;\n}\n.waiting-chip {\n  background: rgba(255, 255, 255, 0.14);\n  padding: 6px 10px;\n  border-radius: 10px;\n  font-size: 13px;\n  display: flex;\n  align-items: center;\n  gap: 6px;\n}\n.waiting-chip button {\n  background: rgba(229, 57, 53, 0.8);\n  color: #fff;\n  border: none;\n  border-radius: 6px;\n  font-size: 11px;\n  padding: 2px 6px;\n  cursor: pointer;\n}\n.waiting-actions {\n  display: flex;\n  justify-content: center;\n  gap: 10px;\n}\n.waiting-tip {\n  margin: 10px 0 0;\n  font-size: 12px;\n  color: #b7dec7;\n}\n\n.table-tip {\n  background: rgba(0, 0, 0, 0.45);\n  padding: 5px 14px;\n  border-radius: 999px;\n  font-size: 13px;\n  color: #fff59d;\n  pointer-events: none;\n}\n\n/* ====== 自己刚出的牌 ====== */\n.self-played-zone {\n  position: absolute;\n  bottom: 182px;\n  left: 50%;\n  transform: translateX(-50%);\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  min-height: 60px;\n  z-index: 8;\n  pointer-events: none;\n}\n\n/* ====== 自己底部区域 ====== */\n.self-area {\n  position: absolute;\n  left: 0;\n  right: 0;\n  bottom: 8px;\n  display: flex;\n  flex-direction: column;\n  align-items: center;\n  gap: 6px;\n  z-index: 15;\n  padding: 0 8px;\n}\n\n.turn-notice {\n  font-size: 12px;\n  font-weight: 700;\n  padding: 3px 12px;\n  border-radius: 999px;\n  background: rgba(229, 57, 53, 0.88);\n  color: #fff;\n}\n\n.action-bar {\n  display: flex;\n  gap: 12px;\n  justify-content: center;\n}\n.action-bar .btn {\n  min-width: 82px;\n  padding: 8px 16px;\n  font-size: 14px;\n}\n\n.self-info-row {\n  width: 100%;\n  max-width: 820px;\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  padding: 0 6px;\n  font-size: 13px;\n}\n.self-meta {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n}\n.self-score {\n  color: #ffe082;\n}\n\n/* ====== 扑克牌样式与手牌容器 ====== */\n.hand-container {\n  display: flex;\n  align-items: flex-end;\n  justify-content: center;\n  height: calc(var(--card-h) + 24px);\n  width: 100%;\n  max-width: 960px;\n  padding: 18px 10px 4px;\n  touch-action: none;\n  overflow: visible;\n}\n\n.playing-card {\n  width: var(--card-w);\n  height: var(--card-h);\n  background: #fff;\n  border-radius: 8px;\n  border: 1.5px solid #cbd5e1;\n  box-shadow: 0 4px 10px rgba(0, 0, 0, 0.32);\n  position: relative;\n  flex-shrink: 0;\n  margin-left: -34px;\n  cursor: pointer;\n  transition: transform 0.12s ease, box-shadow 0.12s ease, border-color 0.12s ease;\n  display: flex;\n  flex-direction: column;\n  justify-content: space-between;\n  padding: 4px 5px;\n}\n.playing-card:first-child {\n  margin-left: 0;\n}\n.playing-card.red {\n  color: #d32f2f;\n}\n.playing-card.black {\n  color: #1e293b;\n}\n.playing-card.selected {\n  transform: translateY(-20px);\n  border-color: var(--gold);\n  box-shadow: 0 10px 18px rgba(245, 197, 66, 0.45);\n}\n.playing-card.dragging-preview {\n  filter: brightness(0.93);\n}\n.playing-card.spade3-mark::after {\n  content: \"先\";\n  position: absolute;\n  bottom: 3px;\n  right: 3px;\n  font-size: 9px;\n  background: #1e8449;\n  color: #fff;\n  padding: 1px 3px;\n  border-radius: 3px;\n}\n\n.card-corner {\n  display: flex;\n  flex-direction: column;\n  align-items: center;\n  line-height: 1;\n  width: 20px;\n}\n.card-rank {\n  font-size: 16px;\n  font-weight: 900;\n}\n.card-suit {\n  font-size: 14px;\n  margin-top: 1px;\n}\n.card-center-suit {\n  position: absolute;\n  right: 8px;\n  bottom: 8px;\n  font-size: 28px;\n  opacity: 0.9;\n}\n\n/* 桌面已出小牌 */\n.mini-cards {\n  display: flex;\n  align-items: center;\n  animation: popIn 0.2s ease-out;\n}\n.mini-card {\n  width: 38px;\n  height: 54px;\n  background: #fff;\n  border-radius: 5px;\n  border: 1px solid #cbd5e1;\n  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.35);\n  margin-left: -18px;\n  padding: 2px 3px;\n  display: flex;\n  flex-direction: column;\n  font-weight: 800;\n  line-height: 1.05;\n  position: relative;\n}\n.mini-card:first-child { margin-left: 0; }\n.mini-card.red { color: #d32f2f; }\n.mini-card.black { color: #1e293b; }\n.mini-card .r { font-size: 12px; }\n.mini-card .s { font-size: 12px; }\n\n/* ====== Toast / 特效 / 弹窗 ====== */\n.toast-container {\n  position: fixed;\n  top: 56px;\n  left: 50%;\n  transform: translateX(-50%);\n  z-index: 80;\n  display: flex;\n  flex-direction: column;\n  align-items: center;\n  gap: 6px;\n  pointer-events: none;\n}\n.toast-item {\n  background: rgba(0, 0, 0, 0.78);\n  color: #fff;\n  padding: 7px 16px;\n  border-radius: 999px;\n  font-size: 13px;\n  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);\n  animation: fadeToast 2.6s ease forwards;\n}\n\n.fx-overlay {\n  position: fixed;\n  inset: 0;\n  z-index: 90;\n  display: flex;\n  flex-direction: column;\n  align-items: center;\n  justify-content: center;\n  pointer-events: none;\n  background: rgba(0, 0, 0, 0.22);\n}\n.fx-text {\n  font-size: 56px;\n  font-weight: 900;\n  color: var(--gold);\n  text-shadow: 0 6px 20px rgba(0, 0, 0, 0.8), 0 0 28px #ff5722;\n  animation: boomScale 0.45s cubic-bezier(0.2, 1.4, 0.4, 1);\n}\n.fx-sub {\n  margin-top: 8px;\n  font-size: 18px;\n  font-weight: 700;\n  background: rgba(0, 0, 0, 0.65);\n  padding: 6px 16px;\n  border-radius: 999px;\n}\n\n.shake {\n  animation: screenShake 0.45s ease;\n}\n\n.modal {\n  position: fixed;\n  inset: 0;\n  background: rgba(0, 0, 0, 0.68);\n  z-index: 100;\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  padding: 16px;\n}\n.modal-box {\n  width: 100%;\n  max-width: 480px;\n  background: #123c28;\n  border: 2px solid var(--gold);\n  border-radius: 18px;\n  padding: 20px;\n  box-shadow: var(--shadow-lg);\n  text-align: center;\n}\n.modal-box h2 {\n  margin: 0 0 12px;\n  color: var(--gold);\n}\n.result-table {\n  width: 100%;\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n  margin-bottom: 12px;\n}\n.result-row {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  background: rgba(255, 255, 255, 0.1);\n  padding: 9px 12px;\n  border-radius: 10px;\n  font-size: 14px;\n}\n.result-row .plus { color: #69f0ae; font-weight: 800; }\n.result-row .minus { color: #ff8a80; font-weight: 800; }\n.result-tag {\n  font-size: 11px;\n  background: rgba(245, 197, 66, 0.25);\n  color: var(--gold);\n  padding: 2px 6px;\n  border-radius: 6px;\n  margin-left: 6px;\n}\n.result-hands {\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n  margin-bottom: 14px;\n  max-height: 150px;\n  overflow-y: auto;\n  text-align: left;\n  font-size: 12px;\n  color: #d7f2e2;\n}\n.modal-actions {\n  display: flex;\n  justify-content: center;\n  gap: 12px;\n}\n\n.rotate-tip {\n  position: fixed;\n  inset: 0;\n  background: rgba(8, 30, 19, 0.94);\n  z-index: 200;\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  padding: 20px;\n}\n.rotate-tip-box {\n  text-align: center;\n}\n.rotate-icon {\n  font-size: 48px;\n  margin-bottom: 10px;\n}\n\n/* ====== 动画 ====== */\n@keyframes pulseBadge {\n  from { transform: scale(1); }\n  to { transform: scale(1.14); }\n}\n@keyframes blinkAlarm {\n  from { opacity: 1; }\n  to { opacity: 0.45; }\n}\n@keyframes popIn {\n  from { transform: scale(0.7); opacity: 0; }\n  to { transform: scale(1); opacity: 1; }\n}\n@keyframes boomScale {\n  0% { transform: scale(0.3); opacity: 0; }\n  70% { transform: scale(1.15); opacity: 1; }\n  100% { transform: scale(1); opacity: 1; }\n}\n@keyframes screenShake {\n  0%, 100% { transform: translate(0, 0); }\n  20% { transform: translate(-8px, 6px); }\n  40% { transform: translate(8px, -6px); }\n  60% { transform: translate(-6px, -4px); }\n  80% { transform: translate(6px, 4px); }\n}\n@keyframes fadeToast {\n  0% { opacity: 0; transform: translateY(-8px); }\n  12% { opacity: 1; transform: translateY(0); }\n  82% { opacity: 1; }\n  100% { opacity: 0; transform: translateY(-6px); }\n}\n\n/* ====== 移动端横屏与小屏适配 ====== */\n@media (max-width: 780px), (max-height: 520px) {\n  :root {\n    --card-w: 52px;\n    --card-h: 76px;\n  }\n  .playing-card {\n    margin-left: -26px;\n  }\n  .card-rank { font-size: 13px; }\n  .card-suit { font-size: 11px; }\n  .card-center-suit { font-size: 20px; right: 5px; bottom: 5px; }\n  .opponent-seat { width: 135px; top: 8px; }\n  .seat-card { min-width: 118px; padding: 5px 8px; }\n  .self-played-zone { bottom: 150px; }\n  .mini-card { width: 32px; height: 46px; margin-left: -15px; }\n  .fx-text { font-size: 40px; }\n}\n\n</style>\n</head>\n<body>\n  <!-- 竖屏提示（移动端横屏体验更佳） -->\n  <div id=\"rotate-tip\" class=\"rotate-tip hidden\">\n    <div class=\"rotate-tip-box\">\n      <div class=\"rotate-icon\">📱</div>\n      <p>建议将手机<strong>横屏</strong>游玩，出牌视野更佳</p>\n      <button id=\"dismiss-rotate\" class=\"btn btn-secondary btn-sm\">继续竖屏玩</button>\n    </div>\n  </div>\n\n  <!-- 大厅视图 -->\n  <div id=\"lobby-view\" class=\"lobby-view\">\n    <div class=\"lobby-card\">\n      <div class=\"logo-badge\">♠ ♥ ♣ ♦</div>\n      <h1>跑得快 · 联机版</h1>\n      <p class=\"subtitle\">3人局 · 48张牌（含红桃2、3张A）· 有大必管 · 报单必顶</p>\n\n      <div class=\"form-group\">\n        <label for=\"player-name\">你的昵称</label>\n        <input id=\"player-name\" type=\"text\" maxlength=\"12\" placeholder=\"输入昵称（如：阿明）\" />\n      </div>\n\n      <button id=\"btn-create\" class=\"btn btn-primary btn-lg\">创建新房间</button>\n\n      <div class=\"divider\"><span>或输入房间号加入</span></div>\n\n      <div class=\"join-row\">\n        <input id=\"room-code-input\" type=\"text\" inputmode=\"numeric\" maxlength=\"6\" placeholder=\"输入6位房间号\" />\n        <button id=\"btn-join\" class=\"btn btn-gold\">加入房间</button>\n      </div>\n\n      <p id=\"lobby-error\" class=\"error-text\"></p>\n      <div class=\"rule-brief\">\n        <span>首局♠3先出</span>\n        <span>炸弹即时结算(±10)</span>\n        <span>全关翻倍(×2)</span>\n        <span>剩1张免扣</span>\n      </div>\n    </div>\n  </div>\n\n  <!-- 牌桌视图 -->\n  <div id=\"game-view\" class=\"game-view hidden\">\n    <!-- 顶部信息栏 -->\n    <header class=\"top-bar\">\n      <div class=\"top-left\">\n        <span class=\"pill\">房号：<strong id=\"display-room-id\">------</strong></span>\n        <button id=\"btn-copy-link\" class=\"btn btn-mini\">复制链接</button>\n        <span class=\"pill\">第 <strong id=\"display-round\">0</strong> 局</span>\n      </div>\n      <div class=\"top-right\">\n        <span id=\"status-badge\" class=\"pill pill-accent\">等待开局</span>\n        <button id=\"btn-leave\" class=\"btn btn-mini btn-danger\">退出</button>\n      </div>\n    </header>\n\n    <!-- 绿色牌桌主区域 -->\n    <main class=\"table-area\">\n      <!-- 左侧玩家（上家） -->\n      <section id=\"seat-left\" class=\"opponent-seat seat-left\">\n        <div class=\"seat-card\">\n          <div class=\"avatar\">左</div>\n          <div class=\"player-meta\">\n            <div class=\"player-name\" id=\"left-name\">等待加入</div>\n            <div class=\"player-score\">积分: <span id=\"left-score\">0</span></div>\n          </div>\n          <div id=\"left-card-count\" class=\"card-count-badge hidden\">0</div>\n        </div>\n        <div id=\"left-alarm\" class=\"alarm-tag hidden\">报单!</div>\n        <div id=\"left-played\" class=\"played-zone\"></div>\n      </section>\n\n      <!-- 右侧玩家（下家） -->\n      <section id=\"seat-right\" class=\"opponent-seat seat-right\">\n        <div class=\"seat-card\">\n          <div class=\"avatar\">右</div>\n          <div class=\"player-meta\">\n            <div class=\"player-name\" id=\"right-name\">等待加入</div>\n            <div class=\"player-score\">积分: <span id=\"right-score\">0</span></div>\n          </div>\n          <div id=\"right-card-count\" class=\"card-count-badge hidden\">0</div>\n        </div>\n        <div id=\"right-alarm\" class=\"alarm-tag hidden\">报单!</div>\n        <div id=\"right-played\" class=\"played-zone\"></div>\n      </section>\n\n      <!-- 桌面中央：等待面板 或 出牌提示 -->\n      <div class=\"table-center\">\n        <!-- 等待房间面板 -->\n        <div id=\"waiting-panel\" class=\"waiting-panel hidden\">\n          <h2>等待玩家入座（<span id=\"waiting-count\">1</span>/3）</h2>\n          <div id=\"waiting-players\" class=\"waiting-players\"></div>\n          <div class=\"waiting-actions\">\n            <button id=\"btn-add-bot\" class=\"btn btn-gold\">添加机器人</button>\n            <button id=\"btn-start-game\" class=\"btn btn-primary\">开始游戏</button>\n          </div>\n          <p class=\"waiting-tip\">提示：把房间号或链接发给朋友即可联机，人不够可加机器人测试</p>\n        </div>\n\n        <!-- 游戏中牌桌提示 -->\n        <div id=\"table-tip\" class=\"table-tip hidden\"></div>\n      </div>\n\n      <!-- 自己刚刚出的牌 -->\n      <div id=\"self-played\" class=\"self-played-zone\"></div>\n\n      <!-- 自己操作区与手牌 -->\n      <section class=\"self-area\">\n        <div id=\"turn-notice\" class=\"turn-notice hidden\"></div>\n        <div id=\"action-bar\" class=\"action-bar hidden\">\n          <button id=\"btn-pass\" class=\"btn btn-secondary\">不出</button>\n          <button id=\"btn-hint\" class=\"btn btn-gold\">提示</button>\n          <button id=\"btn-play\" class=\"btn btn-primary\">出牌</button>\n        </div>\n\n        <div class=\"self-info-row\">\n          <div class=\"self-meta\">\n            <span class=\"avatar avatar-self\">我</span>\n            <strong id=\"self-name\">我</strong>\n            <span class=\"self-score\">积分: <span id=\"self-score\">0</span></span>\n            <span id=\"self-count-badge\" class=\"card-count-inline hidden\">剩 16 张</span>\n          </div>\n          <div id=\"self-alarm\" class=\"alarm-tag hidden\">已报单!</div>\n        </div>\n\n        <div id=\"hand-container\" class=\"hand-container\" aria-label=\"我的手牌\"></div>\n      </section>\n    </main>\n  </div>\n\n  <!-- 飘字提示 Toast -->\n  <div id=\"toast-container\" class=\"toast-container\"></div>\n\n  <!-- 大特效层（炸弹/报单） -->\n  <div id=\"fx-overlay\" class=\"fx-overlay hidden\">\n    <div id=\"fx-text\" class=\"fx-text\"></div>\n    <div id=\"fx-sub\" class=\"fx-sub\"></div>\n  </div>\n\n  <!-- 结算弹窗 -->\n  <div id=\"result-modal\" class=\"modal hidden\">\n    <div class=\"modal-box\">\n      <h2 id=\"result-title\">本局结算</h2>\n      <div id=\"result-table\" class=\"result-table\"></div>\n      <div id=\"result-hands\" class=\"result-hands\"></div>\n      <div class=\"modal-actions\">\n        <button id=\"btn-close-result\" class=\"btn btn-secondary\">查看牌桌</button>\n        <button id=\"btn-next-round\" class=\"btn btn-primary\">再来一局</button>\n      </div>\n    </div>\n  </div>\n\n  <script src=\"/socket.io/socket.io.js\"></script>\n  <script>\n(() => {\n  'use strict';\n\n  const STORAGE_KEY = 'pdk_session_v1';\n  const socket = io();\n\n  // ====== 状态 ======\n  let session = loadSession();\n  let gameState = null;\n  let selectedIds = new Set();\n  let hintOptions = [];\n  let hintIndex = 0;\n  let dismissRotate = false;\n\n  // 滑动多选状态\n  let isDragging = false;\n  let dragMode = 'select'; // 'select' | 'unselect'\n  let dragTouchedIds = new Set();\n\n  // ====== DOM 引用 ======\n  const el = {\n    rotateTip: document.getElementById('rotate-tip'),\n    dismissRotate: document.getElementById('dismiss-rotate'),\n    lobbyView: document.getElementById('lobby-view'),\n    gameView: document.getElementById('game-view'),\n    playerName: document.getElementById('player-name'),\n    roomCodeInput: document.getElementById('room-code-input'),\n    btnCreate: document.getElementById('btn-create'),\n    btnJoin: document.getElementById('btn-join'),\n    lobbyError: document.getElementById('lobby-error'),\n    displayRoomId: document.getElementById('display-room-id'),\n    displayRound: document.getElementById('display-round'),\n    statusBadge: document.getElementById('status-badge'),\n    btnCopyLink: document.getElementById('btn-copy-link'),\n    btnLeave: document.getElementById('btn-leave'),\n    waitingPanel: document.getElementById('waiting-panel'),\n    waitingCount: document.getElementById('waiting-count'),\n    waitingPlayers: document.getElementById('waiting-players'),\n    btnAddBot: document.getElementById('btn-add-bot'),\n    btnStartGame: document.getElementById('btn-start-game'),\n    tableTip: document.getElementById('table-tip'),\n    turnNotice: document.getElementById('turn-notice'),\n    actionBar: document.getElementById('action-bar'),\n    btnPass: document.getElementById('btn-pass'),\n    btnHint: document.getElementById('btn-hint'),\n    btnPlay: document.getElementById('btn-play'),\n    handContainer: document.getElementById('hand-container'),\n    selfName: document.getElementById('self-name'),\n    selfScore: document.getElementById('self-score'),\n    selfCountBadge: document.getElementById('self-count-badge'),\n    selfAlarm: document.getElementById('self-alarm'),\n    selfPlayed: document.getElementById('self-played'),\n    toastContainer: document.getElementById('toast-container'),\n    fxOverlay: document.getElementById('fx-overlay'),\n    fxText: document.getElementById('fx-text'),\n    fxSub: document.getElementById('fx-sub'),\n    resultModal: document.getElementById('result-modal'),\n    resultTitle: document.getElementById('result-title'),\n    resultTable: document.getElementById('result-table'),\n    resultHands: document.getElementById('result-hands'),\n    btnCloseResult: document.getElementById('btn-close-result'),\n    btnNextRound: document.getElementById('btn-next-round'),\n  };\n\n  // ====== 初始化：URL房间号 & 断线重连 ======\n  const params = new URLSearchParams(window.location.search);\n  const urlRoom = params.get('room');\n  if (urlRoom) {\n    el.roomCodeInput.value = urlRoom;\n  }\n  if (session && session.name) {\n    el.playerName.value = session.name;\n  }\n\n  function loadSession() {\n    try {\n      return JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');\n    } catch {\n      return null;\n    }\n  }\n\n  function saveSession(data) {\n    session = data;\n    if (data) {\n      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));\n    } else {\n      localStorage.removeItem(STORAGE_KEY);\n    }\n  }\n\n  // 竖屏提示检测\n  function checkOrientation() {\n    const isPortraitMobile = window.innerWidth < 600 && window.innerHeight > window.innerWidth;\n    if (isPortraitMobile && !dismissRotate && !el.gameView.classList.contains('hidden')) {\n      el.rotateTip.classList.remove('hidden');\n    } else {\n      el.rotateTip.classList.add('hidden');\n    }\n  }\n  window.addEventListener('resize', checkOrientation);\n  el.dismissRotate.addEventListener('click', () => {\n    dismissRotate = true;\n    el.rotateTip.classList.add('hidden');\n  });\n\n  // ====== Socket 连接与自动重连 ======\n  socket.on('connect', () => {\n    if (session && session.roomId && session.token) {\n      socket.emit('reconnect_room', { roomId: session.roomId, token: session.token }, (res) => {\n        if (!res || !res.ok) {\n          saveSession(session && session.name ? { name: session.name } : null);\n          showLobby();\n        }\n      });\n    }\n  });\n\n  socket.on('room_state', (state) => {\n    const prevTurnId = gameState ? gameState.currentTurnPlayerId : null;\n    gameState = state;\n\n    // 切换回合或重新发牌时重置提示\n    if (prevTurnId !== state.currentTurnPlayerId) {\n      hintOptions = [];\n      hintIndex = 0;\n    }\n\n    // 清理已经不在手牌里的选中项\n    const handIds = new Set(state.myHand.map((c) => c.id));\n    for (const id of Array.from(selectedIds)) {\n      if (!handIds.has(id)) selectedIds.delete(id);\n    }\n\n    showGame();\n    renderState(state);\n    checkOrientation();\n  });\n\n  socket.on('toast', ({ text }) => showToast(text));\n\n  socket.on('play_effect', ({ playerName, pattern }) => {\n    if (pattern.type === 'bomb') {\n      showFx('💣 炸弹!', `${playerName} 打出四个${pattern.mainRank === 14 ? 'A' : pattern.mainRank === 15 ? '2' : pattern.mainRank === 11 ? 'J' : pattern.mainRank === 12 ? 'Q' : pattern.mainRank === 13 ? 'K' : pattern.mainRank}`, true);\n    } else if (pattern.type === 'airplane') {\n      showFx('✈ 飞机!', `${playerName} 打出${pattern.name}`, false);\n    } else if (pattern.type === 'pair_seq') {\n      showToast(`${playerName}：连对`);\n    } else if (pattern.type === 'straight') {\n      showToast(`${playerName}：顺子`);\n    }\n  });\n\n  socket.on('bomb_settled', ({ byPlayerName, changes }) => {\n    const summary = changes\n      .map((c) => `${c.name}${c.delta >= 0 ? '+' : ''}${c.delta}`)\n      .join(' / ');\n    showToast(`炸弹即时结算（${byPlayerName}）：${summary}`);\n  });\n\n  socket.on('single_alarm', ({ playerName }) => {\n    showFx('⚠️ 报单!', `${playerName} 只剩 1 张牌！`, false);\n  });\n\n  socket.on('pass_effect', ({ playerName }) => {\n    showToast(`${playerName} 不出`);\n  });\n\n  socket.on('round_over', (result) => {\n    renderResultModal(result);\n  });\n\n  // ====== 大厅操作 ======\n  el.btnCreate.addEventListener('click', () => {\n    const name = el.playerName.value.trim() || '玩家';\n    el.lobbyError.textContent = '';\n    socket.emit('create_room', { name }, (res) => {\n      if (!res || !res.ok) {\n        el.lobbyError.textContent = res?.error || '创建失败';\n        return;\n      }\n      saveSession({ roomId: res.roomId, playerId: res.playerId, token: res.token, name });\n    });\n  });\n\n  el.btnJoin.addEventListener('click', () => {\n    const name = el.playerName.value.trim() || '玩家';\n    const roomId = el.roomCodeInput.value.trim();\n    if (!roomId) {\n      el.lobbyError.textContent = '请输入房间号';\n      return;\n    }\n    el.lobbyError.textContent = '';\n    socket.emit('join_room', { roomId, name }, (res) => {\n      if (!res || !res.ok) {\n        el.lobbyError.textContent = res?.error || '加入失败';\n        return;\n      }\n      saveSession({ roomId: res.roomId, playerId: res.playerId, token: res.token, name });\n    });\n  });\n\n  // ====== 顶部按钮 ======\n  el.btnCopyLink.addEventListener('click', async () => {\n    if (!gameState) return;\n    const url = `${window.location.origin}${window.location.pathname}?room=${gameState.roomId}`;\n    try {\n      await navigator.clipboard.writeText(url);\n      showToast('已复制邀请链接，发给朋友即可加入！');\n    } catch {\n      showToast(`房间号：${gameState.roomId}（请手动复制地址栏）`);\n    }\n  });\n\n  el.btnLeave.addEventListener('click', () => {\n    socket.emit('leave_room', {}, () => {\n      const name = session?.name || '';\n      saveSession(name ? { name } : null);\n      gameState = null;\n      selectedIds.clear();\n      el.resultModal.classList.add('hidden');\n      showLobby();\n    });\n  });\n\n  // ====== 等待面板按钮 ======\n  el.btnAddBot.addEventListener('click', () => {\n    socket.emit('add_bot', {}, (res) => {\n      if (res && !res.ok) showToast(res.error);\n    });\n  });\n\n  el.btnStartGame.addEventListener('click', () => {\n    socket.emit('start_game', {}, (res) => {\n      if (res && !res.ok) showToast(res.error);\n    });\n  });\n\n  // ====== 出牌 / 提示 / 不出 ======\n  el.btnPlay.addEventListener('click', () => {\n    if (!gameState || selectedIds.size === 0) {\n      showToast('请先点击或滑动选择要出的牌');\n      return;\n    }\n    socket.emit('play_cards', { cardIds: Array.from(selectedIds) }, (res) => {\n      if (res && !res.ok) {\n        showToast(res.error);\n      } else {\n        selectedIds.clear();\n        hintOptions = [];\n        hintIndex = 0;\n      }\n    });\n  });\n\n  el.btnPass.addEventListener('click', () => {\n    socket.emit('pass_turn', {}, (res) => {\n      if (res && !res.ok) showToast(res.error);\n    });\n  });\n\n  el.btnHint.addEventListener('click', () => {\n    if (!gameState) return;\n    if (hintOptions.length === 0) {\n      socket.emit('request_hint', {}, (res) => {\n        if (!res || !res.ok || !res.options || res.options.length === 0) {\n          showToast('没有能管住上家的牌，请点击“不出”');\n          return;\n        }\n        hintOptions = res.options;\n        hintIndex = 0;\n        applyHint();\n      });\n    } else {\n      hintIndex = (hintIndex + 1) % hintOptions.length;\n      applyHint();\n    }\n  });\n\n  function applyHint() {\n    const opt = hintOptions[hintIndex];\n    if (!opt) return;\n    selectedIds = new Set(opt.cardIds);\n    renderHand(gameState.myHand, gameState.isFirstPlayOfFirstRound);\n    showToast(`提示：${opt.patternName}`);\n  }\n\n  // ====== 结算弹窗按钮 ======\n  el.btnCloseResult.addEventListener('click', () => {\n    el.resultModal.classList.add('hidden');\n  });\n  el.btnNextRound.addEventListener('click', () => {\n    el.resultModal.classList.add('hidden');\n    socket.emit('start_game', {}, (res) => {\n      if (res && !res.ok) showToast(res.error);\n    });\n  });\n\n  // ====== 渲染逻辑 ======\n  function showLobby() {\n    el.lobbyView.classList.remove('hidden');\n    el.gameView.classList.add('hidden');\n  }\n\n  function showGame() {\n    el.lobbyView.classList.add('hidden');\n    el.gameView.classList.remove('hidden');\n  }\n\n  function renderState(state) {\n    el.displayRoomId.textContent = state.roomId;\n    el.displayRound.textContent = state.roundNumber;\n\n    const statusText = {\n      waiting: '等待入座',\n      playing: '对局中',\n      finished: '本局结束',\n    };\n    el.statusBadge.textContent = statusText[state.status] || state.status;\n\n    const me = state.players.find((p) => p.id === state.myPlayerId);\n    const isHost = state.hostId === state.myPlayerId;\n\n    // 计算相对座位：按 seat 顺序，下家在右，上家在左\n    let rightPlayer = null;\n    let leftPlayer = null;\n    if (me) {\n      const rightSeat = (me.seat + 1) % 3;\n      const leftSeat = (me.seat + 2) % 3;\n      rightPlayer = state.players.find((p) => p.seat === rightSeat) || null;\n      leftPlayer = state.players.find((p) => p.seat === leftSeat) || null;\n    }\n\n    renderOpponent('left', leftPlayer, state);\n    renderOpponent('right', rightPlayer, state);\n\n    // 自己信息\n    el.selfName.textContent = me ? `${me.name}${isHost ? ' (房主)' : ''}` : '我';\n    el.selfScore.textContent = me ? me.score : 0;\n    if (state.status === 'playing' && me) {\n      el.selfCountBadge.classList.remove('hidden');\n      el.selfCountBadge.textContent = `剩 ${me.hand ? me.hand.length : state.myHand.length} 张`;\n      el.selfCountBadge.classList.toggle('warn-red', state.myHand.length === 1 || state.myHand.length > 10);\n      el.selfAlarm.classList.toggle('hidden', state.myHand.length !== 1);\n    } else {\n      el.selfCountBadge.classList.add('hidden');\n      el.selfAlarm.classList.add('hidden');\n    }\n\n    // 等待面板\n    if (state.status === 'waiting') {\n      el.waitingPanel.classList.remove('hidden');\n      el.waitingCount.textContent = state.players.length;\n      el.waitingPlayers.innerHTML = '';\n      for (const p of state.players) {\n        const chip = document.createElement('div');\n        chip.className = 'waiting-chip';\n        chip.innerHTML = `<span>${escapeHtml(p.name)}${p.id === state.hostId ? ' 👑' : ''}</span>`;\n        if (isHost && p.isBot) {\n          const rmBtn = document.createElement('button');\n          rmBtn.textContent = '移除';\n          rmBtn.onclick = () => socket.emit('remove_bot', { botId: p.id });\n          chip.appendChild(rmBtn);\n        }\n        el.waitingPlayers.appendChild(chip);\n      }\n      el.btnAddBot.disabled = !isHost || state.players.length >= 3;\n      el.btnStartGame.disabled = !isHost || state.players.length !== 3;\n      el.tableTip.classList.add('hidden');\n    } else {\n      el.waitingPanel.classList.add('hidden');\n      el.tableTip.classList.remove('hidden');\n      if (state.status === 'playing') {\n        const turnPlayer = state.players.find((p) => p.id === state.currentTurnPlayerId);\n        if (turnPlayer) {\n          el.tableTip.textContent = turnPlayer.id === state.myPlayerId\n            ? '轮到你出牌！'\n            : `等待 ${turnPlayer.name} 出牌...`;\n        }\n      } else {\n        el.tableTip.textContent = isHost ? '本局已结束，房主可点击“再来一局”' : '本局已结束，等待房主开始下一局';\n      }\n    }\n\n    // 自己已出牌区\n    renderPlayedZone(el.selfPlayed, me, state.status);\n\n    // 操作按钮区\n    const isMyTurn = state.status === 'playing' && state.currentTurnPlayerId === state.myPlayerId;\n    el.actionBar.classList.toggle('hidden', !isMyTurn);\n    if (isMyTurn) {\n      el.btnPass.disabled = !state.canPass;\n      const notices = [];\n      if (state.isFirstPlayOfFirstRound) notices.push('首局第一手必须包含♠3');\n      if (state.mustBeat) notices.push('有大必管（不能过）');\n      if (state.nextIsSingleAlarm) notices.push('下家报单！出单张必须顶最大');\n      if (notices.length > 0) {\n        el.turnNotice.textContent = notices.join(' · ');\n        el.turnNotice.classList.remove('hidden');\n      } else {\n        el.turnNotice.classList.add('hidden');\n      }\n    } else {\n      el.turnNotice.classList.add('hidden');\n    }\n\n    // 手牌渲染\n    renderHand(state.myHand, state.isFirstPlayOfFirstRound);\n\n    // 控制结算弹窗“再来一局”按钮仅房主可点\n    el.btnNextRound.disabled = !isHost;\n    el.btnNextRound.textContent = isHost ? '再来一局' : '等待房主开局';\n  }\n\n  function renderOpponent(side, player, state) {\n    const nameEl = document.getElementById(`${side}-name`);\n    const scoreEl = document.getElementById(`${side}-score`);\n    const countEl = document.getElementById(`${side}-card-count`);\n    const alarmEl = document.getElementById(`${side}-alarm`);\n    const playedEl = document.getElementById(`${side}-played`);\n    const cardEl = document.querySelector(`#seat-${side} .seat-card`);\n\n    if (!player) {\n      nameEl.textContent = '空位';\n      scoreEl.textContent = '-';\n      countEl.classList.add('hidden');\n      alarmEl.classList.add('hidden');\n      playedEl.innerHTML = '';\n      cardEl.classList.remove('active-turn', 'offline');\n      return;\n    }\n\n    nameEl.textContent = `${player.name}${player.online ? '' : '(掉线)'}`;\n    scoreEl.textContent = player.score;\n    cardEl.classList.toggle('offline', !player.online);\n    cardEl.classList.toggle('active-turn', state.status === 'playing' && state.currentTurnPlayerId === player.id);\n\n    if (state.status === 'playing' || state.status === 'finished') {\n      countEl.classList.remove('hidden');\n      countEl.textContent = player.cardCount;\n      countEl.classList.toggle('warn-high', player.cardCount > 10);\n      countEl.classList.toggle('warn-single', player.cardCount === 1);\n      alarmEl.classList.toggle('hidden', player.cardCount !== 1);\n    } else {\n      countEl.classList.add('hidden');\n      alarmEl.classList.add('hidden');\n    }\n\n    renderPlayedZone(playedEl, player, state.status);\n  }\n\n  function renderPlayedZone(container, player, status) {\n    container.innerHTML = '';\n    if (!player || status === 'waiting') return;\n    if (player.lastAction === 'pass') {\n      const div = document.createElement('div');\n      div.className = 'pass-label';\n      div.textContent = '不出';\n      container.appendChild(div);\n      return;\n    }\n    if (player.lastPlayedCards && player.lastPlayedCards.length > 0) {\n      const wrap = document.createElement('div');\n      wrap.className = 'mini-cards';\n      for (const c of player.lastPlayedCards) {\n        const mc = document.createElement('div');\n        mc.className = `mini-card ${c.color}`;\n        mc.innerHTML = `<span class=\"r\">${c.label}</span><span class=\"s\">${c.suitSymbol}</span>`;\n        wrap.appendChild(mc);\n      }\n      container.appendChild(wrap);\n    }\n  }\n\n  function renderHand(hand, markSpade3) {\n    el.handContainer.innerHTML = '';\n    if (!hand || hand.length === 0) return;\n\n    for (const c of hand) {\n      const cardEl = document.createElement('div');\n      cardEl.className = `playing-card ${c.color}`;\n      if (selectedIds.has(c.id)) cardEl.classList.add('selected');\n      if (markSpade3 && c.id === 'S3') cardEl.classList.add('spade3-mark');\n      cardEl.dataset.cardId = c.id;\n      cardEl.innerHTML = `\n        <div class=\"card-corner\">\n          <span class=\"card-rank\">${c.label}</span>\n          <span class=\"card-suit\">${c.suitSymbol}</span>\n        </div>\n        <div class=\"card-center-suit\">${c.suitSymbol}</div>\n      `;\n      el.handContainer.appendChild(cardEl);\n    }\n  }\n\n  // ====== 点击 + 滑动多选逻辑 ======\n  el.handContainer.addEventListener('pointerdown', (e) => {\n    const cardEl = e.target.closest('.playing-card');\n    if (!cardEl) return;\n    e.preventDefault();\n    const id = cardEl.dataset.cardId;\n    isDragging = true;\n    dragTouchedIds = new Set([id]);\n    dragMode = selectedIds.has(id) ? 'unselect' : 'select';\n    toggleCardSelection(id, dragMode === 'select');\n  });\n\n  window.addEventListener('pointermove', (e) => {\n    if (!isDragging) return;\n    const hit = document.elementFromPoint(e.clientX, e.clientY);\n    const cardEl = hit ? hit.closest('.playing-card') : null;\n    if (!cardEl) return;\n    const id = cardEl.dataset.cardId;\n    if (!dragTouchedIds.has(id)) {\n      dragTouchedIds.add(id);\n      toggleCardSelection(id, dragMode === 'select');\n    }\n  });\n\n  window.addEventListener('pointerup', () => {\n    isDragging = false;\n    dragTouchedIds.clear();\n  });\n\n  function toggleCardSelection(id, select) {\n    if (select) selectedIds.add(id);\n    else selectedIds.delete(id);\n    const cardEl = el.handContainer.querySelector(`[data-card-id=\"${id}\"]`);\n    if (cardEl) cardEl.classList.toggle('selected', select);\n  }\n\n  // ====== 结算弹窗 ======\n  function renderResultModal(result) {\n    el.resultTitle.textContent = `第 ${result.roundNumber} 局结算 · 赢家：${result.winnerName}`;\n    el.resultTable.innerHTML = '';\n    for (const d of result.details) {\n      const row = document.createElement('div');\n      row.className = 'result-row';\n      const deltaClass = d.delta >= 0 ? 'plus' : 'minus';\n      const deltaSign = d.delta > 0 ? '+' : '';\n      const tagHtml = d.tag ? `<span class=\"result-tag\">${d.tag}</span>` : '';\n      row.innerHTML = `\n        <span><strong>${escapeHtml(d.name)}</strong>${tagHtml}</span>\n        <span>剩 ${d.remain} 张</span>\n        <span class=\"${deltaClass}\">${deltaSign}${d.delta} 分</span>\n      `;\n      el.resultTable.appendChild(row);\n    }\n\n    el.resultHands.innerHTML = '<strong>剩余手牌亮牌：</strong>';\n    for (const rh of result.revealedHands) {\n      const line = document.createElement('div');\n      const cardsText = rh.cards.length\n        ? rh.cards.map((c) => `${c.suitSymbol}${c.label}`).join(' ')\n        : '（已出完）';\n      line.textContent = `${rh.name}：${cardsText}`;\n      el.resultHands.appendChild(line);\n    }\n\n    el.resultModal.classList.remove('hidden');\n  }\n\n  // ====== 飘字与特效 ======\n  function showToast(text) {\n    const item = document.createElement('div');\n    item.className = 'toast-item';\n    item.textContent = text;\n    el.toastContainer.appendChild(item);\n    setTimeout(() => item.remove(), 2700);\n  }\n\n  let fxTimer = null;\n  function showFx(title, sub, shake) {\n    el.fxText.textContent = title;\n    el.fxSub.textContent = sub || '';\n    el.fxOverlay.classList.remove('hidden');\n    if (shake) {\n      document.body.classList.remove('shake');\n      void document.body.offsetWidth;\n      document.body.classList.add('shake');\n    }\n    clearTimeout(fxTimer);\n    fxTimer = setTimeout(() => {\n      el.fxOverlay.classList.add('hidden');\n    }, 1500);\n  }\n\n  function escapeHtml(str) {\n    return String(str).replace(/[&<>\"']/g, (m) => ({\n      '&': '&amp;',\n      '<': '&lt;',\n      '>': '&gt;',\n      '\"': '&quot;',\n      \"'\": '&#39;',\n    })[m]);\n  }\n})();\n\n</script>\n</body>\n</html>\n";

// ====== 4. Express + Socket.io 服务入口 ======
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
  pingTimeout: 20000,
  pingInterval: 10000,
});

const rooms = new RoomManager();

app.get('/', (_req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(INDEX_HTML);
});

app.get('/health', (_req, res) => {
  res.json({ ok: true, rooms: rooms.rooms.size });
});

function broadcastRoomState(room) {
  for (const p of room.players) {
    if (!p.isBot && p.socketId && p.online) {
      io.to(p.socketId).emit('room_state', rooms.buildPrivateState(room, p.id));
    }
  }
}

function broadcastRoomEvent(room, eventName, payload) {
  for (const p of room.players) {
    if (!p.isBot && p.socketId && p.online) {
      io.to(p.socketId).emit(eventName, payload);
    }
  }
}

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
  socket.on('create_room', ({ name } = {}, cb) => {
    const { room, player } = rooms.createRoom(socket.id, name);
    socket.join(room.id);
    if (typeof cb === 'function') {
      cb({ ok: true, roomId: room.id, playerId: player.id, token: player.token });
    }
    broadcastRoomState(room);
  });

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

  socket.on('add_bot', (_payload, cb) => {
    const ctx = rooms.getRoomBySocket(socket.id);
    if (!ctx) return cb?.({ ok: false, error: '未加入房间' });
    const res = rooms.addBot(ctx.room.id, ctx.player.id);
    if (res.error) return cb?.({ ok: false, error: res.error });
    cb?.({ ok: true });
    broadcastRoomEvent(res.room, 'toast', { text: `已添加 ${res.bot.name}` });
    broadcastRoomState(res.room);
  });

  socket.on('remove_bot', ({ botId } = {}, cb) => {
    const ctx = rooms.getRoomBySocket(socket.id);
    if (!ctx) return cb?.({ ok: false, error: '未加入房间' });
    const res = rooms.removeBot(ctx.room.id, ctx.player.id, botId);
    if (res.error) return cb?.({ ok: false, error: res.error });
    cb?.({ ok: true });
    broadcastRoomState(res.room);
  });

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

  socket.on('leave_room', (_payload, cb) => {
    const res = rooms.leaveRoom(socket.id);
    if (res && res.room) {
      socket.leave(res.room.id);
      broadcastRoomEvent(res.room, 'toast', { text: `${res.player.name} 离开了房间` });
      broadcastRoomState(res.room);
    }
    cb?.({ ok: true });
  });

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