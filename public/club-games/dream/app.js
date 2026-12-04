'use strict';

const $ = id => document.getElementById(id);
const epoch = Number(new URLSearchParams(location.search).get('epoch') || 0);
const endpoint = '/club-api/game/dream/';
let session;
try { session = JSON.parse(localStorage.getItem('club-session') || 'null'); } catch {}
let state, busy = false, polling = false;

const points = $('points');
for (let n = 1; n <= 20; n++) points.add(new Option(n + ' 分', n));
points.value = '1';

const seats = Array.from({length: 3}, () => {
  const seat = $('seat-template').content.firstElementChild.cloneNode(true);
  $('seats').append(seat);
  return {
    seat, name: seat.querySelector('.name'), role: seat.querySelector('.role'),
    cards: seat.querySelector('.cards'), detail: seat.querySelector('.detail'),
    balance: seat.querySelector('.balance')
  };
});
const openButtons = seats.map((_, target) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'primary';
  button.onclick = () => send('open', {target});
  $('open-actions').append(button);
  return button;
});

$('open-all').onclick = () => send('openAll');
$('open-actions').append($('open-all'));

function statusError(message) {
  $('error').textContent = message || '';
  $('error').hidden = !message;
}

function cardLabel(card) {
  return ({11: 'J', 12: 'Q', 13: 'K', 14: 'A'}[card.rank] || card.rank) + card.suit;
}

function drawCards(container, cards, placeholder) {
  const signature = JSON.stringify(cards) + placeholder;
  if (container.dataset.cards === signature) return;
  container.dataset.cards = signature;
  container.replaceChildren();
  for (const card of cards) {
    const tile = document.createElement('span');
    if (card) {
      tile.className = 'card' + ('♥♦'.includes(card.suit) ? ' red' : '');
      tile.textContent = cardLabel(card);
    } else {
      tile.className = placeholder ? 'card empty' : 'card back';
      tile.textContent = placeholder ? '–' : '✦';
      tile.setAttribute('aria-label', placeholder ? '等待发牌' : '牌面未公开');
    }
    container.append(tile);
  }
}

const signed = n => n > 0 ? '+' + n : String(n);

function renderResult(last, names) {
  const result = $('last-result');
  result.hidden = !last;
  if (!last || result.dataset.round === String(last.round)) return;
  result.dataset.round = last.round;
  $('result-title').textContent = '第 ' + last.round + ' 轮结果 · 公共底牌 ' + cardLabel(last.bottom);
  $('result-banker').textContent = names[last.dealer] + '（庄） · ' +
    last.hand.map(cardLabel).join(' ') + ' · ' + last.type;
  $('result-guests').replaceChildren(...last.outcomes.map(outcome => {
    const line = document.createElement('li');
    const points = outcome.result === 0 ? '和牌' : signed(-outcome.result * outcome.points) + ' 分';
    line.textContent = names[outcome.seat] + ' · ' + outcome.hand.map(cardLabel).join(' ') +
      ' · ' + outcome.type + ' · ' + points;
    return line;
  }));
}

function render() {
  const s = state;
  if (!s) return;
  const {you, dealer, names, phase, bets} = s;
  const isDealer = you === dealer;
  const opening = phase === 'opening';
  const canBet = phase === 'betting' && !isDealer && bets[you] === null;

  $('round').textContent = s.round ? '第 ' + s.round + ' 轮' : '等待发牌';
  $('streak').textContent = s.streak ? '庄家连' + (s.streak > 0 ? '赢 ' : '输 ') + Math.abs(s.streak) + ' / 3 轮' : '';
  const reason = {win: '上任庄家连赢三轮', lose: '上任庄家连输三轮', manual: '上任庄家已下庄'}[s.changeReason];
  $('change').hidden = !reason;
  if (reason) $('change').textContent = reason + '，' + names[dealer] + ' 接庄。';
  drawCards($('bottom-card'), [s.bottom], !s.round);

  seats.forEach((nodes, displaySeat) => {
    const seat = (you + displaySeat) % seats.length;
    nodes.seat.classList.toggle('mine', seat === you);
    nodes.seat.classList.toggle('banker', seat === dealer);
    nodes.name.textContent = names[seat] + (seat === you ? '（我）' : '');
    nodes.role.textContent = seat === dealer ? '庄家' : '闲家';
    drawCards(nodes.cards, s.hands[seat].length ? s.hands[seat] : [null, null], !s.round);
    const betText = bets[seat] !== null ? '已押 ' + bets[seat] + ' 分' : '';
    nodes.detail.textContent = [seat === you ? s.type : '', betText].filter(Boolean).join(' · ') || ' ';
    nodes.balance.textContent = '总积分 ' + signed(s.scores[seat]);
  });

  let status;
  if (phase === 'waiting') {
    status = isDealer ? '你是庄家，可以发第一轮牌。' : '等待 ' + names[dealer] + ' 发牌。';
  } else if (opening) {
    status = isDealer ? '选一家开牌，或一次开两家。' : '两位闲家已押分，等待庄家开牌。';
  } else {
    status = canBet ? '看完自己的手牌和公共底牌后，选择要押的积分。' :
      '已有 ' + bets.filter(Number.isInteger).length + ' / 2 位闲家押分。';
  }

  $('status').textContent = status;
  $('deal').hidden = phase !== 'waiting' || !isDealer;
  $('step-down').hidden = !s.canStepDown;
  $('bet').hidden = !canBet;
  $('open-actions').hidden = !isDealer || !opening;
  openButtons.forEach((button, target) => {
    button.hidden = target === dealer;
    button.textContent = '开 ' + names[target];
  });
  for (const input of [$('deal'), $('step-down'), $('open-all'), points, $('bet').querySelector('button'), ...openButtons]) {
    input.disabled = busy;
  }
  renderResult(s.last, names);
}

function accept(value) {
  if (state && value.rev <= state.rev) return;
  if (state?.round !== value.round || state?.dealer !== value.dealer) points.value = '1';
  state = value;
  render();
}

async function api(path, body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(endpoint + path, {
      method: body ? 'POST' : 'GET', cache: 'no-store', signal: controller.signal,
      headers: {Authorization: 'Bearer ' + session.token, ...(body ? {'Content-Type': 'application/json'} : {})},
      body: body ? JSON.stringify(body) : undefined
    });
    const data = await response.json();
    if (!response.ok) throw Object.assign(Error(data.error || '操作失败'), {
      status: response.status, state: data.state
    });
    return data;
  } finally {
    clearTimeout(timer);
  }
}

async function send(type, fields = {}) {
  if (busy || !state || !session) return;
  busy = true;
  statusError('');
  render();
  const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), n => n.toString(16).padStart(2, '0')).join('');
  const action = {type, round: state.round, ...fields};
  const dealer = state.dealer;
  const request = () => api('action', {code: session.code, epoch, id, rev: state.rev, action});
  try {
    try {
      accept(await request());
    } catch (error) {
      if (error.state) accept(error.state);
      // The two guests can submit against the same revision.
      if (type !== 'bet' || error.status !== 409 || !error.state ||
          state.round !== action.round || state.dealer !== dealer ||
          state.phase !== 'betting' || state.bets[state.you] !== null) throw error;
      accept(await request());
    }
  } catch (error) {
    if (error.state) accept(error.state);
    statusError(error.name === 'AbortError' ? '连接超时，请重试。' : error.message);
  } finally {
    busy = false;
    render();
  }
}

const live = window.watchClubGame('dream', () => session, accept);
async function refresh() {
  if (!session || document.hidden || busy || polling || live()) return;
  polling = true;
  try {
    accept(await api('state?code=' + encodeURIComponent(session.code)));
  } catch (error) {
    if ([401, 403, 404].includes(error.status)) {
      session = null;
      statusError('请返回大厅，重新创建或加入好友房。');
    } else if (!state) {
      $('status').textContent = '正在重连牌桌…';
    }
  } finally {
    polling = false;
  }
}

$('deal').onclick = () => send('deal');
$('step-down').onclick = () => send('stepDown');
$('bet').onsubmit = event => {
  event.preventDefault();
  send('bet', {points: Number(points.value)});
};
$('rules').onclick = () => $('rules-dialog').showModal();
document.addEventListener('visibilitychange', refresh);
if (session) {
  refresh();
  setInterval(refresh, 1200);
} else {
  $('status').textContent = '请从三人好友房进入梦幻金花。';
}
