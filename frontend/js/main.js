import { countUp, magnetic, onReady, reducedMotion, revealOnScroll, splitChars, splitWords, stickyHeader } from './motion.js';

const API = '/api/v1';
const MIN_CHARS = 10;
const MAX_CHARS = 5000;
const RECENT_KEY = 'opine.recent.v1';

const CRITICS = {
  lr: { name: 'The Statistician', model: 'TF-IDF + logistic regression', num: '01' },
  lstm: { name: 'The Sequentialist', model: 'Bidirectional LSTM', num: '02' },
  bert: { name: 'The Contextualist', model: 'Fine-tuned BERT', num: '03' },
};
const ORDER = ['lr', 'lstm', 'bert'];

const SAMPLES = {
  gushing:
    'Best ramen I have had outside Tokyo. The broth is rich without being heavy, the staff remembered our names on the second visit, and the yuzu tart alone is worth the trip.',
  brutal:
    'Stopped charging after nine days. Support sent me in circles for a week, the replacement arrived scratched, and the premium case feels like a cereal box. Save your money.',
  sarcastic:
    'Oh great, another three-hour superhero epic where nothing happens. I just loved checking my watch every ten minutes. Truly a masterpiece of falling asleep.',
  mixed:
    'The room was spotless and the harbour view was unreal, but the walls are paper thin and breakfast ran out by eight. Lovely for a night, not for a week.',
};

const STATUS_LINES = [
  'Threading the projector…',
  'The Statistician is counting words…',
  'The Sequentialist reads it forwards, then backwards…',
  'The Contextualist is weighing every word against every other…',
  'Tallying the votes…',
];

const $ = (sel) => document.querySelector(sel);
const el = (tag, attrs = {}, children = []) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'style') node.setAttribute('style', v);
    else node.setAttribute(k, v);
  }
  for (const c of [].concat(children)) if (c) node.append(c);
  return node;
};
const svgEl = (tag, attrs = {}) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
};
const fmt = new Intl.NumberFormat('en');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Hero ----------
// The 3D stage loads in parallel; the page works without it.
const stage = $('#stage');
const heroEl = document.querySelector('.hero');
let scene = null;
import('./scene.js')
  .then(({ createScene }) => {
    scene = createScene(stage, {
      avoid: document.querySelector('.hero__copy'),
      onFallback: () => document.documentElement.classList.add('no-webgl'),
      onLayout: ({ stacked, reelBottom, cx, cy, radius }) => {
        heroEl.classList.toggle('is-stacked', stacked);
        heroEl.style.setProperty('--stack-pad', `${Math.round(reelBottom + 28)}px`);
        if (!stacked) placeTags(cx, cy, radius);
      },
    });
    if (scene) requestAnimationFrame(() => stage.classList.add('is-live'));
  })
  .catch(() => document.documentElement.classList.add('no-webgl'));

// Critic tags sit around the reel: upper left, right, below (offsets in reel radii). Each is kept
// clear of the review box and inside the hero.
const heroTags = $('#heroTags');
const TAG_SPOTS = { lr: [-0.9, -0.6], lstm: [0.9, 0.28], bert: [0.05, 1.13] };
function placeTags(cx, cy, radius) {
  if (!heroTags) return;
  // Too small a reel and the tags would cover it: leave them out, as on phones.
  heroTags.hidden = radius < 150;
  if (heroTags.hidden) return;
  const box = heroEl.getBoundingClientRect();
  const ticket = $('#composer')?.getBoundingClientRect();
  const minLeft = ticket ? ticket.right - box.left + 16 : 16;
  const maxRight = box.width - 16;
  for (const tag of heroTags.children) {
    const [dx, dy] = TAG_SPOTS[tag.dataset.critic] || [0, 0];
    const half = tag.offsetWidth / 2;
    const x = Math.min(maxRight - half, Math.max(minLeft + half, cx + dx * radius));
    tag.style.setProperty('--x', `${Math.round(x)}px`);
    tag.style.setProperty('--y', `${Math.round(cy + dy * radius)}px`);
  }
  heroTags.classList.add('is-placed');
}
// After a verdict the tags show each critic's call; before that, what each one does.
function updateTags(models) {
  if (!heroTags) return;
  for (const tag of heroTags.children) {
    const key = tag.dataset.critic;
    const data = models[key];
    const badge = tag.querySelector('i');
    const note = tag.querySelector('small');
    tag.classList.remove('is-positive', 'is-negative');
    if (data && (data.label === 'Positive' || data.label === 'Negative')) {
      tag.classList.add(data.label === 'Positive' ? 'is-positive' : 'is-negative');
      badge.textContent = String(Math.round(Math.min(1, Math.max(0, Number(data.confidence) || 0)) * 100));
      note.textContent = data.label;
    } else {
      badge.textContent = CRITICS[key].num;
      note.textContent = 'no verdict';
    }
  }
}

splitWords($('#headline'));
onReady();

stickyHeader($('#siteHeader'), heroEl);

// ---------- Composer ----------
const form = $('#composer');
const input = $('#review');
const counter = $('#counter');
const errorBox = $('#reviewError');
const statusLine = $('#statusLine');
const submitBtn = $('#submitBtn');

const updateCounter = () => {
  const n = input.value.length;
  counter.textContent = `${fmt.format(n)} / ${fmt.format(MAX_CHARS)}`;
  counter.classList.toggle('is-over', n > MAX_CHARS);
};
input.addEventListener('input', () => {
  updateCounter();
  if (errorBox.textContent) errorBox.textContent = '';
});
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    form.requestSubmit();
  }
});
document.querySelectorAll('[data-sample]').forEach((chip) =>
  chip.addEventListener('click', () => {
    input.value = SAMPLES[chip.dataset.sample];
    updateCounter();
    errorBox.textContent = '';
    input.focus();
  }),
);
document.querySelectorAll('.btn').forEach(magnetic);
updateCounter();
submitBtn.disabled = false; // enabled only once this script runs, so the form never submits natively

let statusTimer;
let busy = false;
let focusTimer;
const srStatus = $('#srStatus');
const announce = (msg) => {
  srStatus.textContent = '';
  setTimeout(() => (srStatus.textContent = msg), 60);
};
const startStatus = () => {
  clearInterval(statusTimer);
  let i = 0;
  const show = () => {
    statusLine.replaceChildren(el('span', { text: STATUS_LINES[i % STATUS_LINES.length] }));
    i += 1;
  };
  show();
  statusTimer = setInterval(show, 1300);
};
const stopStatus = () => {
  clearInterval(statusTimer);
  statusLine.textContent = '';
};

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (busy) return;
  const text = input.value.trim();
  if (text.length < MIN_CHARS) {
    errorBox.textContent = text ? 'A little longer, please. The critics need at least 10 characters.' : 'Write or paste a review first.';
    input.focus();
    return;
  }
  if (text.length > MAX_CHARS) {
    const over = text.length - MAX_CHARS;
    errorBox.textContent = `That is ${fmt.format(over)} ${over === 1 ? 'character' : 'characters'} over the 5,000 limit.`;
    return;
  }

  errorBox.textContent = '';
  busy = true;
  submitBtn.setAttribute('aria-busy', 'true');
  scene?.reading();
  startStatus();
  announce('The critics are reading your review.');
  const started = performance.now();
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), 45000);
  try {
    let res;
    try {
      res = await fetch(`${API}/predict`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text }),
        signal: timeout.signal,
      });
    } catch (netErr) {
      throw new Error(
        netErr.name === 'AbortError'
          ? 'The critics took too long to answer. Try again in a moment.'
          : 'Could not reach the critics. Check your connection and try again.',
      );
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const wait = Number(res.headers.get('retry-after'));
      if (res.status === 429) throw new Error(`Too many reviews at once. Try again in ${wait > 90 ? `${Math.ceil(wait / 60)} minutes` : wait > 0 ? `${wait} seconds` : 'a minute'}.`);
      const msg = body.details?.[0]?.message || body.message;
      throw new Error(msg || `The critics could not be reached (error ${res.status}).`);
    }
    if (!body.models || !Object.keys(body.models).length) {
      throw new Error('The critics did not send back a verdict. Try again in a moment.');
    }
    // Let the reel spin for a beat even when the answer is instant.
    await sleep(Math.max(0, 900 - (performance.now() - started)));
    saveRecent(text, body);
    showResult(text, body, { scroll: true });
  } catch (err) {
    scene?.idle();
    errorBox.textContent = err.message || 'Something went wrong. Try again in a moment.';
  } finally {
    clearTimeout(timer);
    stopStatus();
    busy = false;
    submitBtn.removeAttribute('aria-busy');
  }
});

// ---------- Results ----------
const results = $('#results');

function msText(value) {
  const ms = Number(value);
  if (!Number.isFinite(ms)) return '–';
  return `${ms < 10 ? ms.toFixed(1) : Math.round(ms)} ms`;
}

function majorityOf(models) {
  const labels = ORDER.map((k) => models[k]?.label).filter(Boolean);
  const pos = labels.filter((l) => l === 'Positive').length;
  const neg = labels.length - pos;
  return { pos, neg, total: labels.length, label: pos > neg ? 'Positive' : neg > pos ? 'Negative' : null };
}

function ring(confidence) {
  const r = 38;
  const c = 2 * Math.PI * r;
  const pct = Math.round(confidence * 100);
  const svg = svgEl('svg', { class: 'ring', viewBox: '0 0 88 88', role: 'img', 'aria-label': `${pct} percent sure` });
  svg.append(
    svgEl('circle', { class: 'ring__track', cx: 44, cy: 44, r, fill: 'none', 'stroke-width': 7 }),
    svgEl('circle', {
      class: 'ring__bar', cx: 44, cy: 44, r, fill: 'none', 'stroke-width': 7,
      'stroke-dasharray': c.toFixed(2), 'stroke-dashoffset': c.toFixed(2), transform: 'rotate(-90 44 44)',
    }),
  );
  const num = svgEl('text', { class: 'ring__num conf-num', x: 44, y: 47, 'text-anchor': 'middle', 'data-value': String(pct), 'aria-hidden': 'true' });
  num.textContent = '0%';
  const cap = svgEl('text', { class: 'ring__cap', x: 44, y: 61, 'text-anchor': 'middle', 'aria-hidden': 'true' });
  cap.textContent = 'SURE';
  svg.append(num, cap);
  svg.dataset.target = String(c * (1 - confidence));
  return svg;
}

function criticCard(key, data, majority, i) {
  const meta = CRITICS[key];
  const card = el('article', { class: 'critic', style: `--i:${i}` });
  if (!data) {
    card.append(
      el('div', { class: 'critic__top' }, [
        el('div', {}, [el('span', { class: 'mono critic__num', text: meta.num }), el('h3', { class: 'critic__name', text: meta.name }), el('p', { class: 'critic__model', text: meta.model })]),
        el('span', { class: 'pill', text: 'No verdict' }),
      ]),
      el('p', { class: 'critic__error', text: 'This critic could not give a verdict this time.' }),
    );
    return card;
  }
  const tone = data.label === 'Positive' ? 'is-positive' : 'is-negative';
  const dissent = majority.label && data.label !== majority.label;
  card.classList.add(tone);
  if (dissent) card.classList.add('is-dissent');

  const pills = el('span', { class: `pill ${tone}`, text: data.label });
  if (dissent) card.append(el('span', { class: 'critic__tag', text: 'Dissents' }));
  card.append(
    el('div', { class: 'critic__top' }, [
      el('div', {}, [el('span', { class: 'mono critic__num', text: meta.num }), el('h3', { class: 'critic__name', text: meta.name }), el('p', { class: 'critic__model', text: meta.model })]),
      pills,
    ]),
    el('div', { class: 'critic__meter' }, [
      ring(Math.min(1, Math.max(0, Number(data.confidence) || 0))),
      el('div', { class: 'critic__stats' }, [
        el('div', { class: 'critic__stat' }, [el('b', { text: msText(data.latency_ms) }), el('span', { text: 'to decide' })]),
      ]),
    ]),
    el('p', { class: 'critic__why', text: data.reasoning }),
  );
  const pos = data.top_positive_words || [];
  const neg = data.top_negative_words || [];
  if (pos.length || neg.length) {
    card.append(
      el('div', { class: 'words', role: 'group', 'aria-label': 'Most influential words' }, [
        ...pos.slice(0, 4).map((w) => el('span', { class: 'word is-positive', text: w })),
        ...neg.slice(0, 4).map((w) => el('span', { class: 'word is-negative', text: w })),
      ]),
    );
  }
  return card;
}

function voteChip(label, i) {
  const tone = label === 'Positive' ? 'is-positive' : label === 'Negative' ? 'is-negative' : '';
  const chip = el('span', { class: `vote ${tone}`, style: `--i:${i}`, title: label || 'No verdict' });
  const svg = svgEl('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2.4', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' });
  svg.append(svgEl('path', { d: label === 'Positive' ? 'M5 12.5l4.5 4.5L19 7.5' : label === 'Negative' ? 'M6 6l12 12M18 6L6 18' : 'M6 12h12' }));
  chip.append(svg, el('span', { class: 'sr-only', text: label || 'No verdict' }));
  return chip;
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Mark where the TF-IDF model's strongest words appear in the user's own text.
// Its features are lemmatised and lower-case ("movie" for "movies"), so allow common endings,
// but not any letters ("not" must not mark "notebook").
function annotate(text, lr) {
  const box = $('#annotated');
  const quote = $('#annotatedText');
  const tone = new Map();
  for (const [list, t] of [[lr?.top_positive_words || [], 'is-positive'], [lr?.top_negative_words || [], 'is-negative']]) {
    for (const feature of list) for (const w of feature.split(/\s+/)) if (w.length > 2 && !tone.has(w)) tone.set(w, t);
  }
  if (!tone.size) {
    box.hidden = true;
    return;
  }
  const words = [...tone.keys()].sort((a, b) => b.length - a.length).map(escapeRegExp);
  const re = new RegExp(`\\b(${words.join('|')})(?:s|es|d|ed|ing|ly|er|ers|ness)?\\b`, 'gi');
  const frag = document.createDocumentFragment();
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(re)) {
    const key = [...tone.keys()].find((w) => m[1].toLowerCase() === w);
    if (!key) continue;
    frag.append(text.slice(last, m.index));
    frag.append(el('mark', { class: tone.get(key), style: `--i:${n}`, text: m[0] }));
    last = m.index + m[0].length;
    n += 1;
  }
  frag.append(text.slice(last));
  quote.replaceChildren(frag);
  box.hidden = n === 0;
}

function showResult(text, data, { scroll } = {}) {
  const models = data.models || {};
  const majority = majorityOf(models);
  const word = $('#verdictWord');
  const shown = majority.label || 'Split';
  word.textContent = shown;
  word.className = `verdict__word ${majority.label === 'Positive' ? 'is-positive' : majority.label === 'Negative' ? 'is-negative' : ''}`;
  splitChars(word);
  word.setAttribute('aria-label', `Verdict: ${shown}`);

  const dissenters = ORDER.filter((k) => models[k] && majority.label && models[k].label !== majority.label).map((k) => CRITICS[k].name);
  const missing = ORDER.filter((k) => !models[k]).length;
  const split = Boolean(majority.label) && majority.pos > 0 && majority.neg > 0;
  $('#verdictEyebrow').textContent = !majority.label
    ? 'The verdict · tied'
    : split
      ? `The verdict · ${Math.max(majority.pos, majority.neg)}–${Math.min(majority.pos, majority.neg)} split`
      : majority.total === 3
        ? 'The verdict · unanimous'
        : 'The verdict';
  const sub = $('#verdictSub');
  sub.replaceChildren();
  if (!majority.label) {
    sub.append('The critics are evenly split. Read it yourself and decide.');
  } else if (majority.pos === majority.total || majority.neg === majority.total) {
    sub.append(el('strong', { text: majority.total === 3 ? 'All three critics agree.' : 'Every critic that answered agrees.' }), ' ', majority.label === 'Positive' ? 'They liked it.' : 'They did not like it.');
  } else {
    sub.append(el('strong', { text: `${Math.max(majority.pos, majority.neg)} of ${majority.total}` }), ` critics say ${majority.label.toLowerCase()}. ${dissenters.join(' and ')} disagrees.`);
  }
  if (missing) sub.append(` ${missing === 1 ? 'One critic' : `${missing} critics`} could not answer.`);

  const flag = $('#reviewFlag');
  const flagText = $('#reviewFlagText');
  if (data.overall?.needs_human_review) {
    flag.hidden = false;
    flagText.textContent = dissenters.length || !majority.label
      ? 'Split decision. Worth a human read.'
      : missing
        ? 'A critic was missing. Worth a second look.'
        : 'Some critics were unsure. Worth a human read.';
  } else {
    flag.hidden = true;
  }

  $('#votes').replaceChildren(...ORDER.map((k, i) => voteChip(models[k]?.label, i)));
  $('#critics').replaceChildren(...ORDER.map((k, i) => criticCard(k, models[k], majority, i)));
  annotate(text, models.lr);
  updateTags(models);

  results.hidden = false;
  results.classList.remove('is-in');
  void results.offsetWidth; // restart the entrance animations
  results.classList.add('is-in');

  // Rings and counters fill once the cards have landed.
  setTimeout(() => {
    results.querySelectorAll('.ring').forEach((svg) => svg.querySelector('.ring__bar').setAttribute('stroke-dashoffset', svg.dataset.target));
    results.querySelectorAll('.conf-num').forEach((n) => countUp(n, Number(n.dataset.value), { suffix: '%', duration: 1300 }));
  }, 650);

  const unanimous = majority.total === 3 && (majority.pos === 3 || majority.neg === 3);
  if (scroll) announce(`Verdict: ${shown}. ${$('#verdictSub').textContent}`);
  scene?.verdict(ORDER.map((k) => models[k]?.label || null), { unanimous });

  if (scroll) {
    results.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
    clearTimeout(focusTimer);
    focusTimer = setTimeout(() => results.focus({ preventScroll: true }), 700);
  }
}

$('#againBtn').addEventListener('click', () => {
  scene?.idle();
  window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' });
  setTimeout(() => {
    input.focus({ preventScroll: true });
    input.select();
  }, 600);
});

// ---------- Recent takes (this browser only) ----------
function loadRecent() {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    // Keep only entries with the shape this page writes; anything else is dropped.
    return Array.isArray(list)
      ? list.filter((r) => r && typeof r.text === 'string' && r.data && typeof r.data.models === 'object' && r.data.models)
      : [];
  } catch {
    return [];
  }
}
function saveRecent(text, data) {
  const list = loadRecent().filter((r) => r.text !== text);
  list.unshift({ text, data, at: Date.now() });
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 8)));
  } catch {
    /* storage full or blocked: recent takes are optional */
  }
  renderRecent();
}
function renderRecent() {
  const list = loadRecent();
  const box = $('#recent');
  box.hidden = list.length === 0;
  $('#recentList').replaceChildren(
    ...list.map((r) => {
      const maj = majorityOf(r.data?.models || {});
      const stub = el('button', { class: 'stub', type: 'button' });
      const dots = el('span', { class: 'stub__dots', 'aria-hidden': 'true' }, ORDER.map((k) => {
        const l = r.data?.models?.[k]?.label;
        return el('i', { class: l === 'Positive' ? 'is-positive' : l === 'Negative' ? 'is-negative' : '' });
      }));
      stub.append(
        el('span', { class: 'stub__verdict' }, [el('span', { text: maj.label || 'Split' }), dots]),
        el('p', { class: 'stub__text', text: r.text }),
      );
      stub.addEventListener('click', () => {
        if (busy) return;
        input.value = r.text;
        updateCounter();
        showResult(r.text, r.data, { scroll: true });
      });
      return stub;
    }),
  );
}
try {
  renderRecent();
} catch {
  /* recent takes are optional; never block the rest of the page */
}

// ---------- Footer scorecard (from the evaluation report, never hard-coded) ----------
(async () => {
  const list = $('#footerScores');
  try {
    const res = await fetch(`${API}/metrics`);
    if (!res.ok) throw new Error();
    const rows = await res.json();
    // Average over every test set (films, restaurants, products, tweets) when the API has them.
    const sets = rows[0]?.testSets?.length || 0;
    if (sets > 1) $('#footerScoresTitle').textContent = `Average over ${sets} test sets`;
    const acc = (r) => (sets > 1 ? r.testSets.reduce((t, x) => t + x.accuracy, 0) / r.testSets.length : r.accuracy);
    list.replaceChildren(
      ...rows.map((r) => el('li', { text: `${CRITICS[r.modelKey]?.name || r.modelName}: ${acc(r).toFixed(1)}% accurate` })),
      el('li', {}, [el('a', { href: 'inside.html#scorecard', text: 'Full scorecard' })]),
    );
  } catch {
    list.replaceChildren(el('li', {}, [el('a', { href: 'inside.html#scorecard', text: 'See the scorecard' })]));
  }
})();

revealOnScroll();
