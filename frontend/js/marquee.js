// The cinema marquee in the home hero: a letter board framed by chaser bulbs. It shows what is
// on (idle), that the critics are reading, and then the verdict. Purely visual: the verdict is
// also announced and shown in full in the results section.

const SLOTS = 12; // letter slots per row
const BULBS_ACROSS = 16;
const BULBS_DOWN = 8;

const IDLE = {
  crown: 'Now showing',
  rows: [{ text: 'YOUR REVIEW' }, { text: '3 CRITICS', tone: 'accent' }, { text: '1 VERDICT' }],
  bulbs: 'slow',
};
const READING = {
  crown: 'Now reading',
  rows: [{ text: 'THE CRITICS' }, { text: 'ARE READING', tone: 'accent' }, { lamps: ['wait', 'wait', 'wait'] }],
  bulbs: 'fast',
};

const centre = (text) => {
  const t = text.slice(0, SLOTS);
  const left = Math.floor((SLOTS - t.length) / 2);
  return (' '.repeat(left) + t).padEnd(SLOTS, ' ');
};

export function createMarquee(root) {
  if (!root) return null;
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const crown = root.querySelector('.marquee__crown-text');
  const bulbs = root.querySelector('.marquee__bulbs');
  const rows = [...root.querySelectorAll('.marquee__row')];

  // Bulbs around the frame, numbered so the chase runs in groups of three.
  const spots = [];
  for (let i = 0; i < BULBS_ACROSS; i += 1) spots.push([(i / (BULBS_ACROSS - 1)) * 100, 0]);
  for (let j = 1; j < BULBS_DOWN; j += 1) spots.push([100, (j / BULBS_DOWN) * 100]);
  for (let i = BULBS_ACROSS - 1; i >= 0; i -= 1) spots.push([(i / (BULBS_ACROSS - 1)) * 100, 100]);
  for (let j = BULBS_DOWN - 1; j >= 1; j -= 1) spots.push([0, (j / BULBS_DOWN) * 100]);
  bulbs.replaceChildren(
    ...spots.map(([x, y], k) => {
      const b = document.createElement('i');
      b.style.left = `${x}%`;
      b.style.top = `${y}%`;
      b.style.setProperty('--n', String(k % 3));
      return b;
    }),
  );

  // Every row is a fixed set of letter slots; empty slots show as blank tiles, like a real board.
  const tiles = rows.map((row) => {
    row.replaceChildren();
    return Array.from({ length: SLOTS }, () => {
      const t = document.createElement('b');
      row.append(t);
      return t;
    });
  });

  const paintTile = (tile, char, cls) => {
    tile.textContent = char === ' ' ? '' : char;
    tile.className = cls || '';
  };

  let flipTimers = [];
  function setRow(r, spec) {
    const row = rows[r];
    row.classList.toggle('is-accent', spec.tone === 'accent');
    row.classList.toggle('is-positive', spec.tone === 'positive');
    row.classList.toggle('is-negative', spec.tone === 'negative');
    // Either letters or three critic lamps (centred in slots 3, 6 and 9).
    const next = spec.lamps
      ? Array.from({ length: SLOTS }, (_, i) => {
          const k = [3, 6, 9].indexOf(i + 1);
          return k >= 0 ? ['', `lamp lamp--${spec.lamps[k]}`] : [' ', ''];
        })
      : [...centre(spec.text)].map((c) => [c, '']);
    tiles[r].forEach((tile, i) => {
      const [char, cls] = next[i];
      const same = tile.textContent === (char === ' ' ? '' : char) && tile.className.replace(' is-flip', '') === cls;
      if (same) return;
      if (reduced()) {
        paintTile(tile, char, cls);
        return;
      }
      const delay = i * 28 + r * 90;
      flipTimers.push(
        setTimeout(() => {
          tile.classList.add('is-flip');
          flipTimers.push(setTimeout(() => paintTile(tile, char, `${cls} is-flip`), 140));
          flipTimers.push(setTimeout(() => tile.classList.remove('is-flip'), 300));
        }, delay),
      );
    });
  }

  function show(state) {
    flipTimers.forEach(clearTimeout);
    flipTimers = [];
    crown.textContent = state.crown;
    state.rows.forEach((spec, r) => setRow(r, spec));
    root.dataset.bulbs = state.bulbs;
  }

  // Start already lit with the idle board (no flip on load).
  IDLE.rows.forEach((spec, r) => {
    const text = centre(spec.text);
    tiles[r].forEach((t, i) => paintTile(t, text[i], ''));
    rows[r].classList.toggle('is-accent', spec.tone === 'accent');
  });
  crown.textContent = IDLE.crown;
  root.dataset.bulbs = IDLE.bulbs;

  return {
    idle: () => show(IDLE),
    reading: () => show(READING),
    // labels: one 'Positive' | 'Negative' | null per critic, in panel order.
    verdict(labels) {
      const pos = labels.filter((l) => l === 'Positive').length;
      const neg = labels.filter((l) => l === 'Negative').length;
      const total = pos + neg;
      const label = pos > neg ? 'POSITIVE' : neg > pos ? 'NEGATIVE' : 'SPLIT';
      const agree = Math.max(pos, neg);
      show({
        crown: 'The verdict',
        rows: [
          { text: label, tone: pos > neg ? 'positive' : neg > pos ? 'negative' : 'accent' },
          { text: label === 'SPLIT' ? 'NO MAJORITY' : `${agree} OF ${total} AGREE` },
          { lamps: labels.map((l) => (l === 'Positive' ? 'pos' : l === 'Negative' ? 'neg' : 'off')) },
        ],
        bulbs: 'flash',
      });
    },
  };
}
