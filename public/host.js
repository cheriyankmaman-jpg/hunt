'use strict';

const params = new URLSearchParams(location.search);
const code = normalizeCode(params.get('code'));
const hostToken = localStorage.getItem(`hunt:host:${code}`);

const $ = (id) => document.getElementById(id);
const errorEl = $('error');

function fail(message) {
  showError(errorEl, message);
}

if (!code || !hostToken) {
  fail('This browser is not hosting room ' + (code || '') + '. Create a new room from the home page.');
} else {
  start();
}

function start() {
  const socket = io();
  const auth = { code, hostToken };

  socket.on('connect', async () => {
    try {
      const { state } = await call(socket, 'host:join', auth);
      render(state);
      loadQr();
    } catch (err) {
      fail(err.message);
    }
  });

  socket.on('host:state', render);

  $('start').addEventListener('click', async () => {
    try {
      const { state } = await call(socket, 'host:start', auth);
      render(state);
    } catch (err) {
      fail(err.message);
    }
  });

  $('end').addEventListener('click', async () => {
    if (!confirm('End the hunt for everyone?')) return;
    try {
      const { state } = await call(socket, 'host:end', auth);
      render(state);
    } catch (err) {
      fail(err.message);
    }
  });

  async function loadQr() {
    try {
      const res = await fetch(`/api/rooms/${code}/join`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load the QR code');
      $('qr').src = data.qr;
      $('join-link').href = data.joinUrl;
      $('join-link').textContent = data.joinUrl;
    } catch (err) {
      fail(err.message);
    }
  }

  function render(state) {
    $('room-code').textContent = state.code;
    $('live-code').textContent = state.code;
    $('lobby').hidden = state.status !== 'lobby';
    $('live').hidden = state.status === 'lobby';
    $('key').hidden = false;
    $('status').textContent = state.status === 'ended' ? 'Ended' : 'Live';

    if (state.status === 'lobby') {
      const players = state.leaderboard;
      $('count').textContent = `${players.length} player${players.length === 1 ? '' : 's'} joined`;
      $('lobby-players').innerHTML = players.map((p) => `<li>${esc(p.name)}</li>`).join('') || '<li class="muted">Waiting for players…</li>';
    } else {
      $('board').innerHTML = state.leaderboard.map((p, i) => `
        <tr>
          <td>${i + 1}</td>
          <td>${esc(p.name)}</td>
          <td>${p.finished ? 'Finished' : `${p.solved} / ${p.total}`}</td>
        </tr>`).join('') || '<tr><td colspan="3" class="muted">No players yet</td></tr>';
      $('end').hidden = state.status === 'ended';
    }

    $('answers').innerHTML = state.levels
      .map((l) => `<li><strong>${esc(l.clue)}</strong><br>Answer: ${esc(l.answer)}</li>`)
      .join('');
  }
}
