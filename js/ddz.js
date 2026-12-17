/** 斗地主纯逻辑：从 C:/code/kcode/cards.html 原样移植，去掉 DOM，改成回调 */
const { SUITS, shuffle } = require('./kbao');

var hooks = {};
function setHooks(h) { hooks = h || {}; }
function showToast(msg, duration) { if (hooks.toast) hooks.toast(msg, duration); }
function playTone() {}
function onRender() { if (hooks.render) hooks.render(); }
function formatDelta(n) { return n > 0 ? '+' + n : String(n); }
    const ddz = {
      authName: '',
      banner: '',
      selectedCardIds: new Set(),
      active: false,
      roundNumber: 1,
      players: [],
      phase: 'BID',
      bottom: [],
      bottomShown: false,
      bidStart: 0,
      bidTurn: 0,
      bidCount: 0,
      highBid: 0,
      highBidder: null,
      landlordId: null,
      currentTurnId: 0,
      lastPlay: null,
      passCount: 0,
      bombs: 0,
      plays: [0, 0, 0],
      roundKey: '',
      scorePosted: false,
      hintSig: '',
      hintCursor: -1,
      hintTotal: 0,
      hintShown: false,
      timer: null
    };

    function ddzBuildDeck() {
      const ranks = [
        { label: '3', val: 3, seq: 1 },
        { label: '4', val: 4, seq: 2 },
        { label: '5', val: 5, seq: 3 },
        { label: '6', val: 6, seq: 4 },
        { label: '7', val: 7, seq: 5 },
        { label: '8', val: 8, seq: 6 },
        { label: '9', val: 9, seq: 7 },
        { label: '10', val: 10, seq: 8 },
        { label: 'J', val: 11, seq: 9 },
        { label: 'Q', val: 12, seq: 10 },
        { label: 'K', val: 13, seq: 11 },
        { label: 'A', val: 14, seq: 12 },
        { label: '2', val: 15, seq: 13 }
      ];
      const deck = [];
      for (const r of ranks) {
        for (const s of SUITS) {
          deck.push({
            id: `D_${s.key}_${r.label}`,
            suit: s.key,
            suitSymbol: s.symbol,
            color: s.color,
            rank: r.label,
            val: r.val,
            seq: r.seq
          });
        }
      }
      deck.push({ id: 'D_SJ', suit: 'JOKER', suitSymbol: '', color: 'black', rank: '小王', val: 16, seq: 14 });
      deck.push({ id: 'D_BJ', suit: 'JOKER', suitSymbol: '', color: 'red', rank: '大王', val: 17, seq: 15 });
      return deck;
    }

    function ddzSort(cards) {
      const suitOrder = { S: 4, H: 3, C: 2, D: 1, JOKER: 5 };
      return [...cards].sort((a, b) => {
        if (b.val !== a.val) return b.val - a.val;
        return (suitOrder[b.suit] || 0) - (suitOrder[a.suit] || 0);
      });
    }

    function ddzGroups(cards) {
      const map = new Map();
      cards.forEach(c => {
        if (!map.has(c.val)) map.set(c.val, []);
        map.get(c.val).push(c);
      });
      return [...map.values()].map(list => ({
        val: list[0].val,
        seq: list[0].seq,
        rank: list[0].rank,
        n: list.length,
        list
      })).sort((a, b) => a.val - b.val);
    }

    function ddzConsecutive(groups) {
      if (!groups.length) return false;
      if (groups.some(g => g.val >= 15)) return false;
      for (let i = 1; i < groups.length; i++) {
        if (groups[i].seq - groups[i - 1].seq !== 1) return false;
      }
      return true;
    }

    function ddzCombo(type, mainVal, length, label) {
      return { type, mainVal, length, label };
    }

    function analyzeDdz(cards) {
      if (!cards || !cards.length) return null;
      const n = cards.length;
      const groups = ddzGroups(cards);
      const jokers = cards.filter(c => c.val >= 16);

      if (n === 2 && groups.length === 2 && cards.every(c => c.val >= 16)) {
        return ddzCombo('ROCKET', 17, 2, '王炸');
      }
      if (n === 1) return ddzCombo('SINGLE', cards[0].val, 1, `单张 ${cards[0].rank}`);
      if (n === 2 && groups.length === 1 && groups[0].n === 2) {
        return ddzCombo('PAIR', groups[0].val, 2, `对 ${groups[0].rank}`);
      }
      if (n === 3 && groups.length === 1 && groups[0].n === 3) {
        return ddzCombo('TRIPLE', groups[0].val, 3, `三张 ${groups[0].rank}`);
      }
      if (n === 4 && groups.length === 1 && groups[0].n === 4) {
        return ddzCombo('BOMB', groups[0].val, 4, `炸弹 ${groups[0].rank}`);
      }

      if (n === 4) {
        const triple = groups.find(g => g.n === 3);
        if (triple && groups.length === 2) {
          return ddzCombo('TRIPLE_ONE', triple.val, 4, `三带一 ${triple.rank}`);
        }
      }
      if (n === 5) {
        const triple = groups.find(g => g.n === 3);
        const pair = groups.find(g => g.n === 2);
        if (triple && pair && groups.length === 2) {
          return ddzCombo('TRIPLE_TWO', triple.val, 5, `三带一对 ${triple.rank}`);
        }
      }

      if (n >= 5 && groups.length === n && groups.every(g => g.n === 1) && ddzConsecutive(groups)) {
        return ddzCombo('STRAIGHT', groups[groups.length - 1].val, n, `${n}张顺子 ${groups[0].rank}~${groups[groups.length - 1].rank}`);
      }
      if (n >= 6 && n % 2 === 0 && groups.length === n / 2 && groups.every(g => g.n === 2) && groups.length >= 3 && ddzConsecutive(groups)) {
        return ddzCombo('PAIR_STRAIGHT', groups[groups.length - 1].val, n, `连对 ${groups[0].rank}~${groups[groups.length - 1].rank}`);
      }

      const triples = groups.filter(g => g.n === 3).sort((a, b) => a.seq - b.seq);
      if (triples.length >= 2 && ddzConsecutive(triples)) {
        const planeLen = triples.length;
        const tripleCards = planeLen * 3;
        if (groups.every(g => g.n === 3) && n === tripleCards) {
          return ddzCombo('PLANE', triples[triples.length - 1].val, n, `飞机 ${triples[0].rank}~${triples[triples.length - 1].rank}`);
        }
        if (n === tripleCards + planeLen) {
          const wingCards = n - tripleCards;
          const tripleVals = new Set(triples.map(g => g.val));
          const wings = cards.filter(c => !tripleVals.has(c.val));
          if (wings.length === wingCards) {
            return ddzCombo('PLANE_ONE', triples[triples.length - 1].val, n, `飞机带单 ${triples[0].rank}~${triples[triples.length - 1].rank}`);
          }
        }
        if (n === tripleCards + planeLen * 2) {
          const tripleVals = new Set(triples.map(g => g.val));
          const wingGroups = groups.filter(g => !tripleVals.has(g.val));
          if (wingGroups.length === planeLen && wingGroups.every(g => g.n === 2)) {
            return ddzCombo('PLANE_PAIR', triples[triples.length - 1].val, n, `飞机带对 ${triples[0].rank}~${triples[triples.length - 1].rank}`);
          }
        }
      }

      // 飞机的三张必须是连续的一段。上面只检查了所有三张是否连续，四张会被排除，因为炸弹不当飞机主体。
      if (n === 6) {
        const four = groups.find(g => g.n === 4);
        if (four) {
          const rest = cards.filter(c => c.val !== four.val);
          if (rest.length === 2 && !rest.every(c => c.val >= 16)) {
            return ddzCombo('FOUR_TWO', four.val, 6, `四带二 ${four.rank}`);
          }
          if (rest.length === 2 && rest.every(c => c.val >= 16)) {
            return ddzCombo('FOUR_TWO', four.val, 6, `四带二 ${four.rank}`);
          }
        }
      }
      if (n === 8) {
        const four = groups.find(g => g.n === 4);
        if (four) {
          const wingGroups = groups.filter(g => g.val !== four.val);
          if (wingGroups.length === 2 && wingGroups.every(g => g.n === 2)) {
            return ddzCombo('FOUR_TWO_PAIR', four.val, 8, `四带两对 ${four.rank}`);
          }
        }
      }
      return null;
    }

    function ddzCanBeat(candidate, target) {
      if (!candidate) return false;
      if (!target) return true;
      if (candidate.type === 'ROCKET') return target.type !== 'ROCKET';
      if (target.type === 'ROCKET') return false;
      if (candidate.type === 'BOMB') {
        if (target.type !== 'BOMB') return true;
        return candidate.mainVal > target.mainVal;
      }
      if (target.type === 'BOMB') return false;
      if (candidate.type !== target.type) return false;
      if (candidate.length !== target.length) return false;
      return candidate.mainVal > target.mainVal;
    }

    function ddzKey(cards) {
      return cards.map(c => c.id).sort().join(',');
    }

    function ddzPushMove(moves, seen, cards) {
      const combo = analyzeDdz(cards);
      if (!combo) return;
      const key = combo.type + ':' + ddzKey(cards);
      if (seen.has(key)) return;
      seen.add(key);
      moves.push({ cards: ddzSort(cards), combo });
    }

    function ddzCombos(list, k) {
      const out = [];
      const cur = [];
      function walk(start) {
        if (cur.length === k) {
          out.push(cur.slice());
          return;
        }
        for (let i = start; i < list.length; i++) {
          cur.push(list[i]);
          walk(i + 1);
          cur.pop();
        }
      }
      walk(0);
      return out;
    }

    function ddzFindMoves(hand, target) {
      const moves = [];
      const seen = new Set();
      const groups = ddzGroups(hand);
      const byVal = new Map(groups.map(g => [g.val, g]));

      groups.forEach(g => {
        ddzPushMove(moves, seen, [g.list[0]]);
        if (g.n >= 2) ddzPushMove(moves, seen, g.list.slice(0, 2));
        if (g.n >= 3) ddzPushMove(moves, seen, g.list.slice(0, 3));
        if (g.n === 4) ddzPushMove(moves, seen, g.list.slice(0, 4));
      });
      const sj = hand.find(c => c.val === 16);
      const bj = hand.find(c => c.val === 17);
      if (sj && bj) ddzPushMove(moves, seen, [sj, bj]);

      groups.filter(g => g.n >= 3).forEach(triple => {
        hand.forEach(card => {
          if (card.val === triple.val) return;
          ddzPushMove(moves, seen, triple.list.slice(0, 3).concat([card]));
        });
        groups.forEach(pair => {
          if (pair.val === triple.val || pair.n < 2) return;
          ddzPushMove(moves, seen, triple.list.slice(0, 3).concat(pair.list.slice(0, 2)));
        });
      });

      const straightRanks = groups.filter(g => g.val <= 14);
      for (let len = 5; len <= straightRanks.length; len++) {
        for (let i = 0; i <= straightRanks.length - len; i++) {
          const slice = straightRanks.slice(i, i + len);
          if (!ddzConsecutive(slice)) continue;
          ddzPushMove(moves, seen, slice.map(g => g.list[0]));
        }
      }
      const pairRanks = groups.filter(g => g.n >= 2 && g.val <= 14);
      for (let len = 3; len <= pairRanks.length; len++) {
        for (let i = 0; i <= pairRanks.length - len; i++) {
          const slice = pairRanks.slice(i, i + len);
          if (!ddzConsecutive(slice)) continue;
          const cards = [];
          slice.forEach(g => cards.push(...g.list.slice(0, 2)));
          ddzPushMove(moves, seen, cards);
        }
      }
      const tripleRanks = groups.filter(g => g.n >= 3 && g.val <= 14);
      for (let len = 2; len <= tripleRanks.length; len++) {
        for (let i = 0; i <= tripleRanks.length - len; i++) {
          const slice = tripleRanks.slice(i, i + len);
          if (!ddzConsecutive(slice)) continue;
          const body = [];
          slice.forEach(g => body.push(...g.list.slice(0, 3)));
          ddzPushMove(moves, seen, body);
          const bodyVals = new Set(slice.map(g => g.val));
          const singlePool = hand.filter(c => !bodyVals.has(c.val));
          ddzCombos(singlePool, len).forEach(wings => {
            ddzPushMove(moves, seen, body.concat(wings));
          });
          const pairPool = groups.filter(g => g.n >= 2 && !bodyVals.has(g.val));
          ddzCombos(pairPool, len).forEach(wings => {
            const cards = body.slice();
            wings.forEach(g => cards.push(...g.list.slice(0, 2)));
            ddzPushMove(moves, seen, cards);
          });
        }
      }

      groups.filter(g => g.n === 4).forEach(four => {
        const rest = hand.filter(c => c.val !== four.val);
        ddzCombos(rest, 2).forEach(wings => {
          ddzPushMove(moves, seen, four.list.concat(wings));
        });
        const pairPool = groups.filter(g => g.n >= 2 && g.val !== four.val);
        ddzCombos(pairPool, 2).forEach(wings => {
          const cards = four.list.slice();
          wings.forEach(g => cards.push(...g.list.slice(0, 2)));
          ddzPushMove(moves, seen, cards);
        });
      });

      return moves.filter(m => ddzCanBeat(m.combo, target));
    }

    function ddzSortMoves(moves) {
      return moves.slice().sort((a, b) => {
        const ab = a.combo.type === 'BOMB' || a.combo.type === 'ROCKET' ? 1 : 0;
        const bb = b.combo.type === 'BOMB' || b.combo.type === 'ROCKET' ? 1 : 0;
        if (ab !== bb) return ab - bb;
        if (a.combo.mainVal !== b.combo.mainVal) return a.combo.mainVal - b.combo.mainVal;
        return b.cards.length - a.cards.length;
      });
    }

    function ddzName(id) {
      return ddz.players[id] ? ddz.players[id].name : '';
    }

    function ddzIsFarmer(id) {
      return ddz.landlordId !== null && id !== ddz.landlordId;
    }

    function ddzClearTimer() {
      clearTimeout(ddz.timer);
    }

    function ddzStartRound(resetAll) {
      ddzClearTimer();
      ddz.active = true;

      if (resetAll) ddz.roundNumber = 1;
      else ddz.roundNumber += 1;

      const deck = shuffle(ddzBuildDeck());
      ddz.players = [0, 1, 2].map(i => ({
        id: i,
        name: i === 0 ? (ddz.authName || '我') : `AI人形${i}`,
        avatar: i,
        isHuman: i === 0,
        hand: [],
        bid: null,
        lastAction: null
      }));
      ddz.bottom = deck.slice(51);
      for (let i = 0; i < 51; i++) ddz.players[i % 3].hand.push(deck[i]);
      ddz.players.forEach(p => { p.hand = ddzSort(p.hand); });

      ddz.phase = 'BID';
      ddz.bottomShown = false;
      ddz.bidStart = Math.floor(Math.random() * 3);
      ddz.bidTurn = ddz.bidStart;
      ddz.bidCount = 0;
      ddz.highBid = 0;
      ddz.highBidder = null;
      ddz.landlordId = null;
      ddz.currentTurnId = 0;
      ddz.lastPlay = null;
      ddz.passCount = 0;
      ddz.bombs = 0;
      ddz.plays = [0, 0, 0];
      ddz.roundKey = `ddz-${ddz.authName}-${Date.now()}`;
      ddz.scorePosted = false;
      ddz.hintSig = '';
      ddz.hintCursor = -1;
      ddz.hintTotal = 0;
      ddz.hintShown = false;
      ddz.selectedCardIds.clear();

      onRender();
      showToast(`第${ddz.roundNumber}局，由【${ddzName(ddz.bidStart)}】先叫分`, 1600);
      ddzProcessBid();
    }

    function ddzBidLabel(player) {
      if (player.bid === null) return '';
      if (player.bid === 0) return '不叫';
      return `${player.bid}分`;
    }

    function ddzProcessBid() {
      if (!ddz.active || ddz.phase !== 'BID') return;
      const player = ddz.players[ddz.bidTurn];
      ddz.banner = `叫分：轮到【${player.name}】`;
      onRender();
      if (!player.isHuman) {
        ddz.timer = setTimeout(() => ddzAiBid(player), 800);
      }
    }

    function ddzHandStrength(hand) {
      let score = 0;
      const groups = ddzGroups(hand);
      groups.forEach(g => {
        if (g.val === 17) score += 4;
        else if (g.val === 16) score += 3;
        else if (g.val === 15) score += 2;
        else if (g.val === 14) score += 1;
        if (g.n === 4) score += 4;
      });
      return score;
    }

    function ddzAiBid(player) {
      if (!ddz.active || ddz.phase !== 'BID' || ddz.bidTurn !== player.id) return;
      const strength = ddzHandStrength(player.hand);
      let want = 0;
      if (strength >= 10) want = 3;
      else if (strength >= 7) want = 2;
      else if (strength >= 5) want = 1;
      if (want <= ddz.highBid) want = 0;
      ddzApplyBid(player, want);
    }

    function ddzPlayerBid(score) {
      if (!ddz.active || ddz.phase !== 'BID' || ddz.bidTurn !== 0) return;
      if (score !== 0 && score <= ddz.highBid) {
        showToast('叫分必须比前面的高', 1200);
        return;
      }
      ddzApplyBid(ddz.players[0], score);
    }

    function ddzApplyBid(player, score) {
      player.bid = score;
      if (score > ddz.highBid) {
        ddz.highBid = score;
        ddz.highBidder = player.id;
      }
      ddz.bidCount += 1;
      playTone(score ? 620 : 280, 0.08);
      if (score === 3 || ddz.bidCount >= 3) {
        ddzFinishBid();
        return;
      }
      ddz.bidTurn = (ddz.bidTurn + 1) % 3;
      ddzProcessBid();
    }

    function ddzFinishBid() {
      if (ddz.highBidder === null) {
        showToast('三家都不叫，重新发牌', 1500);
        ddz.timer = setTimeout(() => ddzStartRound(false), 900);
        ddz.roundNumber -= 1;
        return;
      }
      ddz.landlordId = ddz.highBidder;
      ddz.bottomShown = true;
      const lord = ddz.players[ddz.landlordId];
      lord.hand = ddzSort(lord.hand.concat(ddz.bottom));
      ddz.phase = 'PLAYING';
      ddz.currentTurnId = ddz.landlordId;
      ddz.lastPlay = null;
      ddz.passCount = 0;
      showToast(`【${lord.name}】叫了 ${ddz.highBid} 分，成为地主`, 1800);
      ddzNextTurn();
    }

    function ddzNextTurn() {
      if (!ddz.active || ddz.phase !== 'PLAYING') return;
      if (ddz.lastPlay && ddz.passCount >= 2) {
        ddz.lastPlay = null;
        ddz.passCount = 0;
        ddz.players.forEach(p => { p.lastAction = null; });
      }
      ddz.hintSig = '';
      ddz.hintCursor = -1;
      ddz.hintShown = false;
      const cur = ddz.players[ddz.currentTurnId];
      ddz.banner = `出牌：轮到【${cur.name}】`;
      onRender();
      if (!cur.isHuman) {
        ddz.timer = setTimeout(() => ddzAiPlay(cur), 900);
      }
    }

    function ddzPlay(player, cards) {
      const combo = analyzeDdz(cards);
      if (!combo || !ddzCanBeat(combo, ddz.lastPlay ? ddz.lastPlay.combo : null)) return;
      const ids = new Set(cards.map(c => c.id));
      player.hand = player.hand.filter(c => !ids.has(c.id));
      player.lastAction = { type: 'PLAY', cards, combo };
      ddz.lastPlay = { playerId: player.id, cards: ddzSort(cards), combo };
      ddz.passCount = 0;
      ddz.plays[player.id] += 1;
      if (combo.type === 'BOMB' || combo.type === 'ROCKET') ddz.bombs += 1;
      if (player.isHuman) ddz.selectedCardIds.clear();
      playTone(combo.type === 'BOMB' || combo.type === 'ROCKET' ? 760 : 480, 0.12);
      if (combo.type === 'BOMB' || combo.type === 'ROCKET') {
        showToast(`${player.name} 打出【${combo.label}】`, 1400);
      }
      if (player.hand.length === 0) {
        ddzGameOver(player);
        return;
      }
      ddz.currentTurnId = (ddz.currentTurnId + 1) % 3;
      ddzNextTurn();
    }

    function ddzPass(player) {
      player.lastAction = { type: 'PASS' };
      ddz.passCount += 1;
      if (player.isHuman) ddz.selectedCardIds.clear();
      playTone(240, 0.08);
      ddz.currentTurnId = (ddz.currentTurnId + 1) % 3;
      ddzNextTurn();
    }

    function ddzChooseAiMove(ai, moves) {
      const sorted = ddzSortMoves(moves);
      const finish = sorted.find(m => m.cards.length === ai.hand.length);
      if (finish) return finish;
      const target = ddz.lastPlay;
      if (target && ddzIsFarmer(ai.id) && ddzIsFarmer(target.playerId)) {
        return null;
      }
      const normal = sorted.filter(m => m.combo.type !== 'BOMB' && m.combo.type !== 'ROCKET');
      if (!target) {
        const longer = normal.slice().sort((a, b) => b.cards.length - a.cards.length || a.combo.mainVal - b.combo.mainVal);
        return longer[0] || sorted[0] || null;
      }
      if (normal.length) return normal[0];
      const nextId = (ai.id + 1) % 3;
      const prevId = (ai.id + 2) % 3;
      const danger = ddz.players[nextId].hand.length <= 2 || ddz.players[prevId].hand.length <= 2;
      if (danger || !ddzIsFarmer(ai.id)) return sorted[0] || null;
      if (target && ddz.players[target.playerId].hand.length <= 3) return sorted[0] || null;
      return null;
    }

    function ddzAiPlay(ai) {
      if (!ddz.active || ddz.phase !== 'PLAYING' || ddz.currentTurnId !== ai.id) return;
      const target = ddz.lastPlay ? ddz.lastPlay.combo : null;
      const moves = ddzFindMoves(ai.hand, target);
      const pick = ddzChooseAiMove(ai, moves);
      if (!pick) {
        if (!ddz.lastPlay) {
          const fallback = ddzSortMoves(ddzFindMoves(ai.hand, null))[0];
          if (fallback) ddzPlay(ai, fallback.cards);
          return;
        }
        ddzPass(ai);
        return;
      }
      ddzPlay(ai, pick.cards);
    }

    function ddzPlayerSubmit() {
      if (ddz.phase !== 'PLAYING' || ddz.currentTurnId !== 0) return;
      const me = ddz.players[0];
      const chosen = me.hand.filter(c => ddz.selectedCardIds.has(c.id));
      const combo = analyzeDdz(chosen);
      if (!combo) {
        showToast('这组牌不是斗地主的合法牌型', 1400);
        return;
      }
      if (!ddzCanBeat(combo, ddz.lastPlay ? ddz.lastPlay.combo : null)) {
        showToast('压不住桌面上的牌', 1200);
        return;
      }
      ddzPlay(me, chosen);
    }

    function ddzPlayerPass() {
      if (ddz.phase !== 'PLAYING' || ddz.currentTurnId !== 0) return;
      if (!ddz.lastPlay || ddz.lastPlay.playerId === 0) {
        showToast('你是领出方，必须出牌', 1200);
        return;
      }
      ddzPass(ddz.players[0]);
    }

    function ddzHint() {
      if (ddz.phase !== 'PLAYING' || ddz.currentTurnId !== 0) return;
      const me = ddz.players[0];
      const target = ddz.lastPlay ? ddz.lastPlay.combo : null;
      const moves = ddzSortMoves(ddzFindMoves(me.hand, target));
      if (!moves.length) {
        showToast(target ? '没有能压过的牌' : '没有可出的牌', 1200);
        return;
      }
      const sig = moves.map(m => ddzKey(m.cards)).join('|') + '|' + (ddz.lastPlay ? ddz.lastPlay.playerId : 'lead');
      if (ddz.hintSig !== sig) {
        ddz.hintSig = sig;
        ddz.hintCursor = 0;
      } else {
        ddz.hintCursor = (ddz.hintCursor + 1) % moves.length;
      }
      ddz.hintTotal = moves.length;
      ddz.hintShown = true;
      ddz.selectedCardIds = new Set(moves[ddz.hintCursor].cards.map(c => c.id));
      onRender();
      onRender();
    }

    function ddzScore() {
      const landlordWon = ddz.players[ddz.landlordId].hand.length === 0;
      let mult = 1;
      for (let i = 0; i < ddz.bombs; i++) mult *= 2;
      let spring = false;
      if (landlordWon) {
        spring = ddz.players.every(p => p.id === ddz.landlordId || ddz.plays[p.id] === 0);
      } else {
        spring = ddz.plays[ddz.landlordId] <= 1;
      }
      if (spring) mult *= 2;
      const stake = ddz.highBid * mult;
      const deltas = [0, 0, 0];
      ddz.players.forEach(p => {
        if (p.id === ddz.landlordId) deltas[p.id] = landlordWon ? stake * 2 : -stake * 2;
        else deltas[p.id] = landlordWon ? -stake : stake;
      });
      const bits = [`底分 ${ddz.highBid}`];
      if (ddz.bombs) bits.push(`炸弹/王炸 ${ddz.bombs} 次`);
      if (spring) bits.push(landlordWon ? '春天' : '反春');
      bits.push(`每份 ${stake} 分`);
      return { landlordWon, deltas, reason: bits.join(' · '), spring };
    }

    function ddzGameOver(winner) {
      ddz.phase = 'GAMEOVER';
      ddzClearTimer();
      const board = ddzScore();
      const humanWin = board.deltas[0] > 0;
      if (hooks.gameOver) {
        hooks.gameOver({
          mode: 'ddz',
          emoji: humanWin ? '🏆' : '💔',
          title: humanWin ? '恭喜获胜！' : '惜败一局',
          desc: board.landlordWon
            ? ('地主【' + ddzName(ddz.landlordId) + '】先出完，地主赢。')
            : ('【' + winner.name + '】先出完，农民赢。'),
          sub: '',
          reason: board.reason,
          lines: ddz.players.map((p, i) => p.name + ' ' + formatDelta(board.deltas[i])),
          delta: board.deltas[0],
          roundKey: ddz.roundKey
        });
      }
      onRender();
    }


function ddzStop() { ddzClearTimer(); ddz.active = false; }
module.exports = {
  ddz, setHooks, ddzStartRound, ddzStop, ddzPlayerBid, ddzPlayerSubmit, ddzPlayerPass, ddzHint,
  analyzeDdz, ddzCanBeat, ddzFindMoves, ddzSortMoves, ddzName, ddzIsFarmer, ddzBidLabel, ddzScore
};
