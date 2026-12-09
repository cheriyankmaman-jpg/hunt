'use strict';

const code = normalizeCode(new URLSearchParams(location.search).get('code'));
const $ = (id) => document.getElementById(id);
const errorEl = $('error');
const playerKey = `hunt:player:${code}`;
const nameKey = `hunt:name:${code}`;

/** The answer just solved, shown until the player taps "Next clue". */
let reveal = null;
let latestState = null;

const sections = ['name-card', 'waiting', 'reveal', 'clue', 'done', 'solved-card'];
function show(...ids) {
  for (const id of sections) $(id).hidden = !ids.includes(id);
}

if (!code) {
  showError(errorEl, 'No room code given. Scan the QR code again or enter the code on the home page.');
} else {
  connect();
}

function connect() {
  const socket = io();

  socket.on('connect', async () => {
    const playerId = localStorage.getItem(playerKey);
    const savedName = localStorage.getItem(nameKey);
    if (playerId && savedName) {
      await join(socket, savedName, playerId);
    } else {
      $('name-code').textContent = code;
      show('name-card');
    }
  });

  socket.on('player:state', (state) => {
    latestState = state;
    if (!reveal) render(state);
  });

  $('name-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('name').value.trim();
    if (name) await join(socket, name, null);
  });

  $('answer-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const guess = $('guess').value;
    try {
      const { result, state } = await call(socket, 'player:answer', {
        code,
        playerId: localStorage.getItem(playerKey),
        guess,
      });
      if (result.correct) {
        $('guess').value = '';
        $('wrong').hidden = true;
        reveal = { answer: result.answer, state };
        latestState = state;
        $('reveal-answer').textContent = result.answer;
        $('continue').textContent = result.finished ? 'See my result →' : 'Next clue →';
        show('reveal', 'solved-card');
        renderSolved(state);
      } else {
        $('wrong').hidden = false;
      }
    } catch (err) {
      showError(errorEl, err.message);
    }
  });

  $('continue').addEventListener('click', () => {
    reveal = null;
    if (latestState) render(latestState);
  });
}

async function join(socket, name, playerId) {
  try {
    const { playerId: id, state } = await call(socket, 'player:join', { code, name, playerId });
    localStorage.setItem(playerKey, id);
    localStorage.setItem(nameKey, name);
    $('wait-name').textContent = state.name;
    latestState = state;
    showError(errorEl, '');
    render(state);
  } catch (err) {
    showError(errorEl, err.message);
    if (!playerId) show('name-card');
  }
}

function renderSolved(state) {
  $('solved').innerHTML = state.solved
    .map((s) => `<li><span class="muted">${esc(s.clue)}</span><br><strong>${esc(s.answer)}</strong></li>`)
    .join('') || '<li class="muted">Nothing yet</li>';
}

function render(state) {
  $('wait-name').textContent = state.name;
  renderSolved(state);

  if (state.roomStatus === 'ended') {
    $('done-title').textContent = state.finished ? `The hunt is over: you finished #${state.finishPosition}!` : 'The hunt has ended';
    $('done-text').textContent = state.finished ? 'Well done.' : `You solved ${state.solved.length} of ${state.total} clues.`;
    return show('done', 'solved-card');
  }

  if (state.finished) {
    $('done-title').textContent = `You finished #${state.finishPosition}!`;
    $('done-text').textContent = 'Every clue solved. Wait for the host to close the hunt.';
    return show('done', 'solved-card');
  }

  if (state.roomStatus === 'lobby') {
    return show('waiting', 'solved-card');
  }

  $('progress').textContent = `Clue ${state.currentLevel} of ${state.total}`;
  $('clue-text').textContent = state.clue;
  $('wrong').hidden = true;
  show('clue', 'solved-card');
}
