import { countUp, onReady, revealOnScroll, splitWords, stickyHeader } from './motion.js';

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
