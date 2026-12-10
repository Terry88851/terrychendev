/*
 * The tabs in the top right. A slanted plate sits behind the chosen tab; a switch
 * stretches it towards the new one, leading edge first, and it snaps into place there
 * (the motion is in the CSS, .nav__bar). Q and E step through the tabs once the page is
 * there (not during the intro, not in explore mode). The tab follows the address
 * (#about, #projects, ...), so a link or the back button picks the right one.
 */
(() => {
  'use strict';

  const root = document.documentElement;
  const track = document.querySelector('.nav__track');
  if (!track) return;
  const tabs = [...track.querySelectorAll('.nav__tab')];
  let active = -1;

  // put the plate under tab i: its edges, in px from the edges of the row
  function place(i) {
    const t = tabs[i];
    track.style.setProperty('--bl', t.offsetLeft + 'px');
    track.style.setProperty('--br', track.clientWidth - t.offsetLeft - t.offsetWidth + 'px');
  }
  // move without the motion (first show, a resize, a font swap)
  function snap(fn) {
    track.classList.add('is-snap');
    fn();
    void track.offsetWidth;            // commit the jump before the motion comes back
    track.classList.remove('is-snap');
  }

  function select(i) {
    if (i === active || i < 0) return;
    if (active < 0) {
      // the first time: it opens out from the middle of the tab
      const t = tabs[i], mid = t.offsetLeft + t.offsetWidth / 2;
      snap(() => {
        track.style.setProperty('--bl', mid + 'px');
        track.style.setProperty('--br', track.clientWidth - mid + 'px');
      });
      track.classList.remove('go-left', 'go-right');
    } else {
      track.classList.toggle('go-right', i > active);
      track.classList.toggle('go-left', i < active);
    }
    tabs.forEach((t, j) => (j === i ? t.setAttribute('aria-current', 'true') : t.removeAttribute('aria-current')));
    active = i;
    track.classList.add('has-active');
    place(i);
  }

  const fromHash = () => tabs.findIndex((t) => t.hash && t.hash === location.hash);
  tabs.forEach((t, i) => t.addEventListener('click', () => select(i)));
  window.addEventListener('hashchange', () => select(fromHash()));

  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!root.classList.contains('is-landed') || root.classList.contains('is-explore')) return;
    if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select, [contenteditable]')) return;
    const k = e.key.toLowerCase();
    if (k !== 'q' && k !== 'e') return;
    const n = tabs.length;
    const i = active < 0 ? (k === 'e' ? 0 : n - 1) : (active + (k === 'e' ? 1 : -1) + n) % n;
    tabs[i].click();
  });

  const replace = () => { if (active >= 0) snap(() => place(active)); };
  window.addEventListener('resize', replace);
  if (document.fonts) document.fonts.ready.then(replace);

  const start = fromHash();
  if (start >= 0) select(start);
})();
