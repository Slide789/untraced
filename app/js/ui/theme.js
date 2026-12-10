// The colour scheme switch in the header: system, light or dark.
import { t } from '../i18n.js';
import { announce } from './announce.js';

const STORAGE_KEY = 'untraced.theme';
const CHOICES = ['system', 'light', 'dark'];
// Browser UI colour (address bar, PWA title bar) per scheme: the header colour.
const BAR = { light: '#FFFFFF', dark: '#121B2D' };

export function getThemeChoice() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === 'light' || saved === 'dark' ? saved : 'system';
  } catch {
    return 'system';
  }
}

export function applyTheme(choice) {
  const root = document.documentElement;
  if (choice === 'light' || choice === 'dark') root.setAttribute('data-theme', choice);
  else root.removeAttribute('data-theme');
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
    const scheme = /dark/.test(meta.media) ? 'dark' : 'light';
    meta.content = choice === 'system' ? BAR[scheme] : BAR[choice];
  }
}

export function setupThemeSwitch() {
  const group = document.getElementById('theme-switch');
  const buttons = [...group.querySelectorAll('[data-theme-choice]')];
  const show = (choice) => {
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.themeChoice === choice));
  };
  const current = getThemeChoice();
  applyTheme(current);
  show(current);
  for (const button of buttons) {
    button.addEventListener('click', () => {
      const choice = CHOICES.includes(button.dataset.themeChoice) ? button.dataset.themeChoice : 'system';
      try {
        if (choice === 'system') localStorage.removeItem(STORAGE_KEY);
        else localStorage.setItem(STORAGE_KEY, choice);
      } catch {
        // Not remembered, but still applied for this visit.
      }
      applyTheme(choice);
      show(choice);
      announce(t(`theme.${choice}`));
    });
  }
}
