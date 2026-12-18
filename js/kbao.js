/** 泰和K包纯逻辑：从 C:/code/kcode/cards.html 原样移植，去掉 DOM，改成回调 */
    const SUITS = [
      { key: 'S', symbol: '♠', color: 'black', name: '黑桃' },
      { key: 'H', symbol: '♥', color: 'red',   name: '红心' },
      { key: 'C', symbol: '♣', color: 'black', name: '梅花' },
      { key: 'D', symbol: '♦', color: 'red',   name: '方块' }
    ];

    // 去掉 A, 2, 3, 8 后的合法点数及大小顺序
    const RANKS = [
      { label: '4',  val: 4,  seq: 1 },
      { label: '5',  val: 5,  seq: 2 },
      { label: '6',  val: 6,  seq: 3 },
      { label: '7',  val: 7,  seq: 4 },
      { label: '9',  val: 9,  seq: 6 }, // 注意：无8，seq故意跳开5，使7和9不连续
      { label: '10', val: 10, seq: 7 },
      { label: 'J',  val: 11, seq: 8 },
      { label: 'Q',  val: 12, seq: 9 },
      { label: 'K',  val: 13, seq: 10 }
    ];

    // ==================== 全局游戏状态 ====================
    const state = {
      playerCount: 3,         // 开局页选定，2–9 人，不含 7
      pendingCount: null,
      authName: '',
      authMode: 'login',
      points: 0,
      viewMode: 'COUNT',      // 'COUNT' (仅看剩余张数) | 'OPEN' (明牌) 二选一
      roundNumber: 1,
      lastSoloWinnerId: null, // 上一局的独打方ID（用于次局先叫）
      removedK: null,         // 3/6/9人局被剔除的那张K；有值时三K最大
      players: [],
      phase: 'CHARGE',        // 'CHARGE' | 'BIDDING' | 'PLAYING' | 'GAMEOVER'
      firstCallerId: 0,       // 本局首个叫牌者ID
      chargeTurnIndex: 0,     // 问冲轮到第几个
      anyoneCharged: false,
      lastChargerId: null,
      roundKey: '',
      scorePosted: false,
      bidTurnIndex: 0,        // 当前轮到第几个顺位叫牌 (0 ~ playerCount-1)
      lastBidderId: null,     // 目前最后一个喊“要牌”的玩家ID
      soloPlayerId: null,     // 最终确定的独打方ID
      currentTurnId: 0,       // 当前出牌玩家ID
      lastPlay: null,         // 桌面上当前需要压制的牌型 { playerId, cards, combo }
      passCount: 0,           // 连续不出人数
      selectedCardIds: new Set(),
      swapOutCardId: null,
      swapInCardId: null,
      wantedCardIds: [],        // 本局已被要走（换入）的牌 id；这些牌后面的人不能再要
      turnTimer: null,
      hintSig: '',
      hintCursor: 0,
      hintTotal: 0,
      hintShown: false
    };

var hooks = {};
function setHooks(h) { hooks = h || {}; }
function showToast(msg, duration) { if (hooks.toast) hooks.toast(msg, duration); }
function playTone() {}
function onRender() { if (hooks.render) hooks.render(); }
function onPhaseBanner(text) { state.banner = text; }
    function buildFullCustomDeck() {
      const deck = [];
      for (const r of RANKS) {
        for (const s of SUITS) {
          deck.push({
            id: `${s.key}_${r.label}`,
            suit: s.key,
            suitSymbol: s.symbol,
            color: s.color,
            rank: r.label,
            val: r.val,
            seq: r.seq
          });
        }
      }
      return deck;
    }

    function shuffle(arr) {
      const a = [...arr];
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    }

    function sortCards(cards) {
      const suitOrder = { S: 4, H: 3, C: 2, D: 1 };
      return [...cards].sort((a, b) => {
        if (b.val !== a.val) return b.val - a.val;
        return suitOrder[b.suit] - suitOrder[a.suit];
      });
    }

    // ==================== 开关控制 ====================
    function usesTripleK(count) {
      return count === 3 || count === 6 || count === 9;
    }

    function shortPlayerName(player) {
      if (!player) return '';
      if (player.isHuman) return '你';
      return player.name;
    }

    function seatName(index) {
      if (index === 0) return state.authName || '我';
      return `AI人形${index}`;
    }

// ==================== 三维卡通人物（离线 SVG，分层体积光影） ====================
const CHAR3D_LOOKS = [
  { skin: ['#ffe3cc', '#f6c6a4', '#d99a74'], hair: ['#4b5563', '#1f2937', '#0b0f19'], style: 'short', shirt: ['#38bdf8', '#0e7490', '#0a4a63'], accent: '#e0f2fe', glasses: false },
  { skin: ['#f9d3b4', '#e9b48a', '#c4865c'], hair: ['#7a4a30', '#4a2c1d', '#2a160c'], style: 'bob', shirt: ['#fb7185', '#be123c', '#7f0d29'], accent: '#ffe4e6', glasses: false },
  { skin: ['#fff0e0', '#f8d7b9', '#dcae86'], hair: ['#374151', '#111827', '#030712'], style: 'bun', shirt: ['#818cf8', '#4338ca', '#2a2386'], accent: '#e0e7ff', glasses: true },
  { skin: ['#e6b48c', '#c98e63', '#9c6440'], hair: ['#334155', '#0f172a', '#020617'], style: 'curly', shirt: ['#34d399', '#047857', '#03412f'], accent: '#d1fae5', glasses: false },
  { skin: ['#fbe0bd', '#f1c27d', '#c7924f'], hair: ['#b4532a', '#7c2d12', '#451a09'], style: 'side', shirt: ['#fbbf24', '#b45309', '#7a3706'], accent: '#fef3c7', glasses: false },
  { skin: ['#f8d6ba', '#e7b98f', '#bd8a62'], hair: ['#64748b', '#334155', '#1e293b'], style: 'pony', shirt: ['#a78bfa', '#7c3aed', '#4c1d95'], accent: '#ede9fe', glasses: false },
  { skin: ['#ffe3cc', '#f6cfae', '#d6a07c'], hair: ['#71717a', '#3f3f46', '#18181b'], style: 'bun', shirt: ['#64748b', '#334155', '#1b2433'], accent: '#f1f5f9', glasses: false },
  { skin: ['#f0c39c', '#d9a273', '#a8724a'], hair: ['#3f3f46', '#18181b', '#09090b'], style: 'spike', shirt: ['#2dd4bf', '#0f766e', '#084540'], accent: '#ccfbf1', glasses: true }
];
    function countSummary(count) {
      if (count === 7) return '7 人不能开。';
      const cards = usesTripleK(count) ? 35 : 36;
      const base = Math.floor(cards / count);
      const extra = cards % count;
      const deal = extra === 0
        ? `每人 ${base} 张`
        : `${extra} 人 ${base + 1} 张，${count - extra} 人 ${base} 张`;
      const king = usesTripleK(count)
        ? '抽走 1 张 K，三 K 最大，可以吃四张炸'
        : '4 张 K 都在，四 K 最大，三 K 不能吃四张炸';
      return `${count} 人：${deal}。${king}`;
    }

    function startNewRound(resetAll = false) {
      clearTimeout(state.turnTimer);
      // 上一局若还有换牌动画没播完，作废它，回调不再推进叫牌
      state.swapSeq = (state.swapSeq || 0) + 1;
      state.swapPending = false;
      if (state.playerCount === 7) {
        return;
      }

      if (resetAll) {
        state.roundNumber = 1;
        state.lastSoloWinnerId = null;
      } else {
        state.roundNumber += 1;
      }

      // 1. 构建 36 张牌
      let deck = buildFullCustomDeck();
      state.removedK = null;

      // 2. 3/6/9 人：整副牌去掉 1 张 K，只留 3 张 K，三 K 最大。其他人数保留 4 张 K。
      if (usesTripleK(state.playerCount)) {
        const kCards = deck.filter(c => c.rank === 'K');
        const chosenK = kCards[Math.floor(Math.random() * kCards.length)];
        state.removedK = chosenK;
        deck = deck.filter(c => c.id !== chosenK.id);
      }

      deck = shuffle(deck);

      // 3. 创建玩家座位
      state.players = [];
      for (let i = 0; i < state.playerCount; i++) {
        state.players.push({
          id: i,
          name: seatName(i),
          avatar: i,
          isHuman: i === 0,
          hand: [],
          hasSwapped: false,
          charged: null,
          bidStatus: 'WAIT', // 'WAIT' | 'WANT' | 'PASS'
          lastAction: null
        });
      }

      // 4. 平均发牌
      deck.forEach((card, idx) => {
        state.players[idx % state.playerCount].hand.push(card);
      });
      state.players.forEach(p => { p.hand = sortCards(p.hand); });

      // 5. 确定本局第一个叫牌的人：首局看红心4，次局起看上一局独打方
      let starterId = 0;
      if (state.roundNumber === 1 || state.lastSoloWinnerId === null || state.lastSoloWinnerId >= state.playerCount) {
        const h4Owner = state.players.find(p => p.hand.some(c => c.id === 'H_4'));
        starterId = h4Owner ? h4Owner.id : 0;
      } else {
        starterId = state.lastSoloWinnerId;
      }

      state.phase = 'CHARGE';
      state.firstCallerId = starterId;
      state.chargeTurnIndex = 0;
      state.anyoneCharged = false;
      state.lastChargerId = null;
      state.roundKey = `${state.authName}-${Date.now()}`;
      state.scorePosted = false;
      state.bidTurnIndex = 0;
      state.lastBidderId = null;
      state.wantedCardIds = []; // 新一局重新计算已被要过的牌
      state.soloPlayerId = null;
      state.lastPlay = null;
      state.passCount = 0;
      state.selectedCardIds.clear();
      state.hintSig = '';
      state.hintCursor = 0;
      state.hintTotal = 0;
      state.hintShown = false;
      onRender();

      const starterName = state.players[starterId].name;
      const reason = state.roundNumber === 1 ? '持有 ♥4' : '上局独打方';
      showToast(`第${state.roundNumber}局开始！由【${starterName}】(${reason}) 先问是否冲`, 1800);

      processChargeTurn();
    }


    // ==================== 叫牌与换牌阶段 ====================
    function getTurnPlayer(offset) {
      const id = (state.firstCallerId + offset) % state.playerCount;
      return state.players[id];
    }

    function getCurrentBidder() {
      return getTurnPlayer(state.bidTurnIndex);
    }

    function getCurrentCharger() {
      return getTurnPlayer(state.chargeTurnIndex);
    }

    function processChargeTurn() {
      if (state.phase !== 'CHARGE') return;
      if (state.chargeTurnIndex >= state.playerCount) {
        finishCharge();
        return;
      }
      const player = getCurrentCharger();
      onPhaseBanner(`问冲：轮到【${player.name}】`);
      onRender();
      if (!player.isHuman) {
        state.turnTimer = setTimeout(() => aiDecideCharge(player), 800);
      }
    }

    function applyChargeDecision(player, yes) {
      player.charged = Boolean(yes);
      if (yes) state.lastChargerId = player.id;
      playTone(yes ? 640 : 300, 0.08);
      showToast(yes ? `${player.isHuman ? '你' : player.name}：冲` : `${player.isHuman ? '你' : player.name}：不冲`, 800);
      if (yes) {
        // 前面有人冲，后面就不能再冲了：问冲到此为止，这个冲的人独打
        clearTimeout(state.turnTimer);
        state.chargeTurnIndex = state.playerCount;
        finishCharge();
        return;
      }
      state.chargeTurnIndex += 1;
      processChargeTurn();
    }

    function aiDecideCharge(ai) {
      if (state.phase !== 'CHARGE' || getCurrentCharger().id !== ai.id) return;
      const highCards = ai.hand.filter(c => c.val >= 12).length;
      const counts = {};
      ai.hand.forEach(c => { counts[c.rank] = (counts[c.rank] || 0) + 1; });
      const bombs = Object.values(counts).filter(n => n >= 3).length;
      applyChargeDecision(ai, highCards + bombs * 2 >= 5);
    }

    function playerCharge(yes) {
      const me = state.players[0];
      if (!me || state.phase !== 'CHARGE' || getCurrentCharger().id !== 0) return;
      applyChargeDecision(me, yes);
    }

    function startPlayingAsSolo(soloId, toastText) {
      state.soloPlayerId = soloId;
      state.phase = 'PLAYING';
      state.currentTurnId = soloId;
      state.lastPlay = null;
      state.passCount = 0;
      state.selectedCardIds.clear();
      showToast(toastText, 2200);
      onRender();
      triggerNextPlayTurn();
    }

    function finishCharge() {
      state.anyoneCharged = state.players.some(p => p.charged);
      if (state.anyoneCharged) {
        const unit = state.playerCount <= 5 ? 5 : 10;
        const soloId = state.lastChargerId !== null ? state.lastChargerId : state.firstCallerId;
        startPlayingAsSolo(
          soloId,
          `有人冲，本局每人 ${unit} 分。【${state.players[soloId].name}】冲牌独打，直接出牌`
        );
        return;
      }
      state.phase = 'BIDDING';
      state.bidTurnIndex = 0;
      showToast('没人冲，开始要牌。只能换牌要牌', 1600);
      processBiddingTurn();
    }

    function processBiddingTurn() {
      if (state.bidTurnIndex >= state.playerCount) {
        finalizeBidding();
        return;
      }

      const bidder = getCurrentBidder();
      onPhaseBanner(`叫牌阶段：轮到【${bidder.name}】决定是否要牌`);
      onRender();

      if (!bidder.isHuman) {
        state.turnTimer = setTimeout(() => {
          aiDecideBid(bidder);
        }, 950);
      }
    }

    function aiDecideBid(ai) {
      // 没人冲才有要牌。AI 也只能换牌后要牌，不能空喊。
      const highCards = ai.hand.filter(c => c.val >= 12).length;
      const counts = {};
      ai.hand.forEach(c => { counts[c.rank] = (counts[c.rank] || 0) + 1; });
      const bombs = Object.values(counts).filter(n => n >= 3).length;
      const wants = (highCards + bombs * 2 >= 4) || (state.lastBidderId === null && ai.id === (state.firstCallerId + state.playerCount - 1) % state.playerCount && Math.random() > 0.35);

      if (state.phase !== 'BIDDING' || state.swapPending) return;
      let swapped = false;
      let swapNote = '';
      let swapInfo = null;
      if (wants) {
        const nonK = ai.hand.filter(c => c.rank !== 'K');
        if (nonK.length > 0) {
          const outCard = nonK[nonK.length - 1];
          const validIns = getAvailableSwapInCards(ai, outCard);
          if (validIns.length > 0) {
            const pick = validIns[0];
            const owner = state.players.find(p => p.id === pick.ownerId);
            const before = snapshotHands();
            if (exchangeOneCard(ai, outCard, owner, pick.card)) {
              swapped = true;
              const who = owner.isHuman ? '你' : shortPlayerName(owner);
              // 换出的牌背面朝上，不公开是哪张；要的牌正面亮出，可以写出来
              swapNote = `换走${who}的 ${pick.card.suitSymbol}${pick.card.rank}`;
              swapInfo = { takerId: ai.id, ownerId: owner.id, outCard, inCard: pick.card, before, after: snapshotHands() };
            }
          }
        }
      }

      if (swapped) {
        ai.bidStatus = 'WANT';
        state.lastBidderId = ai.id;
        playTone(520, 0.12);
        showToast(`${ai.name}：换牌要牌！（${swapNote}）`, 1600);
      } else {
        ai.bidStatus = 'PASS';
        playTone(280, 0.08);
        showToast(`${ai.name}：不要`, 1000);
      }

      // 换了牌：等换牌动画播完再轮到下一位
      if (swapped && swapInfo) { deferAfterSwap(swapInfo); return; }
      state.bidTurnIndex += 1;
      processBiddingTurn();
    }

    function playerBidPass() {
      if (state.swapPending) return;
      const me = state.players[0];
      me.bidStatus = 'PASS';
      state.selectedCardIds.clear();
      playTone(280, 0.08);
      state.bidTurnIndex += 1;
      processBiddingTurn();
    }

    // ==================== 专属换牌弹窗逻辑 ====================
    function getAvailableSwapInCards(taker, outCard) {
      if (!taker || !outCard || outCard.rank === 'K') return [];
      const ownedIds = new Set(taker.hand.map(c => c.id));
      const result = [];
      state.players.forEach(p => {
        if (p.id === taker.id) return;
        p.hand.forEach(c => {
          if (c.rank === 'K') return;
          if (c.rank === outCard.rank) return;
          if (ownedIds.has(c.id)) return;
          // 本局别人已经要过的那张牌，后面不能再要；同点数不同花色仍可要
          if ((state.wantedCardIds || []).includes(c.id)) return;
          result.push({ card: c, ownerId: p.id });
        });
      });
      return result.sort((a, b) => b.card.val - a.card.val);
    }

    function exchangeOneCard(taker, outCard, owner, inCard) {
      if (!taker || !owner || !outCard || !inCard || taker.id === owner.id) return false;
      if (!taker.hand.some(c => c.id === outCard.id)) return false;
      if (!owner.hand.some(c => c.id === inCard.id)) return false;
      if ((state.wantedCardIds || []).includes(inCard.id)) return false;
      taker.hand = sortCards(taker.hand.filter(c => c.id !== outCard.id).concat(inCard));
      owner.hand = sortCards(owner.hand.filter(c => c.id !== inCard.id).concat(outCard));
      taker.hasSwapped = true;
      // 记下被要走的那张（正面亮出的要的牌）；换出的背面牌不记
      if (!state.wantedCardIds) state.wantedCardIds = [];
      state.wantedCardIds.push(inCard.id);
      state.selectedCardIds.delete(outCard.id);
      state.selectedCardIds.delete(inCard.id);
      return true;
    }

    function snapshotHands() {
      const m = {};
      state.players.forEach(p => { m[p.id] = p.hand.slice(); });
      return m;
    }

    // 换牌后先让界面播换牌动画，动画结束（或没有动画界面时立刻）再推进叫牌
    function deferAfterSwap(info) {
      const seq = state.swapSeq || 0;
      const key = state.roundKey;
      let done = false;
      const cont = () => {
        if (done) return;
        done = true;
        if ((state.swapSeq || 0) !== seq || state.roundKey !== key || !state.players.length) return;
        state.swapPending = false;
        state.bidTurnIndex += 1;
        processBiddingTurn();
      };
      if (hooks.swapAnim) {
        state.swapPending = true;
        hooks.swapAnim(info, cont);
      } else {
        cont();
      }
    }

    // 换牌弹窗由界面层画；这里只保留确认换牌的规则（不能换 K、不能换同点数）
    function confirmSwapCard(outId, inId) {
      const me = state.players[0];
      if (state.swapPending) return false;
      if (state.phase !== 'BIDDING' || state.anyoneCharged || getCurrentBidder().id !== 0) return false;
      const outCard = me.hand.find(c => c.id === outId);
      let owner = null;
      let inCard = null;
      state.players.forEach(p => {
        if (p.id === me.id || inCard) return;
        const found = p.hand.find(c => c.id === inId);
        if (found) { owner = p; inCard = found; }
      });
      if (!outCard || !inCard || !owner) return false;
      if (outCard.rank === 'K' || inCard.rank === 'K' || inCard.rank === outCard.rank) return false;
      if ((state.wantedCardIds || []).includes(inCard.id)) return false;
      const before = snapshotHands();
      if (!exchangeOneCard(me, outCard, owner, inCard)) return false;
      me.bidStatus = 'WANT';
      state.lastBidderId = 0;
      state.selectedCardIds.clear();
      showToast('已换到' + shortPlayerName(owner) + '的 ' + inCard.suitSymbol + inCard.rank + '，对方拿到你换出的牌（背面朝上）', 2200);
      deferAfterSwap({ takerId: 0, ownerId: owner.id, outCard, inCard, before, after: snapshotHands() });
      return true;
    }

    // 没人冲、要牌一轮结束后：只有 1 人换牌要牌，其余都不要，则要牌方直接赢，不进入出牌。
    function finishSingleWantWin(soloId) {
      state.soloPlayerId = soloId;
      state.lastPlay = null;
      state.passCount = 0;
      state.selectedCardIds.clear();
      clearTimeout(state.turnTimer);
      const name = state.players[soloId].name;
      onPhaseBanner(`只有【${name}】要牌，要牌方直接获胜`);
      handleGameOver(state.players[soloId], true);
    }

    function finalizeBidding() {
      // 只有 1 人要牌、其余都不要：要牌方直接赢。
      // 最后一个换牌要牌的人独打；若全场都不要，则首个叫牌者强制独打
      const wanters = state.players.filter(p => p.bidStatus === 'WANT');
      if (!state.anyoneCharged && wanters.length === 1) {
        finishSingleWantWin(wanters[0].id);
        return;
      }
      if (state.lastBidderId === null) {
        startPlayingAsSolo(
          state.firstCallerId,
          `全场均未要牌，由先手【${state.players[state.firstCallerId].name}】独打！`
        );
        return;
      }
      startPlayingAsSolo(
        state.lastBidderId,
        `🔥【${state.players[state.lastBidderId].name}】换牌要牌独打（1打${state.playerCount - 1}）！`
      );
    }

    // ==================== 牌型识别与比大小引擎 ====================
    /**
     * 牌型定义：
     * - SINGLE: 单张
     * - PAIR: 对子
     * - STRAIGHT: 顺子（>=3张连续seq，7与9因无8故不连续，K封顶）
     * - PAIR_STRAIGHT: 连对（>=2对连续seq，含K；7与9不连）
     * - BOMB: 炸弹（>=3张同点数；剔除过K时3个K可吃任意4张炸，否则4个K最大）
     */
    function analyzeCards(cards) {
      if (!cards || cards.length === 0) return null;
      const sorted = [...cards].sort((a, b) => a.val - b.val);
      const n = sorted.length;

      if (n === 1) {
        return { type: 'SINGLE', mainVal: sorted[0].val, length: 1, label: `单张 ${sorted[0].rank}` };
      }

      const allSameRank = sorted.every(c => c.rank === sorted[0].rank);
      if (allSameRank) {
        if (n === 2) {
          return { type: 'PAIR', mainVal: sorted[0].val, length: 2, label: `对 ${sorted[0].rank}` };
        }
        if (n >= 3) {
          const isTripleKSupreme = Boolean(state.removedK) && sorted[0].rank === 'K' && n === 3;
          const isQuadKMax = !state.removedK && sorted[0].rank === 'K' && n === 4;
          return {
            type: 'BOMB',
            mainVal: sorted[0].val,
            length: n,
            isTripleKSupreme,
            label: isTripleKSupreme ? `👑至尊三K炸` : (isQuadKMax ? `👑四K最大` : `${n}张 ${sorted[0].rank} 炸弹`)
          };
        }
      }

      // 连对先判：至少 2 对，每个点数恰好 2 张。两对如 44-55，三对如 44-55-66，K 可进。
      if (n >= 4 && n % 2 === 0) {
        const groups = {};
        sorted.forEach(c => {
          if (!groups[c.rank]) groups[c.rank] = [];
          groups[c.rank].push(c);
        });
        const rankKeys = Object.keys(groups);
        const exactPairs = rankKeys.length >= 2 && rankKeys.every(r => groups[r].length === 2);
        if (exactPairs) {
          const seqs = rankKeys.map(r => groups[r][0].seq).sort((a, b) => a - b);
          let pairedSeq = seqs.length >= 2;
          for (let i = 1; i < seqs.length; i++) {
            if (seqs[i] - seqs[i - 1] !== 1) {
              pairedSeq = false;
              break;
            }
          }
          if (pairedSeq) {
            const pairCount = rankKeys.length;
            return {
              type: 'PAIR_STRAIGHT',
              mainVal: sorted[n - 1].val,
              length: n,
              pairCount,
              label: formatPairStraightLabel(sorted)
            };
          }
        }
      }

      // 顺子判定：至少3张，点数不能重复，相邻 seq 差值必须严格为 1（7 与 9 不连）
      if (n >= 3) {
        let isSeq = true;
        for (let i = 1; i < n; i++) {
          if (sorted[i].seq - sorted[i - 1].seq !== 1) {
            isSeq = false;
            break;
          }
        }
        const uniqueRanks = new Set(sorted.map(c => c.rank)).size === n;
        if (isSeq && uniqueRanks) {
          return {
            type: 'STRAIGHT',
            mainVal: sorted[n - 1].val,
            length: n,
            label: `${n}张顺子(${sorted[0].rank}~${sorted[n - 1].rank})`
          };
        }
      }

      return null;
    }

    function formatPairStraightLabel(sorted) {
      const parts = [];
      let last = '';
      sorted.forEach(c => {
        if (c.rank === last) return;
        last = c.rank;
        parts.push(c.rank + c.rank);
      });
      return `连对(${parts.join('-')})`;
    }

    function describeBadSelection(cards) {
      const groups = {};
      cards.forEach(c => {
        if (!groups[c.rank]) groups[c.rank] = { n: 0, seq: c.seq };
        groups[c.rank].n += 1;
      });
      const entries = Object.keys(groups)
        .map(rank => ({ rank, n: groups[rank].n, seq: groups[rank].seq }))
        .sort((a, b) => a.seq - b.seq);
      const consecutive = entries.every((e, i) => i === 0 || e.seq - entries[i - 1].seq === 1);
      if (entries.length >= 2 && consecutive && entries.every(e => e.n >= 2) && entries.some(e => e.n !== 2)) {
        return '连对每个点数正好出 2 张，多出来的先拿掉';
      }
      if (cards.length === 2 && entries.length === 2 && consecutive) {
        return '两张单牌不能出。连对要成对，例如 JJ-QQ 或 99-1010-JJ';
      }
      if (entries.length >= 2 && consecutive && entries.every(e => e.n === 1) && cards.length < 3) {
        return '顺子至少 3 张。连对是 99-1010-JJ、JJ-QQ、JJ-QQ-KK 这种';
      }
      return `已选 ${cards.length} 张 · 还不是顺子、连对或炸弹`;
    }

    function canBeat(candidateCombo, targetCombo) {
      if (!candidateCombo) return false;
      if (!targetCombo) return true; // 领出任意合法牌型

      // 炸弹规则
      if (candidateCombo.type === 'BOMB') {
        if (targetCombo.type !== 'BOMB') {
          // 炸弹可以炸任意单、双、顺子、连对
          return true;
        }
        // 双方都是炸弹：
        // 特殊规则：3人局中 3个K 最大，可以吃掉任意 4张炸弹
        if (candidateCombo.isTripleKSupreme) return true;
        if (targetCombo.isTripleKSupreme) return false;

        // 张数多的炸弹大于张数少的炸弹
        if (candidateCombo.length !== targetCombo.length) {
          return candidateCombo.length > targetCombo.length;
        }
        // 同张数炸弹比点数
        return candidateCombo.mainVal > targetCombo.mainVal;
      }

      // 非炸弹必须同牌型、同张数且主点数更大
      if (candidateCombo.type !== targetCombo.type) return false;
      if (candidateCombo.length !== targetCombo.length) return false;
      return candidateCombo.mainVal > targetCombo.mainVal;
    }

    // ==================== 出牌与轮转控制 ====================
    function triggerNextPlayTurn() {
      if (state.phase !== 'PLAYING') return;

      // 如果其他人都不要，轮回到上次出牌者，则清空桌面重新领出
      if (state.lastPlay && state.lastPlay.playerId === state.currentTurnId) {
        state.lastPlay = null;
        state.passCount = 0;
      }

      state.hintSig = '';
      state.hintCursor = 0;
      state.hintShown = false;

      const curPlayer = state.players[state.currentTurnId];
      onPhaseBanner(`出牌阶段：轮到【${curPlayer.name}】出牌`);
      onRender();

      if (!curPlayer.isHuman) {
        state.turnTimer = setTimeout(() => {
          aiPlayTurn(curPlayer);
        }, 1000);
      }
    }

    function executePlayCards(player, cards) {
      const combo = analyzeCards(cards);
      const ids = new Set(cards.map(c => c.id));
      player.hand = player.hand.filter(c => !ids.has(c.id));
      player.lastAction = { type: 'PLAY', cards, combo };

      state.lastPlay = {
        playerId: player.id,
        cards,
        combo
      };
      state.passCount = 0;

      if (player.isHuman) {
        state.selectedCardIds.clear();
      }

      playTone(combo.type === 'BOMB' ? 740 : 460, combo.type === 'BOMB' ? 0.25 : 0.12);
      if (combo.type === 'BOMB') {
        showToast(`💥 ${player.name} 炸出【${combo.label}】！`, 1500);
      }

      // 胜负判定
      if (player.hand.length === 0) {
        handleGameOver(player);
        return;
      }

      state.currentTurnId = (state.currentTurnId + 1) % state.playerCount;
      onRender();
      triggerNextPlayTurn();
    }

    function executePassTurn(player) {
      player.lastAction = { type: 'PASS' };
      state.passCount += 1;
      if (player.isHuman) {
        state.selectedCardIds.clear();
      }
      playTone(240, 0.08);

      state.currentTurnId = (state.currentTurnId + 1) % state.playerCount;
      onRender();
      triggerNextPlayTurn();
    }

    function playerSubmitPlay() {
      const me = state.players[0];
      const chosen = me.hand.filter(c => state.selectedCardIds.has(c.id));
      const combo = analyzeCards(chosen);
      if (!combo) {
        showToast('所选牌型不合法！', 1200);
        return;
      }
      if (!canBeat(combo, state.lastPlay ? state.lastPlay.combo : null)) {
        showToast('压不住上家的牌！', 1200);
        return;
      }
      executePlayCards(me, chosen);
    }

    function playerPassPlay() {
      if (!state.lastPlay || state.lastPlay.playerId === 0) {
        showToast('你当前是领出方，必须出牌！', 1200);
        return;
      }
      executePassTurn(state.players[0]);
    }

    // ==================== AI 智能出牌与队友配合 ====================
    function findAllValidMoves(hand, targetCombo) {
      const moves = [];
      const byRank = {};
      hand.forEach(c => {
        if (!byRank[c.rank]) byRank[c.rank] = [];
        byRank[c.rank].push(c);
      });

      const rankGroups = Object.values(byRank).sort((a, b) => a[0].val - b[0].val);

      // 1. 单张
      rankGroups.forEach(g => {
        const c = [g[0]];
        const combo = analyzeCards(c);
        if (canBeat(combo, targetCombo)) moves.push({ cards: c, combo });
      });

      // 2. 对子
      rankGroups.filter(g => g.length >= 2).forEach(g => {
        const c = g.slice(0, 2);
        const combo = analyzeCards(c);
        if (canBeat(combo, targetCombo)) moves.push({ cards: c, combo });
      });

      // 3. 顺子（长度 >= 3，按点数从小到大）
      const uniqueSeqCards = rankGroups.map(g => g[0]).sort((a, b) => a.seq - b.seq);
      for (let len = 3; len <= uniqueSeqCards.length; len++) {
        for (let i = 0; i <= uniqueSeqCards.length - len; i++) {
          const slice = uniqueSeqCards.slice(i, i + len);
          const combo = analyzeCards(slice);
          if (combo && combo.type === 'STRAIGHT' && canBeat(combo, targetCombo)) {
            moves.push({ cards: slice, combo });
          }
        }
      }

      // 4. 连对：连续 2 对起，3 对及以上也可以，K 可以进
      const pairRanks = rankGroups.filter(g => g.length >= 2).map(g => g.slice(0, 2));
      pairRanks.sort((a, b) => a[0].seq - b[0].seq);
      let segStart = 0;
      while (segStart < pairRanks.length) {
        let segEnd = segStart;
        while (segEnd + 1 < pairRanks.length && pairRanks[segEnd + 1][0].seq - pairRanks[segEnd][0].seq === 1) {
          segEnd += 1;
        }
        const segLen = segEnd - segStart + 1;
        if (segLen >= 2) {
          for (let len = 2; len <= segLen; len++) {
            for (let i = segStart; i <= segEnd - len + 1; i++) {
              const cards = [];
              for (let k = 0; k < len; k++) cards.push(...pairRanks[i + k]);
              const combo = analyzeCards(cards);
              if (combo && combo.type === 'PAIR_STRAIGHT' && canBeat(combo, targetCombo)) {
                moves.push({ cards, combo });
              }
            }
          }
        }
        segStart = segEnd + 1;
      }

      // 5. 炸弹（3张、4张）
      rankGroups.filter(g => g.length >= 3).forEach(g => {
        if (g.length === 4) {
          // 也可拆3张或全出4张
          const c3 = g.slice(0, 3);
          const combo3 = analyzeCards(c3);
          if (canBeat(combo3, targetCombo)) moves.push({ cards: c3, combo: combo3 });
        }
        const comboAll = analyzeCards(g);
        if (canBeat(comboAll, targetCombo)) moves.push({ cards: g, combo: comboAll });
      });

      return moves;
    }

    function aiPlayTurn(ai) {
      const targetCombo = state.lastPlay ? state.lastPlay.combo : null;
      const allMoves = findAllValidMoves(ai.hand, targetCombo);

      // 领出逻辑：优先出顺子或小对子、小单张，保留炸弹
      if (!targetCombo) {
        const nonBomb = allMoves.filter(m => m.combo.type !== 'BOMB');
        const straights = nonBomb.filter(m => m.combo.type === 'STRAIGHT')
          .sort((a, b) => a.combo.mainVal - b.combo.mainVal || a.combo.length - b.combo.length);
        if (straights.length > 0) {
          executePlayCards(ai, straights[0].cards);
          return;
        }
        const pairStraights = nonBomb.filter(m => m.combo.type === 'PAIR_STRAIGHT')
          .sort((a, b) => a.combo.mainVal - b.combo.mainVal || a.combo.length - b.combo.length);
        if (pairStraights.length > 0) {
          executePlayCards(ai, pairStraights[0].cards);
          return;
        }
        if (nonBomb.length > 0) {
          executePlayCards(ai, nonBomb[0].cards);
          return;
        }
        executePlayCards(ai, allMoves[0].cards);
        return;
      }

      // 跟牌逻辑：判断是否队友压制
      const isAiSolo = (ai.id === state.soloPlayerId);
      const isLastPlayerSolo = (state.lastPlay.playerId === state.soloPlayerId);
      const isSameTeam = (!isAiSolo && !isLastPlayerSolo);

      if (allMoves.length === 0) {
        executePassTurn(ai);
        return;
      }

      // 如果是联合方队友出的牌，且已经较大，则选择放行不压队友
      if (isSameTeam) {
        if (targetCombo.type === 'BOMB' || targetCombo.mainVal >= 11 || targetCombo.type === 'STRAIGHT' || targetCombo.type === 'PAIR_STRAIGHT') {
          executePassTurn(ai);
          return;
        }
      }

      // 优先用非炸弹压制
      const nonBombs = allMoves.filter(m => m.combo.type !== 'BOMB')
        .sort((a, b) => a.combo.mainVal - b.combo.mainVal || a.combo.length - b.combo.length);
      if (nonBombs.length > 0) {
        executePlayCards(ai, nonBombs[0].cards);
        return;
      }

      // 只剩炸弹可压：若是队友的牌则绝不用炸弹炸队友
      if (isSameTeam) {
        executePassTurn(ai);
        return;
      }

      // 对抗独打方，或独打方需要抢出牌权时使用炸弹
      const bombs = allMoves.filter(m => m.combo.type === 'BOMB');
      executePlayCards(ai, bombs[0].cards);
    }

    function hintSignature(hand, lastPlay) {
      const ids = hand.map(c => c.id).join(',');
      if (!lastPlay) return `${ids}|lead`;
      return `${ids}|${lastPlay.playerId}:${lastPlay.cards.map(c => c.id).join(',')}:${lastPlay.combo.type}:${lastPlay.combo.length}:${lastPlay.combo.mainVal}`;
    }

    // 领出：先在顺子之间从小到大轮换，再连对、对子、单张，炸弹最后。
    // 跟牌：只保留压得过桌面的牌，按点数从小到大，炸弹放最后。
    function sortHintMoves(moves, targetCombo) {
      const leadOrder = { STRAIGHT: 0, PAIR_STRAIGHT: 0, PAIR: 2, SINGLE: 3, BOMB: 4 };
      return [...moves].sort((a, b) => {
        if (!targetCombo) {
          const d = (leadOrder[a.combo.type] ?? 9) - (leadOrder[b.combo.type] ?? 9);
          if (d) return d;
        } else if (a.combo.type !== b.combo.type) {
          if (a.combo.type === 'BOMB') return 1;
          if (b.combo.type === 'BOMB') return -1;
        }
        if (a.combo.type === 'BOMB' && b.combo.type === 'BOMB') {
          if (a.combo.length !== b.combo.length) return a.combo.length - b.combo.length;
          if (a.combo.isTripleKSupreme !== b.combo.isTripleKSupreme) return a.combo.isTripleKSupreme ? 1 : -1;
          return a.combo.mainVal - b.combo.mainVal;
        }
        if (a.combo.mainVal !== b.combo.mainVal) return a.combo.mainVal - b.combo.mainVal;
        return a.combo.length - b.combo.length;
      });
    }

    function playerHintMove() {
      const me = state.players[0];
      if (state.phase !== 'PLAYING' || state.currentTurnId !== 0) return;
      const targetCombo = state.lastPlay ? state.lastPlay.combo : null;
      const moves = sortHintMoves(findAllValidMoves(me.hand, targetCombo), targetCombo);
      if (moves.length === 0) {
        state.hintShown = false;
        showToast(targetCombo ? '没有能大过桌面的牌，请点“不出”' : '没有可出的牌', 1300);
        return;
      }
      const sig = hintSignature(me.hand, state.lastPlay);
      if (sig !== state.hintSig) {
        state.hintSig = sig;
        state.hintCursor = 0;
      } else {
        state.hintCursor = (state.hintCursor + 1) % moves.length;
      }
      const pick = moves[state.hintCursor];
      state.hintTotal = moves.length;
      state.hintShown = true;
      state.selectedCardIds.clear();
      pick.cards.forEach(c => state.selectedCardIds.add(c.id));
      onRender();
      onRender();
      const cycleTip = moves.length > 1 ? `，再点切换 ${state.hintCursor + 1}/${moves.length}` : '';
      showToast(`提示：${pick.combo.label}${cycleTip}`, 1200);
    }

    function escText(value) {
      return String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    }

    function formatDelta(n) {
      return n > 0 ? `+${n}` : String(n);
    }

    function roundStake() {
      const swaps = state.players.filter(p => p.hasSwapped).length;
      if (state.anyoneCharged) {
        const unit = state.playerCount <= 5 ? 5 : 10;
        return { unit, reason: `有人冲，每人 ${unit} 分` };
      }
      if (!swaps) return { unit: 0, reason: '没人冲，也没人换牌，不计分' };
      return { unit: swaps, reason: `${swaps} 人换牌，每人 ${swaps} 分` };
    }

    function scoreDeltas(soloWon) {
      const stake = roundStake();
      const others = state.playerCount - 1;
      const deltas = state.players.map(p => {
        if (!stake.unit) return 0;
        const solo = p.id === state.soloPlayerId;
        if (soloWon) return solo ? stake.unit * others : -stake.unit;
        return solo ? -stake.unit * others : stake.unit;
      });
      return { unit: stake.unit, reason: stake.reason, deltas };
    }

    function handleGameOver(winner, singleWant = false) {
      state.phase = 'GAMEOVER';
      state.lastSoloWinnerId = state.soloPlayerId; // 下一局由本局的独打方最先叫牌

      const isSoloWin = singleWant ? true : (winner.id === state.soloPlayerId);
      const isHumanSolo = (state.soloPlayerId === 0);
      const isHumanWin = isSoloWin ? isHumanSolo : !isHumanSolo;
      const board = scoreDeltas(isSoloWin);
      if (hooks.gameOver) {
        hooks.gameOver({
          mode: 'kbao',
          emoji: isHumanWin ? '🏆' : '💔',
          title: isHumanWin ? '恭喜获胜！' : '惜败一局',
          desc: (isSoloWin
            ? (singleWant
              ? '没人冲，只有【' + state.players[state.soloPlayerId].name + '】换牌要牌，其他人都不要，要牌方直接获胜。'
              : '独打方【' + winner.name + '】率先出完，赢下这一局。')
            : '【' + winner.name + '】率先走完，独打方【' + state.players[state.soloPlayerId].name + '】输掉。'),
          sub: '下一局仍由【' + state.players[state.soloPlayerId].name + '】先问冲',
          reason: board.reason,
          lines: state.players.map((p, i) => p.name + ' ' + formatDelta(board.deltas[i])),
          delta: board.deltas[0],
          roundKey: state.roundKey
        });
      }
      onRender();
    }


module.exports = {
  SUITS, RANKS, state, setHooks, shuffle, sortCards, usesTripleK, shortPlayerName, seatName, countSummary,
  startNewRound, getCurrentBidder, getCurrentCharger, playerCharge, playerBidPass,
  getAvailableSwapInCards, confirmSwapCard, analyzeCards, describeBadSelection, canBeat,
  playerSubmitPlay, playerPassPlay, findAllValidMoves, playerHintMove, formatDelta, roundStake, scoreDeltas
};
