'use strict';

const levelsEl = document.getElementById('levels');
const createForm = document.getElementById('create-form');
const createError = document.getElementById('create-error');
const joinForm = document.getElementById('join-form');
const joinCode = document.getElementById('join-code');

function addLevel(clue = '', answer = '') {
  const li = document.createElement('li');
  li.className = 'level';
  li.innerHTML = `
    <label>Clue <textarea class="clue" rows="2" maxlength="300" required>${esc(clue)}</textarea></label>
    <label>Answer <input class="answer" maxlength="300" required value="${esc(answer)}"></label>
    <small class="muted">Several accepted answers? Separate them with | (e.g. Taj Mahal|Taj)</small>
    <button type="button" class="link remove">Remove</button>`;
  li.querySelector('.remove').addEventListener('click', () => {
    li.remove();
    renumber();
  });
  levelsEl.appendChild(li);
  renumber();
}

function renumber() {
  [...levelsEl.children].forEach((li, i) => {
    li.querySelector('.clue').setAttribute('aria-label', `Clue ${i + 1}`);
    li.dataset.n = `Clue ${i + 1}`;
    li.querySelector('label').firstChild.textContent = `Clue ${i + 1} `;
  });
}

document.getElementById('add-level').addEventListener('click', () => addLevel());

createForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  showError(createError, '');
  const levels = [...levelsEl.children].map((li) => ({
    clue: li.querySelector('.clue').value,
    answer: li.querySelector('.answer').value,
  }));
  if (levels.length === 0) return showError(createError, 'Add at least one clue.');

  const button = createForm.querySelector('button[type=submit]');
  button.disabled = true;
  try {
    const res = await fetch('/api/rooms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ levels }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not create the room');
    localStorage.setItem(`hunt:host:${data.code}`, data.hostToken);
    location.href = `/host.html?code=${data.code}`;
  } catch (err) {
    showError(createError, err.message);
    button.disabled = false;
  }
});

joinForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const code = normalizeCode(joinCode.value);
  if (code.length !== 6) return alert('Room codes have 6 characters.');
  location.href = `/play.html?code=${code}`;
});

// Arriving from a QR code: /?join=CODE
const prefilled = normalizeCode(new URLSearchParams(location.search).get('join'));
if (prefilled) {
  joinCode.value = prefilled;
  joinCode.focus();
}

addLevel();
