// Screen reader announcements and short visual messages.
let toastTimer;

export function announce(message) {
  const el = document.getElementById('announcer');
  el.textContent = '';
  // A new text node after a tick makes screen readers read repeated messages.
  setTimeout(() => { el.textContent = message; }, 50);
}

export function toast(message, { action, onAction, duration = 4000 } = {}) {
  const el = document.getElementById('toast');
  el.textContent = '';
  const text = document.createElement('span');
  text.textContent = message;
  el.append(text);
  if (action) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-small';
    btn.textContent = action;
    btn.addEventListener('click', onAction);
    el.append(btn);
  }
  el.classList.add('is-visible');
  clearTimeout(toastTimer);
  if (duration) toastTimer = setTimeout(() => el.classList.remove('is-visible'), duration);
}
