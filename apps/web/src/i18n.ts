import {mountNavigation} from './navigation.js';

export type Language = 'vi' | 'en';
const key = 'rubik.language';
function readLanguage(): Language {
  const requested = new URLSearchParams(location.search).get('lang');
  if (requested === 'en' || requested === 'vi') return requested;
  try { return localStorage.getItem(key) === 'en' ? 'en' : 'vi'; } catch { return 'vi'; }
}
export const language = readLanguage();
// The HTML is Vietnamese. Resolve English before any dependent UI renders.
const english = language === 'en' ? (await import('./translations.js')).english : undefined;
export function t(text: string): string {
  return english?.[text] ?? text;
}

// Translate the static document once. Dynamic UI uses t() at its render sites;
// user names, algorithms and saved data never pass through this document walk.
function mountLanguage(): void {
  mountNavigation(language==='en');
  document.documentElement.lang = language;
  if (english) {
    const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.parentElement?.closest('script, style')) continue;
      const value = node.textContent;
      if (value && english[value]) node.textContent = english[value];
    }
    for (const element of document.querySelectorAll('[aria-label],[title],[placeholder],[content]')) {
      for (const attribute of ['aria-label', 'title', 'placeholder', 'content']) {
        const value = element.getAttribute(attribute);
        if (value && english[value]) element.setAttribute(attribute, english[value]);
      }
    }
  }
  for (const link of document.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    const target = new URL(link.href, location.href);
    if (target.origin === location.origin && !target.hash) {
      target.searchParams.set('lang', language);
      link.href = target.href;
    }
  }
  const header = document.querySelector('header');
  if (!header) return;
  const menu = document.createElement('details');
  menu.className = 'language-menu';
  const summary = document.createElement('summary');
  const langLabel = language === 'vi' ? 'Ngôn ngữ' : 'Language';
  summary.setAttribute('aria-label', langLabel);
  summary.title = langLabel;
  summary.innerHTML = `<svg class="nav-globe-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a13.5 13.5 0 0 1 0 18"/><path d="M12 3a13.5 13.5 0 0 0 0 18"/></svg><span class="sr-only">${langLabel}</span>`;
  menu.append(summary);
  const choices = document.createElement('div');
  choices.className = 'language-choices';
  for (const [value, label] of [['vi', 'Tiếng Việt'], ['en', 'English']] as const) {
    const button = document.createElement('button');
    button.type = 'button';
    button.lang = value;
    button.textContent = label;
    button.setAttribute('aria-pressed', String(language === value));
    button.onclick = () => {
      if (language === value) { menu.open = false; return; }
      // A navigation rebuilds all UI in the selected language, including dialogs.
      // Keep the URL fallback so selection works when browser storage is blocked.
      try { localStorage.setItem(key, value); } catch { /* URL fallback below */ }
      const url = new URL(location.href);
      url.searchParams.set('lang', value);
      location.assign(url.href);
    };
    choices.append(button);
  }
  menu.append(choices);
  header.append(menu);
  document.addEventListener('click', event => {
    if (event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
  });
  menu.addEventListener('keydown', event => {
    if (event.key === 'Escape') { menu.open = false; summary.focus(); }
  });
}
mountLanguage();
