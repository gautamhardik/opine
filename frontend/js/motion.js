// Small motion helpers shared by both pages. All respect prefers-reduced-motion.
export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Wrap each word in <span class="w" style="--i:n"> so it can be staggered in CSS.
// Nested elements (like the italic second line) keep their own styling.
export function splitWords(root) {
  if (!root) return;
  let i = 0;
  const walk = (node) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE) {
        const parts = child.textContent.split(/(\s+)/);
        const frag = document.createDocumentFragment();
        for (const part of parts) {
          if (!part) continue;
          if (/^\s+$/.test(part)) frag.append(part);
          else {
            const span = document.createElement('span');
            span.className = 'w';
            span.style.setProperty('--i', String(i++));
            span.textContent = part;
            frag.append(span);
          }
        }
        child.replaceWith(frag);
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        walk(child);
      }
    }
  };
  root.setAttribute('aria-label', root.textContent.replace(/\s+/g, ' ').trim());
  walk(root);
  root.querySelectorAll('.w').forEach((w) => w.setAttribute('aria-hidden', 'true'));
}

// One span per character, for the big verdict word.
export function splitChars(node) {
  const text = node.textContent;
  node.setAttribute('aria-label', text);
  node.replaceChildren(
    ...[...text].map((ch, i) => {
      const s = document.createElement('span');
      s.className = 'ch';
      s.setAttribute('aria-hidden', 'true');
      s.style.setProperty('--i', String(i));
      s.textContent = ch;
      return s;
    }),
  );
}

// Start the entrance once fonts are in, so letters do not jump; never wait longer than 1.2 s.
export function onReady() {
  const go = () => document.documentElement.classList.add('is-ready');
  const timeout = new Promise((r) => setTimeout(r, 1200));
  Promise.race([document.fonts?.ready ?? Promise.resolve(), timeout]).then(() => requestAnimationFrame(go));
}

// Buttons lean toward the cursor a little.
export function magnetic(btn, strength = 0.22) {
  if (reducedMotion() || !window.matchMedia('(pointer: fine)').matches) return;
  btn.addEventListener('pointermove', (e) => {
    const r = btn.getBoundingClientRect();
    btn.style.setProperty('--mx', `${(e.clientX - r.left - r.width / 2) * strength}px`);
    btn.style.setProperty('--my', `${(e.clientY - r.top - r.height / 2) * strength}px`);
  });
  btn.addEventListener('pointerleave', () => {
    btn.style.setProperty('--mx', '0px');
    btn.style.setProperty('--my', '0px');
  });
}

export function countUp(node, target, { duration = 1200, decimals = 0, suffix = '', prefix = '' } = {}) {
  const fmt = new Intl.NumberFormat('en', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  if (reducedMotion()) {
    node.textContent = `${prefix}${fmt.format(target)}${suffix}`;
    return;
  }
  const start = performance.now();
  const step = (now) => {
    const p = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - p, 4);
    node.textContent = `${prefix}${fmt.format(target * eased)}${suffix}`;
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// Header backing: a dark tint once the page scrolls over the hero, a cream one after it.
export function stickyHeader(header, hero) {
  // One rect read, at most once per frame.
  const update = () => {
    const pastHero = hero.getBoundingClientRect().bottom <= header.offsetHeight;
    header.classList.toggle('is-scrolled', pastHero);
    header.classList.toggle('is-floating', !pastHero && window.scrollY > 24);
  };
  const onScroll = onePerFrame(update);
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  update();
}

// Scroll events can fire several times per frame; run the handler once, in the next frame.
function onePerFrame(fn) {
  let queued = false;
  return () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      fn();
    });
  };
}

// Elements with .reveal fade up when they scroll into view.
export function revealOnScroll(root = document) {
  // A position check on scroll (not IntersectionObserver), so an element the page jumps
  // past, or one at the very end of the page, is never left hidden.
  const pending = new Set(root.querySelectorAll('.reveal'));
  const show = (n) => {
    pending.delete(n);
    n.classList.add('is-visible');
    n.dispatchEvent(new CustomEvent('revealed'));
  };
  if (reducedMotion()) {
    [...pending].forEach(show);
    return;
  }
  const check = () => {
    const limit = window.innerHeight * 0.92;
    const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
    for (const n of [...pending]) if (atEnd || n.getBoundingClientRect().top < limit) show(n);
    if (!pending.size) {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    }
  };
  const onScroll = onePerFrame(check);
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  check();
}
