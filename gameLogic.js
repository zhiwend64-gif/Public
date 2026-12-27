'use strict';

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

module.exports = {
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
