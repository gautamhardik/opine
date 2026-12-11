import { countUp, magnetic, onReady, reducedMotion, revealOnScroll, splitChars, splitWords, stickyHeader } from './motion.js';
import { createMarquee } from './marquee.js';
import { REVIEW_BANK } from './reviews.js';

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
    'Great, my brand new phone already has a cracked screen. Just what I wanted.',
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
// The marquee in the hero shows what's on, that the critics are reading, then the verdict.
const heroEl = document.querySelector('.hero');
const marquee = createMarquee($('#marquee'));

// Keep the stage spotlight on the sign: centre it on the sign and size it to the sign at any width.
const stageBg = heroEl.querySelector('.stage-bg');
const signFrame = document.querySelector('#marquee .marquee__frame');
function aimSpotlight() {
  if (!stageBg || !signFrame) return;
  const hero = heroEl.getBoundingClientRect();
  const sign = signFrame.getBoundingClientRect();
  if (!hero.width || !sign.width) return;
  const centre = ((sign.left + sign.width / 2 - hero.left) / hero.width) * 100;
  stageBg.style.setProperty('--spot-x', `${centre.toFixed(2)}%`);
  stageBg.style.setProperty('--spot-w', `${Math.round(sign.width * 1.3)}px`);
}
if (stageBg && signFrame && 'ResizeObserver' in window) {
  new ResizeObserver(aimSpotlight).observe(heroEl);
  new ResizeObserver(aimSpotlight).observe(signFrame);
}
aimSpotlight();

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
// The dice: a random review from the bank. A shuffled deck, so nothing repeats until all 30 have come up.
const dice = $('#diceBtn');
const cube = $('#diceCube');
const rolled = $('#rolled');
let deck = [];
let diceTimer = 0;
// Cube rotation that brings each face to the front.
const FACE_TURN = { 1: [0, 0], 2: [0, -90], 3: [-90, 0], 4: [90, 0], 5: [0, 90], 6: [0, 180] };
let turnX = 0;
let turnY = 0;
function drawReview() {
  if (!deck.length) {
    deck = REVIEW_BANK.map((_, i) => i);
    for (let i = deck.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    // Never deal the review that is already in the box.
    if (REVIEW_BANK[deck[deck.length - 1]].text === input.value) deck.unshift(deck.pop());
  }
  return REVIEW_BANK[deck.pop()];
}
function rollTo(face) {
  const [fx, fy] = FACE_TURN[face];
  const spins = reducedMotion() ? 0 : 2;
  // Always tumble forward: next multiple of 360 plus extra turns, then the face's own angle.
  turnX = Math.ceil(turnX / 360) * 360 + spins * 360 + fx;
  turnY = Math.ceil(turnY / 360) * 360 + spins * 360 + fy;
  cube.style.setProperty('--dx', `${turnX}deg`);
  cube.style.setProperty('--dy', `${turnY}deg`);
}
dice?.addEventListener('click', () => {
  const pick = drawReview();
  rollTo(1 + Math.floor(Math.random() * 6));
  input.value = pick.text;
  updateCounter();
  errorBox.textContent = '';
  rolled.textContent = `Rolled: ${pick.kind.toLowerCase()}`;
  announce(`Rolled a ${pick.kind.toLowerCase()} review.`);
  clearTimeout(diceTimer);
  diceTimer = setTimeout(() => { rolled.textContent = ''; }, 3500);
  input.focus();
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
  marquee?.reading();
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
    // Let the board show "reading" for a beat even when the answer is instant.
    await sleep(Math.max(0, 900 - (performance.now() - started)));
    saveRecent(text, body);
    showResult(text, body, { scroll: true });
  } catch (err) {
    marquee?.idle();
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

// ---------- Result panels: how each critic read *this* review (real data only) ----------
const firstWords = (text, n) =>
  text
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu, ''))
    .filter(Boolean)
    .slice(0, n)
    .map((w) => (w.length > 11 ? `${w.slice(0, 10)}…` : w));

function stageFor(key, data, text) {
  const stage = el('div', { class: 'critic__stage', 'aria-hidden': 'true' });
  const conf = Math.min(1, Math.max(0, Number(data.confidence) || 0));
  const words = text.split(/\s+/).filter(Boolean).length;
  if (key === 'lr') {
    // Its real most influential words, then the evidence leaning to its verdict.
    const pos = (data.top_positive_words || []).slice(0, 4);
    const neg = (data.top_negative_words || []).slice(0, 3);
    const chips = el('div', { class: 'rs-chips' }, [
      ...pos.map((w, i) => el('span', { class: 'rs-chip is-pos', style: `--d:${i}`, text: w })),
      ...neg.map((w, i) => el('span', { class: 'rs-chip is-neg', style: `--d:${i + pos.length}`, text: w })),
    ]);
    if (!pos.length && !neg.length) chips.append(el('span', { class: 'rs-note', text: 'No strong words either way' }));
    const lean = data.label === 'Positive' ? 'is-pos' : 'is-neg';
    stage.append(
      chips,
      el('div', { class: `rs-meter ${lean}`, style: `--c:${conf}` }, [el('span', { class: 'rs-meter__mid' }), el('span', { class: 'rs-meter__fill' })]),
      el('span', { class: 'rs-cap', text: `weighed the words · ${Math.round(conf * 100)}% sure` }),
    );
  } else if (key === 'lstm') {
    // Your first words, read forwards and then backwards.
    const ws = firstWords(text, 6);
    stage.append(
      el('div', { class: 'rs-seq', style: `--n:${ws.length}` }, ws.map((w, i) => el('span', { style: `--i:${i}`, text: w }))),
      el('div', { class: 'rs-mem' }, [el('span', { class: 'is-fwd' }), el('span', { class: 'is-bwd' })]),
      el('span', { class: 'rs-cap', text: `read ${words > 300 ? 'the first 300' : `all ${fmt.format(words)}`} words, both ways` }),
    );
  } else {
    // Your first words, each linked to every other (how attention works; not its actual weights).
    const ws = firstWords(text, 5);
    const W = 320;
    const xs = ws.map((_, i) => Math.round(((i + 0.5) * W) / Math.max(1, ws.length)));
    const svg = svgEl('svg', { class: 'rs-att', viewBox: `0 0 ${W} 110`, preserveAspectRatio: 'xMidYMid meet' });
    let d = 0;
    for (let a = 0; a < ws.length; a += 1) {
      for (let b = a + 1; b < ws.length; b += 1) {
        const h = (xs[b] - xs[a]) * 0.5 + 8;
        svg.append(svgEl('path', { d: `M${xs[a]} 82 Q${(xs[a] + xs[b]) / 2} ${82 - h} ${xs[b]} 82`, style: `--d:${d}` }));
        d += 1;
      }
    }
    ws.forEach((w, i) => {
      const t = svgEl('text', { x: xs[i], y: 102 });
      t.textContent = w;
      svg.append(t);
    });
    stage.append(svg, el('span', { class: 'rs-cap', text: words > 95 ? 'every word against every other · first 128 pieces' : 'every word against every other' }));
  }
  return stage;
}

function criticCard(key, data, majority, i, text = '') {
  const meta = CRITICS[key];
  const card = el('article', { class: 'critic', style: `--i:${i}` });
  if (!data) {
    const empty = el('div', { class: 'critic__body' });
    card.append(empty);
    empty.append(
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
  const stage = stageFor(key, data, text);
  if (dissent) stage.append(el('span', { class: 'critic__tag', text: 'Dissents' }));
  const body = el('div', { class: 'critic__body' });
  card.append(stage, body);
  body.append(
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
    body.append(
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
  $('#critics').replaceChildren(...ORDER.map((k, i) => criticCard(k, models[k], majority, i, text)));
  annotate(text, models.lr);

  results.hidden = false;
  results.classList.remove('is-in');
  void results.offsetWidth; // restart the entrance animations
  results.classList.add('is-in');

  // Rings and counters fill once the cards have landed.
  setTimeout(() => {
    results.querySelectorAll('.ring').forEach((svg) => svg.querySelector('.ring__bar').setAttribute('stroke-dashoffset', svg.dataset.target));
    results.querySelectorAll('.conf-num').forEach((n) => countUp(n, Number(n.dataset.value), { suffix: '%', duration: 1300 }));
  }, 650);

  if (scroll) announce(`Verdict: ${shown}. ${$('#verdictSub').textContent}`);
  marquee?.verdict(ORDER.map((k) => models[k]?.label || null));

  if (scroll) {
    results.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
    clearTimeout(focusTimer);
    focusTimer = setTimeout(() => results.focus({ preventScroll: true }), 700);
  }
}

$('#againBtn').addEventListener('click', () => {
  marquee?.idle();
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
// Clear history: removes the saved takes from this browser, with a few seconds to undo.
let undoTimer = 0;
let lastCleared = null;
$('#clearRecent')?.addEventListener('click', () => {
  lastCleared = localStorage.getItem(RECENT_KEY);
  localStorage.removeItem(RECENT_KEY);
  $('#recentList').replaceChildren();
  $('#clearRecent').hidden = true;
  $('#recentCleared').hidden = false;
  announce('History cleared.');
  $('#undoClear').focus();
  clearTimeout(undoTimer);
  undoTimer = setTimeout(() => {
    lastCleared = null;
    $('#recentCleared').hidden = true;
    $('#clearRecent').hidden = false;
    renderRecent();
  }, 6000);
});
$('#undoClear')?.addEventListener('click', () => {
  clearTimeout(undoTimer);
  if (lastCleared) localStorage.setItem(RECENT_KEY, lastCleared);
  lastCleared = null;
  $('#recentCleared').hidden = true;
  $('#clearRecent').hidden = false;
  renderRecent();
  announce('History restored.');
});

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
    // The panel cards under the hero count up to the same figures.
    rows.forEach((r) => {
      const node = document.querySelector(`[data-acc="${r.modelKey}"]`);
      if (!node) return;
      node.parentElement.classList.add('is-loaded');
      const show = () => countUp(node, acc(r), { decimals: 1, suffix: '%', duration: 1200 });
      const card = node.closest('.reveal');
      if (!card || card.classList.contains('is-visible')) show();
      else card.addEventListener('revealed', show, { once: true });
    });
    list.replaceChildren(
      ...rows.map((r) => el('li', { text: `${CRITICS[r.modelKey]?.name || r.modelName}: ${acc(r).toFixed(1)}% accurate` })),
      el('li', {}, [el('a', { href: 'inside.html#scorecard', text: 'Full scorecard' })]),
    );
  } catch {
    list.replaceChildren(el('li', {}, [el('a', { href: 'inside.html#scorecard', text: 'See the scorecard' })]));
  }
})();

revealOnScroll();
