/* Shared carousel behaviour for the X4 landing-page bands.
 *
 * Markup contract (set via data attributes):
 *   [data-carousel]                 root
 *   [data-carousel-select]          (optional) selection mode — the active card
 *                                   gets .is-selected instead of being centred by
 *                                   scroll. Used by the photographer band where
 *                                   the selected card switches to the dark style.
 *     [data-carousel-viewport]      the horizontally-scrolling track
 *       [data-carousel-item]        each slide/card
 *     [data-carousel-prev] / [-next]   nav buttons
 *     [data-carousel-scrubber]      scrubber pill (click to seek)
 *       [data-carousel-track]       container — one tick generated per item;
 *                                   the active card's tick gets .crsl-tick--active
 *     [data-carousel-tab]           optional tabs that jump to item N
 */
(function () {
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function init(root) {
    var vp = root.querySelector('[data-carousel-viewport]');
    if (!vp) return;

    var prev = root.querySelector('[data-carousel-prev]');
    var next = root.querySelector('[data-carousel-next]');
    var scrubber = root.querySelector('[data-carousel-scrubber]');
    var track = root.querySelector('[data-carousel-track]');
    var tabs = Array.prototype.slice.call(root.querySelectorAll('[data-carousel-tab]'));
    var selectMode = root.hasAttribute('data-carousel-select');

    function items() { return vp.querySelectorAll('[data-carousel-item]'); }
    function count() { return items().length; }
    function gap() {
      var cs = getComputedStyle(vp);
      return parseFloat(cs.columnGap || cs.gap || 0) || 0;
    }
    function step() {
      var its = items();
      var w = its.length ? its[0].getBoundingClientRect().width : 0;
      return w ? w + gap() : vp.clientWidth;
    }
    function maxScroll() { return Math.max(0, vp.scrollWidth - vp.clientWidth); }
    function scrollActive() {
      var s = step();
      if (s <= 0) return 0;
      return clamp(Math.round(vp.scrollLeft / s), 0, Math.max(0, count() - 1));
    }

    // Selection index (selection mode). Honour a server-rendered .is-selected.
    var current = 0;
    var its0 = items();
    for (var k = 0; k < its0.length; k++) {
      if (its0[k].classList.contains('is-selected')) { current = k; break; }
    }

    function applySelection() {
      items().forEach(function (el, i) { el.classList.toggle('is-selected', i === current); });
    }

    function go(i) {
      i = clamp(i, 0, Math.max(0, count() - 1));
      if (selectMode) {
        current = i;
        applySelection();
        var it = items()[i];
        if (it) it.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' });
        refresh();
      } else {
        vp.scrollTo({ left: i * step(), behavior: 'smooth' });
      }
    }

    // One tick per card.
    var ticks = [];
    if (track) {
      track.textContent = '';
      for (var i = 0; i < count(); i++) {
        (function (idx) {
          var tk = document.createElement('button');
          tk.type = 'button';
          tk.className = 'crsl-tick';
          tk.setAttribute('aria-label', 'Go to item ' + (idx + 1));
          tk.addEventListener('click', function (e) { e.stopPropagation(); go(idx); });
          track.appendChild(tk);
          ticks.push(tk);
        })(i);
      }
    }

    function refresh() {
      var idx = selectMode ? current : scrollActive();
      ticks.forEach(function (t, i) { t.classList.toggle('crsl-tick--active', i === idx); });
      tabs.forEach(function (t, i) { t.classList.toggle('is-active', i === idx); });
      if (selectMode) {
        if (prev) prev.toggleAttribute('disabled', current <= 0);
        if (next) next.toggleAttribute('disabled', current >= count() - 1);
      } else {
        var has = maxScroll() > 0;
        if (prev) prev.toggleAttribute('disabled', has && vp.scrollLeft <= 1);
        if (next) next.toggleAttribute('disabled', has && vp.scrollLeft >= maxScroll() - 1);
      }
    }

    if (prev) prev.addEventListener('click', function () { go((selectMode ? current : scrollActive()) - 1); });
    if (next) next.addEventListener('click', function () { go((selectMode ? current : scrollActive()) + 1); });
    tabs.forEach(function (t, i) { t.addEventListener('click', function () { go(i); }); });

    if (selectMode) {
      items().forEach(function (el, i) {
        el.style.cursor = 'pointer';
        el.addEventListener('click', function () { go(i); });
      });
    }

    if (scrubber) {
      scrubber.addEventListener('click', function (e) {
        var rect = scrubber.getBoundingClientRect();
        var frac = rect.width > 0 ? (e.clientX - rect.left) / rect.width : 0;
        go(Math.round(clamp(frac, 0, 1) * Math.max(0, count() - 1)));
      });
    }

    var raf;
    function onScroll() {
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(refresh);
    }
    vp.addEventListener('scroll', onScroll);
    window.addEventListener('resize', onScroll);

    if (selectMode) applySelection();
    refresh();
  }

  function initAll() {
    document.querySelectorAll('[data-carousel]').forEach(init);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAll);
  } else {
    initAll();
  }
})();
