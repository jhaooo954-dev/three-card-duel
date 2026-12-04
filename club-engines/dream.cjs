'use strict';

const {compare, evaluate} = require('./card.cjs');

const SUITS = ['♠', '♥', '♣', '♦'];
const SEATS = [0, 1, 2];
const STREAK_LIMIT = 3;

function initial(players) {
  return {
    players, rev: 0, round: 0, phase: 'waiting',
    dealer: 0, nextDealer: 0, hands: SEATS.map(() => []), bottom: null,
    bets: SEATS.map(() => null), outcomes: SEATS.map(() => null),
    scores: SEATS.map(() => 0), streak: 0, changeReason: null
  };
}

function cardFromNumber(number) {
  return {rank: number % 13 + 2, suit: SUITS[Math.floor(number / 13)]};
}

function deal(s, shuffle) {
  const deck = shuffle().slice(0, 7).map(cardFromNumber);
  Object.assign(s, {
    dealer: s.nextDealer,
    hands: SEATS.map(seat => [deck[seat], deck[seat + 3]]),
    bottom: deck[6],
    bets: SEATS.map(() => null),
    outcomes: SEATS.map(() => null),
    changeReason: null,
    phase: 'betting',
    round: s.round + 1
  });
}

function handOf(s, seat) {
  return [...s.hands[seat], s.bottom];
}

function rotate(s, reason) {
  s.nextDealer = (s.dealer + 1) % SEATS.length;
  s.changeReason = reason;
}

function settle(s, target) {
  const result = compare(handOf(s, s.dealer), handOf(s, target));
  const delta = s.bets[target] * result;
  s.outcomes[target] = {result, points: s.bets[target]};
  s.scores[s.dealer] += delta;
  s.scores[target] -= delta;

  const outcomes = s.outcomes.filter(Boolean);
  if (outcomes.length < SEATS.length - 1) return;

  s.phase = 'settled';
  const sweep = outcomes.every(outcome => outcome.result === result) ? result : 0;
  s.streak = sweep === 0 ? 0 : sweep + (Math.sign(s.streak) === sweep ? s.streak : 0);
  if (Math.abs(s.streak) === STREAK_LIMIT) rotate(s, sweep === 1 ? 'win' : 'lose');
}

function act(s, seat, action, shuffle) {
  if (s.players.length !== SEATS.length || !s.players.every(Boolean) || !SEATS.includes(seat)) {
    throw Error('梦幻金花需要三人到齐');
  }
  if (action.round !== s.round) throw Error('本局已更新，请重试');

  switch (action.type) {
    case 'deal':
      if (s.phase !== 'waiting' && s.phase !== 'settled') throw Error('请先结算本铺');
      if (seat !== s.nextDealer) throw Error('请等待庄家发牌');
      if (s.changeReason) s.streak = 0;
      deal(s, shuffle);
      break;
    case 'bet': {
      const {points} = action;
      if (s.phase !== 'betting' || seat === s.dealer || s.bets[seat] !== null) {
        throw Error('每位闲家每铺只能押分一次');
      }
      if (!Number.isInteger(points) || points < 1 || points > 20) throw Error('请输入 1–20 的整数积分');
      s.bets[seat] = points;
      if (s.bets.filter(Number.isInteger).length === SEATS.length - 1) s.phase = 'opening';
      break;
    }
    case 'open': {
      const {target} = action;
      if (seat !== s.dealer) throw Error('只有庄家可以开牌');
      if (s.phase !== 'opening') throw Error('请等待两位闲家都押分');
      if (!SEATS.includes(target) || target === seat || s.outcomes[target]) {
        throw Error('请选择尚未开牌的闲家');
      }
      settle(s, target);
      break;
    }
    case 'stepDown':
      if (seat !== s.dealer || s.phase !== 'settled' || s.changeReason) {
        throw Error('庄家可以在一铺结算后下庄');
      }
      rotate(s, 'manual');
      break;
    default:
      throw Error('操作无效');
  }
  s.rev++;
}

function view(s, you, code) {
  const opened = s.outcomes.some(Boolean);
  const visible = seat => seat === you || (seat === s.dealer ? opened : !!s.outcomes[seat]);
  return {
    code, you, rev: s.rev, round: s.round, phase: s.phase,
    dealer: s.dealer, nextDealer: s.nextDealer, streak: s.streak, changeReason: s.changeReason,
    hands: s.hands.map((hand, seat) => visible(seat) ? hand : hand.map(() => null)),
    bottom: opened ? s.bottom : null,
    types: SEATS.map(seat => opened && visible(seat) ? evaluate(handOf(s, seat)).name : ''),
    bets: s.bets, outcomes: s.outcomes, scores: s.scores
  };
}

module.exports = {initial, act, view};
