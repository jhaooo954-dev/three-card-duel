'use strict';

const {compare, evaluate} = require('./card.cjs');

const SUITS = ['♠', '♥', '♣', '♦'];
const SEATS = [0, 1, 2];
const STREAK_LIMIT = 3;

function initial(players) {
  return {
    players, rev: 0, round: 0, phase: 'waiting',
    dealer: 0, hands: SEATS.map(() => []), bottom: null,
    bets: SEATS.map(() => null), scores: SEATS.map(() => 0),
    streak: 0, changeReason: null, last: null
  };
}

function cardFromNumber(number) {
  return {rank: number % 13 + 2, suit: SUITS[Math.floor(number / 13)]};
}

function cardNumber(card) {
  return SUITS.indexOf(card.suit) * 13 + card.rank - 2;
}

function deal(s, replacing, shuffle) {
  // Draw fresh cards without repeating any card from the previous round.
  const previous = new Set(s.hands.flat().map(cardNumber));
  if (s.bottom) previous.add(cardNumber(s.bottom));
  const draw = shuffle().filter(number => !previous.has(number))
    .slice(0, replacing.length * 2 + 1).map(cardFromNumber);
  const hands = [...s.hands];
  replacing.forEach((seat, index) => {
    hands[seat] = [draw[index], draw[index + replacing.length]];
  });
  Object.assign(s, {
    hands, bottom: draw[replacing.length * 2], bets: SEATS.map(() => null),
    phase: 'betting', round: s.round + 1
  });
}

function rotate(s, reason) {
  s.dealer = (s.dealer + 1) % SEATS.length;
  s.changeReason = reason;
  s.streak = 0;
}

function open(s, targets, shuffle) {
  const {round, dealer, bottom, hands} = s;
  const bankerHand = [...hands[dealer], bottom];
  const outcomes = targets.map(seat => {
    const guestHand = [...hands[seat], bottom];
    const result = compare(bankerHand, guestHand);
    const delta = s.bets[seat] * result;
    s.scores[dealer] += delta;
    s.scores[seat] -= delta;
    return {seat, result, points: s.bets[seat], hand: hands[seat], type: evaluate(guestHand).name};
  });

  s.last = {round, dealer, bottom, hand: hands[dealer], type: evaluate(bankerHand).name, outcomes};
  const result = outcomes[0].result;
  const direction = outcomes.every(outcome => outcome.result === result) ? result : 0;
  s.streak = direction === 0 ? 0 : direction + (Math.sign(s.streak) === direction ? s.streak : 0);
  s.changeReason = null;
  if (Math.abs(s.streak) === STREAK_LIMIT) rotate(s, direction > 0 ? 'win' : 'lose');
  deal(s, [dealer, ...targets], shuffle);
}

function act(s, seat, action, shuffle) {
  if (s.players.length !== SEATS.length || !s.players.every(Boolean) || !SEATS.includes(seat)) {
    throw Error('梦幻金花需要三人到齐');
  }
  if (action.round !== s.round) throw Error('本轮已更新，请重试');

  switch (action.type) {
    case 'deal':
      if (s.phase !== 'waiting' || seat !== s.dealer) throw Error('请由庄家发第一轮牌');
      deal(s, SEATS, shuffle);
      break;
    case 'bet': {
      const {points} = action;
      if (s.phase !== 'betting' || seat === s.dealer || s.bets[seat] !== null) {
        throw Error('每位闲家每轮只能押分一次');
      }
      if (!Number.isInteger(points) || points < 1 || points > 20) throw Error('请输入 1–20 的整数积分');
      s.bets[seat] = points;
      if (s.bets.filter(Number.isInteger).length === SEATS.length - 1) s.phase = 'opening';
      break;
    }
    case 'open':
    case 'openAll': {
      if (seat !== s.dealer) throw Error('只有庄家可以开牌');
      if (s.phase !== 'opening') throw Error('请等待两位闲家都押分');
      const {target} = action;
      if (action.type === 'open' && (!SEATS.includes(target) || target === seat)) {
        throw Error('请选择一位闲家开牌');
      }
      open(s, action.type === 'openAll' ? SEATS.filter(other => other !== seat) : [target], shuffle);
      break;
    }
    case 'stepDown':
      if (seat !== s.dealer || !s.last || s.changeReason || s.bets.some(Number.isInteger)) {
        throw Error('本轮有人押分前，庄家可以下庄');
      }
      rotate(s, 'manual');
      break;
    default:
      throw Error('操作无效');
  }
  s.rev++;
}

function view(s, you, code) {
  return {
    code, you, rev: s.rev, round: s.round, phase: s.phase,
    dealer: s.dealer, streak: s.streak, changeReason: s.changeReason,
    hands: s.hands.map((hand, seat) => seat === you ? hand : hand.map(() => null)),
    bottom: s.bottom, type: s.bottom ? evaluate([...s.hands[you], s.bottom]).name : '',
    bets: s.bets, scores: s.scores, last: s.last,
    canStepDown: you === s.dealer && !!s.last && !s.changeReason && s.bets.every(bet => bet === null)
  };
}

module.exports = {initial, act, view};
