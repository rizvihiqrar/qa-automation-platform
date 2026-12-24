// The pieces every published page shares: the top bar, the light and dark button and the Top button. The CSS is in
// pageStyle (render.js). packages/llm-judge-check/src/traces-page.ts carries a copy of the same, because it is built
// in another package; scripts/shell-parity.test.mjs keeps the two in step.
import { esc } from './escape.js';

export const SUN = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
export const MOON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>';

/** Sets the saved theme before the first paint (same "ci-theme" key as the dashboard, so the choice follows you). */
export const THEME_HEAD = `<script>try { const t = localStorage.getItem('ci-theme'); if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; } catch (e) { /* storage blocked */ }</script>`;

export const TOP_BUTTON = '<button type="button" class="totop" id="totop" aria-label="Back to top" hidden><span aria-hidden="true">↑</span> Top</button>';

/** Where you are, and the links that lead on or back. links: [{ href, label, external }] */
export function renderTopbar({ author, repo, current, links }) {
  const link = (l) => `<a href="${esc(l.href)}"${l.external ? ' target="_blank" rel="noopener"' : ''}>${esc(l.label)}${l.external ? ' <span aria-hidden="true">↗</span>' : ''}</a>`;
  return `<header class="topbar">
  <div class="topbar-in">
    <nav class="crumbs" aria-label="You are here"><strong class="crumb-author">${esc(author)}</strong><span class="sep crumb-author" aria-hidden="true">/</span><span>${esc(repo.split('/').pop())}</span><span class="sep" aria-hidden="true">/</span><span aria-current="page">${esc(current)}</span></nav>
    <div class="toplinks">${links.map(link).join('')}</div>
    <button type="button" id="theme" class="theme-btn" aria-label="Switch to dark mode" title="Switch to dark mode" hidden>${SUN}</button>
  </div>
</header>`;
}

/** Shows the Top button once the page is scrolled a screen down; one click goes to the top. */
export const TOP_SCRIPT = `(() => {
  const top = document.getElementById('totop');
  if (!top) return;
  const show = () => { top.hidden = scrollY < Math.max(400, innerHeight * 0.6); };
  addEventListener('scroll', show, { passive: true });
  addEventListener('resize', show);
  top.addEventListener('click', () => {
    scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    const h = document.querySelector('h1');
    if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
  });
  show();
})();`;

/** The light and dark button, then the Top button. */
export const SHELL_SCRIPT = `<script>
(() => {
  const root = document.documentElement, btn = document.getElementById('theme');
  const SUN = ${JSON.stringify(SUN)};
  const MOON = ${JSON.stringify(MOON)};
  const dark = () => root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  const paint = () => { const d = dark(); btn.innerHTML = d ? SUN : MOON; const l = d ? 'Switch to light mode' : 'Switch to dark mode'; btn.setAttribute('aria-label', l); btn.title = l; };
  btn.addEventListener('click', () => { const t = dark() ? 'light' : 'dark'; root.dataset.theme = t; try { localStorage.setItem('ci-theme', t); } catch (e) { /* not saved */ } paint(); });
  paint();
  btn.hidden = false;
})();
${TOP_SCRIPT}
</script>`;
