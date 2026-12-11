import { countUp, onReady, reducedMotion, revealOnScroll, splitWords, stickyHeader } from './motion.js';

const NAMES = { lr: 'The Statistician', lstm: 'The Sequentialist', bert: 'The Contextualist' };
const DEFINITIONS = {
  accuracy: 'Accuracy: share of all test texts labelled correctly.',
  precision: 'Precision: of the texts called positive, the share that really were.',
  recall: 'Recall: of the truly positive texts, the share it caught.',
  f1: 'F1: the balance of precision and recall.',
};

splitWords(document.querySelector('#insideTitle'));
onReady();

stickyHeader(document.querySelector('#siteHeader'), document.querySelector('.hero'));

// ---------- Hero: the live reel reads three sample reviews in turn ----------
const heroEl = document.querySelector('.hero');
const labels = document.querySelector('#criticLabels');
// The 3D panel loads in parallel; without WebGL the hero is just the copy and the sample card.
const critics = import('./critics3d.js')
  .then(({ createCritics }) => {
    const c = createCritics(document.querySelector('#stage'), {
      copy: document.querySelector('.hero__copy'),
      labels,
      source: document.querySelector('#demo'),
      onFallback: () => document.documentElement.classList.add('no-webgl'),
      onLayout: ({ stacked, bottom }) => {
        heroEl.classList.toggle('is-stacked', stacked);
        heroEl.style.setProperty('--stack-pad', `${Math.round(bottom + 28)}px`);
      },
    });
    if (c) requestAnimationFrame(() => document.querySelector('#stage').classList.add('is-live'));
    return c;
  })
  .catch(() => null);
let panel = null;
critics.then((c) => { panel = c; });

function setLabels(models) {
  for (const el of labels.children) {
    const data = models?.[el.dataset.critic];
    const note = el.querySelector('small');
    el.classList.remove('is-positive', 'is-negative', 'is-reading');
    if (models === 'reading') {
      el.classList.add('is-reading');
      note.textContent = 'reading…';
    } else if (data && (data.label === 'Positive' || data.label === 'Negative')) {
      el.classList.add(data.label === 'Positive' ? 'is-positive' : 'is-negative');
      const pct = document.createElement('span');
      pct.className = 'clabel__pct';
      pct.textContent = ` · ${Math.round(Math.min(1, Math.max(0, Number(data.confidence) || 0)) * 100)}%`;
      note.replaceChildren(data.label, pct);
    } else {
      note.textContent = models ? 'no verdict' : el.dataset.role;
    }
  }
}

const DEMO = [
  'Gorgeous to look at, but two hours of nothing happening.',
  'Not bad at all. The battery easily lasts two days.',
  'Oh great, another update that breaks all my settings.',
];
const DEMO_KEY = 'opine.demo.v1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let heroOnScreen = true;
new IntersectionObserver(([e]) => { heroOnScreen = e.isIntersecting; }).observe(heroEl);
// Wait while the hero is off screen or the tab is hidden, so the demo never runs unseen.
async function whenWatched() {
  while (!heroOnScreen || document.hidden) await sleep(400);
}
// Real verdicts from the API, fetched once per visit and kept for the session.
async function verdictFor(text) {
  const cache = JSON.parse(sessionStorage.getItem(DEMO_KEY) || '{}');
  if (cache[text]) return cache[text];
  const res = await fetch('/api/v1/predict', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
  const body = await res.json();
  if (!res.ok || !body.models) throw new Error(String(res.status));
  cache[text] = { models: body.models };
  sessionStorage.setItem(DEMO_KEY, JSON.stringify(cache));
  return cache[text];
}
function summary(models) {
  const labels = ['lr', 'lstm', 'bert'].map((k) => models[k]?.label).filter(Boolean);
  const pos = labels.filter((l) => l === 'Positive').length;
  const neg = labels.length - pos;
  if (!labels.length) return '';
  if (pos === labels.length || neg === labels.length) return `<b>All ${labels.length} agree:</b> ${pos ? 'positive' : 'negative'}.`;
  return `<b>${Math.max(pos, neg)} of ${labels.length}</b> say ${pos > neg ? 'positive' : 'negative'}. They disagree.`;
}
async function runDemo() {
  const demo = document.querySelector('#demo');
  const quote = document.querySelector('#demoQuote');
  const verdict = document.querySelector('#demoVerdict');
  const step = document.querySelector('#demoStep');
  const bar = document.querySelector('#demoBar');
  await critics;
  demo.hidden = false;
  const reduced = reducedMotion();
  for (let i = 0; ; i = (i + 1) % DEMO.length) {
    await whenWatched();
    quote.classList.add('is-swapping');
    await sleep(reduced ? 0 : 350);
    quote.textContent = `“${DEMO[i]}”`;
    step.textContent = `Sample ${i + 1} of ${DEMO.length}`;
    verdict.textContent = 'The critics are reading…';
    quote.classList.remove('is-swapping');
    bar.style.transition = 'none';
    bar.style.transform = 'scaleX(0)';
    setLabels('reading');
    panel?.reading();
    let result;
    try {
      [result] = await Promise.all([verdictFor(DEMO[i]), sleep(reduced ? 0 : 1600)]);
    } catch {
      // No API: keep the reel idle and the tags describing each critic.
      panel?.idle();
      setLabels(null);
      demo.hidden = true;
      return;
    }
    panel?.verdict(result.models);
    setLabels(result.models);
    verdict.innerHTML = summary(result.models);
    if (reduced) return; // no auto-advance when motion is reduced
    void bar.offsetWidth;
    bar.style.transition = 'transform 5.5s linear';
    bar.style.transform = 'scaleX(1)';
    await sleep(5600);
  }
}
runDemo();

// ---------- Critic cards: tilt toward the pointer; animate only while on screen ----------
if (!reducedMotion() && window.matchMedia('(hover: hover)').matches) {
  document.querySelectorAll('.profile').forEach((card) => {
    let raf = 0;
    card.addEventListener('pointermove', (e) => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const r = card.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5;
        const y = (e.clientY - r.top) / r.height - 0.5;
        card.style.setProperty('--ry', `${(x * 7).toFixed(2)}deg`);
        card.style.setProperty('--rx', `${(-y * 5).toFixed(2)}deg`);
      });
    });
    card.addEventListener('pointerleave', () => {
      card.style.setProperty('--ry', '0deg');
      card.style.setProperty('--rx', '0deg');
    });
  });
}
const vizIO = new IntersectionObserver((entries) => {
  for (const e of entries) e.target.classList.toggle('is-on', e.isIntersecting);
}, { threshold: 0.3 });
document.querySelectorAll('.viz').forEach((v) => vizIO.observe(v));

// ---------- Segmented switches: a thumb slides to the pressed button ----------
function moveThumb(seg) {
  const on = seg.querySelector('button[aria-pressed="true"]');
  const thumb = seg.querySelector('.seg__thumb');
  if (!on || !thumb) return;
  thumb.style.setProperty('--tw', `${on.offsetWidth}px`);
  thumb.style.setProperty('--tx', `${on.offsetLeft}px`);
  thumb.style.top = `${on.offsetTop}px`;
  thumb.style.height = `${on.offsetHeight}px`;
}
document.querySelectorAll('.seg').forEach((seg) => {
  const thumb = document.createElement('span');
  thumb.className = 'seg__thumb';
  thumb.setAttribute('aria-hidden', 'true');
  seg.prepend(thumb);
  seg.classList.add('has-thumb');
  moveThumb(seg);
  seg.addEventListener('click', () => requestAnimationFrame(() => moveThumb(seg)));
  new ResizeObserver(() => moveThumb(seg)).observe(seg);
});

const formatBytes = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${Math.round(n / 1e6)} MB` : `${Math.round(n / 1e3)} KB`);
const formatParams = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e8 ? 0 : 1)}M params` : `${Math.round(n / 1e3)}K params`);

let rows = [];

function fillProfiles() {
  for (const row of rows) {
    const card = document.querySelector(`.profile[data-key="${row.modelKey}"]`);
    if (!card) continue;
    const set = (fact, text) => card.querySelectorAll(`[data-fact="${fact}"]`).forEach((n) => (n.textContent = text));
    set('threshold', row.threshold != null ? `positive above ${row.threshold.toFixed(2)}` : '–');
    set('params', row.params ? formatParams(row.params) : '');
    set('size', row.sizeBytes ? formatBytes(row.sizeBytes) : '');
    set('speed', row.inferenceMs != null ? `${row.inferenceMs < 10 ? row.inferenceMs.toFixed(1) : Math.round(row.inferenceMs)} ms typical` : '');
    // Average over every test set when the API has them; IMDb alone otherwise.
    const sets = row.testSets || [];
    const avg = sets.length > 1 ? sets.reduce((t, x) => t + x.accuracy, 0) / sets.length : row.accuracy;
    if (sets.length > 1) set('accuracyLabel', `average accuracy over ${sets.length} test sets`);
    const acc = card.querySelector('[data-fact="accuracy"]');
    const go = () => countUp(acc, avg, { decimals: 1, suffix: '%', duration: 1400 });
    if (card.classList.contains('is-visible')) go();
    else card.addEventListener('revealed', go, { once: true });
  }
}

const bars = document.querySelector('#bars');
const SET_TEXT = {
  films: 'film reviews from the IMDb test split',
  restaurants: 'restaurant and business reviews from the Yelp polarity test split',
  products: 'product reviews (title and text) from the Amazon polarity test split',
  tweets: 'tweets from the TweetEval sentiment test split, neutral ones left out',
};
const state = { metric: 'accuracy', set: 'films' };

// One test set's numbers for a model; older API responses only have the IMDb figures.
function scores(row) {
  const sets = row.testSets || [];
  return sets.find((t) => t.key === state.set) || (state.set === 'films' ? { ...row, baseline: 50 } : null);
}

function renderBars() {
  if (!rows.length) return;
  const { metric } = state;
  const shown = rows.map((row) => ({ row, s: scores(row) })).filter((x) => x.s);
  if (!shown.length) {
    bars.textContent = 'No results for this test set yet.';
    return;
  }
  const sorted = shown.sort((a, b) => b.s[metric] - a.s[metric]);
  const top = sorted[0].s[metric];
  const base = sorted[0].s.baseline;
  bars.replaceChildren(
    ...sorted.map(({ row, s }) => {
      const line = document.createElement('div');
      line.className = `bar${s[metric] === top ? ' is-top' : ''}`;
      const label = document.createElement('span');
      label.className = 'bar__label';
      label.textContent = NAMES[row.modelKey] || row.modelName;
      const track = document.createElement('span');
      track.className = 'bar__track';
      const fill = document.createElement('span');
      fill.className = 'bar__fill';
      fill.style.setProperty('--w', `${Math.max(0, Math.min(100, s[metric]))}%`);
      track.append(fill);
      if (metric === 'accuracy' && base != null) {
        const mark = document.createElement('span');
        mark.className = 'bar__base';
        mark.style.setProperty('--b', `${base}%`);
        track.append(mark);
      }
      const value = document.createElement('b');
      value.className = 'bar__value';
      value.textContent = `${s[metric].toFixed(1)}%`;
      line.append(label, track, value);
      return line;
    }),
  );
  const n = sorted[0].s.n;
  document.querySelector('#scoreLede').textContent =
    `Measured on ${n ? `${Number(n).toLocaleString('en')} ` : ''}${SET_TEXT[state.set]}, with the same cleaning and thresholds the app uses. None of these texts were used in training.`;
  const baseNote =
    metric === 'accuracy' && base != null
      ? ` The dashed line is ${base.toFixed(1)}%: what you would get by always guessing the more common answer.`
      : '';
  document.querySelector('#metricDef').textContent = `${DEFINITIONS[metric]}${baseNote}`;
  requestAnimationFrame(() => bars.classList.add('is-drawn'));
  bars.querySelectorAll('.bar__value').forEach((v) => countUp(v, parseFloat(v.textContent), { decimals: 1, suffix: '%', duration: 1100 }));
}

function bindSeg(selector, key, attr) {
  const buttons = document.querySelectorAll(`${selector} button`);
  buttons.forEach((btn) =>
    btn.addEventListener('click', () => {
      buttons.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      state[key] = btn.dataset[attr];
      bars.classList.remove('is-drawn');
      renderBars();
    }),
  );
}
bindSeg('#metrics', 'metric', 'metric');
bindSeg('#testSets', 'set', 'set');
// Nothing to switch until the scorecard has loaded.
const segButtons = document.querySelectorAll('.seg button');
segButtons.forEach((b) => { b.disabled = true; });

(async () => {
  try {
    const res = await fetch('/api/v1/metrics');
    if (!res.ok) throw new Error(String(res.status));
    rows = await res.json();
    const available = new Set(rows.flatMap((r) => (r.testSets || []).map((t) => t.key)));
    document.querySelectorAll('#testSets button').forEach((b) => {
      if (b.dataset.set !== 'films' && !available.has(b.dataset.set)) b.hidden = true;
    });
    fillProfiles();
    renderBars();
    segButtons.forEach((b) => { b.disabled = false; });
  } catch {
    bars.textContent = 'The scorecard is not available right now.';
  }
})();

revealOnScroll();
