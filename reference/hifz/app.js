(() => {
'use strict';
const M = window.MUSHAF;
const KEY = 'qt.v1';
const DAY = 86400000;
const JUZ = [1,22,42,62,82,102,121,142,162,182,201,222,242,262,282,302,322,342,362,382,402,422,442,462,482,502,522,542,562,582];

/* ---------- i18n ---------- */
const T = {
ru: {
  tabs:['Чтение','Неделя','Мусхаф','Ошибки','Ещё'],
  days:['Вс','Пн','Вт','Ср','Чт','Пт','Сб'],
  page:'Стр.', juz:'Джуз', surah:'Сура',
  today:'Сегодня', done:'Готово', undo:'Отменить',
  toLesson:'до урока', lesson:'Урок', overdue:'срок прошёл',
  d1:'день', d2:'дня', d5:'дней', h:'ч', m:'мин',
  onPlan:'по плану', perDay:'в день', todayGoal:'цель на сегодня', lastDay:'последний день',
  ready:'Мааша Аллах! Страница готова. Покажи устазу',
  week:'Неделя', summary:'Итоги', thisWeek:'Эта неделя', partA:'Часть A', partB:'Часть B',
  streak:'Серия дней', total:'Всего повторений', onTimeW:'Недель вовремя',
  history:'Прошлые недели', changePage:'Изменить страницу', activity:'Активность',
  mushaf:'Мусхаф', goto:'Перейти', gotoPage:'Номер страницы', surahs:'Суры', juzs:'Джузы', search:'Поиск суры',
  assignA:'Сделать частью A этой недели', assigned:'Назначено',
  errors:'Ошибки', toTeacher:'К уроку', fixed:'Исправлено', noErr:'Нет отмеченных ошибок',
  noErrHint:'Нажми на слово в мусхафе, чтобы отметить ошибку или записать замечание устаза',
  markErr:'Отметить ошибку', note:'Заметка или замечание устаза', save:'Сохранить', markFixed:'Исправлено', unfix:'Вернуть', del:'Удалить',
  more:'Ещё', help:'Как пользоваться', helpSub:'Сторис с картинками · 2 минуты', language:'Язык', target:'Повторений на страницу', lessonTime:'Время уроков', lessonThu:'Урок в четверг', lessonSun:'Урок в воскресенье', thu:'Четверг', sun:'Воскресенье',
  startPage:'Страница A этой недели', starts:'Начало', close:'Закрыть', remain:'Осталось', toLessonCap:'До урока', secRead:'Чтение', secFeel:'Отклик', paper:'Фон страницы', view:'Вид и размер шрифта', viewLines:'Как в мусхафе', viewFlow:'Крупный текст', fsize:'Размер шрифта', sepia:'Бумага', night:'Ночь', sound:'Звук нажатия', haptic:'Вибрация', awake:'Не гасить экран',
  backup:'Резервная копия', export:'Экспорт', import:'Импорт', exported:'Файл сохранён', imported:'Данные загружены', badFile:'Неверный файл',
  reset:'Стереть все данные', resetQ:'Стереть всё без возможности восстановления?',
  welcome:'Добро пожаловать', welcomeSub:'Трекер чтения для уроков Корана',
  whichPage:'Страница, которую читаешь на этой неделе (часть A)', start:'Начать',
  tapHint:'Нажми на слово, чтобы отметить ошибку',
  credits:'Шрифт KFGQPC Uthmanic Hafs · данные Quran.com API', pageLoading:'Загрузка…',
  weeksOn:'вовремя', late:'не успел'
},
ky: {
  tabs:['Окуу','Апта','Мусхаф','Каталар','Дагы'],
  days:['Жк','Дш','Шш','Шр','Бш','Жм','Иш'],
  page:'Бет', juz:'Жуз', surah:'Сүрө',
  today:'Бүгүн', done:'Даяр', undo:'Артка',
  toLesson:'сабакка чейин', lesson:'Сабак', overdue:'мөөнөтү өттү',
  d1:'күн', d2:'күн', d5:'күн', h:'саат', m:'мүн',
  onPlan:'пландагыдай', perDay:'күнүнө', todayGoal:'бүгүнкү максат', lastDay:'акыркы күн',
  ready:'Мааша Аллах! Бет даяр. Устазга көрсөт',
  week:'Апта', summary:'Жыйынтык', thisWeek:'Ушул апта', partA:'A бөлүгү', partB:'B бөлүгү',
  streak:'Удаа күн', total:'Бардык кайталоо', onTimeW:'Убагында аптасы',
  history:'Өткөн апталар', changePage:'Бетти өзгөртүү', activity:'Активдүүлүк',
  mushaf:'Мусхаф', goto:'Өтүү', gotoPage:'Беттин номери', surahs:'Сүрөлөр', juzs:'Жуздар', search:'Сүрөнү издөө',
  assignA:'Ушул аптанын A бөлүгү кылуу', assigned:'Дайындалды',
  errors:'Каталар', toTeacher:'Сабакка', fixed:'Оңдолду', noErr:'Белгиленген ката жок',
  noErrHint:'Катаны же устаздын эскертүүсүн жазуу үчүн мусхафтагы сөздү бас',
  markErr:'Ката деп белгилөө', note:'Эскертме же устаздын сөзү', save:'Сактоо', markFixed:'Оңдолду', unfix:'Кайтаруу', del:'Өчүрүү',
  more:'Дагы', help:'Кантип колдонуу керек', helpSub:'Сүрөттүү сторис · 2 мүнөт', language:'Тил', target:'Бир бетке кайталоо', lessonTime:'Сабактардын убактысы', lessonThu:'Бейшембидеги сабак', lessonSun:'Жекшембидеги сабак', thu:'Бейшемби', sun:'Жекшемби',
  startPage:'Ушул аптанын A бети', starts:'Башталышы', close:'Жабуу', remain:'Калды', toLessonCap:'Сабакка чейин', secRead:'Окуу', secFeel:'Сезим', paper:'Бет фону', view:'Көрүнүш жана шрифт', viewLines:'Мусхафтагыдай', viewFlow:'Чоң текст', fsize:'Шрифт өлчөмү', sepia:'Кагаз', night:'Түн', sound:'Басуу үнү', haptic:'Титирөө', awake:'Экранды өчүрбөө',
  backup:'Камдык көчүрмө', export:'Экспорт', import:'Импорт', exported:'Файл сакталды', imported:'Маалымат жүктөлдү', badFile:'Файл жараксыз',
  reset:'Бардык маалыматты өчүрүү', resetQ:'Баарын калыбына келтирбестен өчүрөсүзбү?',
  welcome:'Кош келиңиз', welcomeSub:'Куран сабактары үчүн окуу трекери',
  whichPage:'Ушул аптада окуган бет (A бөлүгү)', start:'Баштоо',
  tapHint:'Катаны белгилөө үчүн сөздү бас',
  credits:'KFGQPC Uthmanic Hafs шрифти · Quran.com API маалыматы', pageLoading:'Жүктөлүүдө…',
  weeksOn:'убагында', late:'үлгүргөн жок'
}};

/* ---------- state ---------- */
const def = () => ({lang:'ru',reps:30,lh:18,lm:0,th:21,tm:0,anchorKey:null,anchorPage:64,pw:{},events:[],marks:{},sound:false,haptic:true,awake:true,onboarded:false,mpage:64});
let S;
try { S = Object.assign(def(), JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { S = def(); }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} };
const tr = k => (T[S.lang] || T.ru)[k];

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const wrapP = p => ((p - 1) % 604 + 604) % 604 + 1;
const pad2 = n => String(n).padStart(2, '0');
const clampP = v => Math.max(1, Math.min(604, parseInt(v) || 1));
function sanitize() {
  const int = (v, lo, hi, d) => Number.isInteger(+v) && v !== null && v !== '' ? Math.max(lo, Math.min(hi, +v)) : d;
  S.events = (Array.isArray(S.events) ? S.events : []).filter(e => e && typeof e.t === 'number' && (e.g === 'A' || e.g === 'B') && /^\d{4}-\d\d-\d\d$/.test(e.w));
  if (!S.marks || typeof S.marks !== 'object') S.marks = {};
  Object.keys(S.marks).forEach(k => { const m = S.marks[k]; if (!m || !/^\d+:\d+:\d+$/.test(k) || !M.pages[m.p]) delete S.marks[k]; });
  if (!S.pw || typeof S.pw !== 'object') S.pw = {};
  Object.keys(S.pw).forEach(k => { const v = S.pw[k]; if (!v || !/^\d{4}-\d\d-\d\d$/.test(k)) delete S.pw[k]; else S.pw[k] = { a: clampP(v.a), b: clampP(v.b) }; });
  S.reps = int(S.reps, 1, 200, 30); S.lh = int(S.lh, 0, 23, 18); S.lm = int(S.lm, 0, 59, 0); S.th = int(S.th, 0, 23, 21); S.tm = int(S.tm, 0, 59, 0);
  S.anchorPage = clampP(S.anchorPage); S.mpage = clampP(S.mpage);
  if (S.lang !== 'ky') S.lang = 'ru';
  if (!S.gseen || typeof S.gseen !== 'object') S.gseen = {};
  if (!/^\d{4}-\d\d-\d\d$/.test(S.anchorKey || '')) { const ks = Object.keys(S.pw).sort(); S.anchorKey = ks.length ? ks[ks.length - 1] : null; if (S.anchorKey) S.anchorPage = S.pw[S.anchorKey].a; }
}
sanitize();
const surahOfPage = p => { let s = 0; for (let i = 0; i < 114; i++) { if (M.surahs[i][2] <= p) s = i; else break; } return s; };
const pageSurahs = p => {
  const set = []; const pg = M.pages[p];
  pg.l.forEach(l => { if (l[0] === 'w') l[1].forEach(w => { const s = +w[1].split(':')[0]; if (!set.includes(s)) set.push(s); }); else if (l[0] === 'h' && !set.includes(l[1])) set.push(l[1]); });
  return set;
};
const sName = s => M.surahs[s - 1][1];
const juzOf = p => { let j = 1; for (let i = 0; i < 30; i++) if (JUZ[i] <= p) j = i + 1; return j; };
const pageTitle = p => { const ss = pageSurahs(p); return sName(ss[0]) + (ss.length > 1 ? ' – ' + sName(ss[ss.length - 1]) : ''); };
const plural = (n) => { if (S.lang !== 'ru') return tr('d1'); const a = n % 10, b = n % 100; if (a === 1 && b !== 11) return tr('d1'); if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return tr('d2'); return tr('d5'); };

/* ---------- week math ---------- */
const keyOf = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const dateOf = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const at = (k, off) => { const d = addDays(dateOf(k), off); if (off === 4) d.setHours(S.th, S.tm, 0, 0); else d.setHours(S.lh, S.lm, 0, 0); return d.getTime(); };
const setTime = (v, hk, mk) => { const [h, m] = String(v || '').split(':').map(Number); if (Number.isInteger(h)) { S[hk] = h; S[mk] = m || 0; } };
function weekKeyAt(ms) {
  const n = new Date(ms); const sun = new Date(n.getFullYear(), n.getMonth(), n.getDate() - n.getDay());
  const k = keyOf(sun);
  return ms < at(k, 0) ? keyOf(addDays(sun, -7)) : k;
}
const weeksBetween = (k1, k2) => Math.round((dateOf(k2) - dateOf(k1)) / (7 * DAY));
function pagesFor(k) {
  if (S.pw[k]) return S.pw[k];
  const base = S.anchorPage + 2 * weeksBetween(S.anchorKey || k, k);
  const r = { a: wrapP(base), b: wrapP(base + 1) };
  if (k <= weekKeyAt(Date.now())) { S.pw[k] = r; save(); }
  return r;
}
const segBounds = (k, seg) => seg === 'A' ? { from: at(k, 0), to: at(k, 4) } : { from: at(k, 4), to: at(k, 7) };
const count = (k, seg) => { let c = 0; for (const e of S.events) if (e.w === k && e.g === seg) c++; return c; };
const autoSeg = (k) => Date.now() < at(k, 4) ? 'A' : 'B';
let manualSeg = null, renderedKey = '';

function fmtLeft(ms) {
  if (ms <= 0) return tr('overdue');
  const dd = Math.floor(ms / DAY); const hh = Math.floor(ms % DAY / 3600000); const mm = Math.floor(ms % 3600000 / 60000);
  if (dd >= 1) return `${dd} ${plural(dd)}` + (dd < 3 && hh ? ` ${hh} ${tr('h')}` : '');
  if (hh >= 1) return `${hh} ${tr('h')} ${mm} ${tr('m')}`;
  return `${mm} ${tr('m')}`;
}
function pace(k, seg) {
  const now = Date.now(); const { from, to } = segBounds(k, seg);
  const c = count(k, seg); const rem = Math.max(0, S.reps - c);
  const t0 = new Date(); t0.setHours(0, 0, 0, 0);
  const dl = new Date(to); dl.setHours(0, 0, 0, 0);
  const f0 = new Date(from); f0.setHours(0, 0, 0, 0);
  const first = Math.max(t0.getTime(), f0.getTime());
  const daysLeft = now > to ? 0 : Math.round((dl.getTime() - first) / DAY) + 1;
  const before = S.events.filter(e => e.w === k && e.g === seg && e.t < t0.getTime()).length;
  const doneToday = c - before;
  const target = daysLeft > 0 ? Math.ceil(Math.max(0, S.reps - before) / daysLeft) : rem;
  return { c, rem, daysLeft, doneToday, target, left: to - now, to, from, started: now >= from || c > 0 };
}
const hm = ms => { const d = new Date(ms); return `${tr('days')[d.getDay()]} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
function paceChip(k, seg, brief) {
  const p = pace(k, seg);
  if (p.rem === 0) return `<span class="chip ok">✓ ${tr('done')}</span>`;
  if (!p.started) return `<span class="chip">${tr('starts')} ${hm(p.from)}</span>`;
  let cls = 'warn', txt;
  if (p.daysLeft === 0) { cls = 'bad'; txt = tr('overdue'); }
  else if (p.doneToday >= p.target) { cls = 'ok'; txt = brief ? '✓ ' + tr('onPlan') : `${tr('onPlan')} · ${tr('today')} ${p.doneToday}/${p.target}`; }
  else { if (brief && p.daysLeft !== 1) return ''; txt = brief ? tr('lastDay') : `${tr('today')} ${p.doneToday}/${p.target}`; if (!brief && p.daysLeft === 1) txt += ' · ' + tr('lastDay'); if (p.daysLeft === 1) cls = 'bad'; }
  return `<span class="chip ${cls}">${txt}</span>`;
}
const dlText = (k, seg) => `${tr('lesson')} ${hm(segBounds(k, seg).to)}`;

/* ---------- feedback ---------- */
let hapEl;
function haptic(strong) {
  if (!S.haptic) return;
  try { if (navigator.vibrate) navigator.vibrate(strong ? [18, 40, 18] : 12); } catch (e) {}
  try {
    if (!hapEl) { hapEl = document.createElement('label'); hapEl.style.cssText = 'position:fixed;left:-99px;top:-99px;opacity:0;pointer-events:none'; hapEl.innerHTML = '<input type="checkbox" switch>'; document.body.appendChild(hapEl); }
    hapEl.click();
  } catch (e) {}
}
let actx;
function tick(high) {
  if (!S.sound) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume();
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = 'sine'; o.frequency.value = high ? 880 : 520;
    g.gain.setValueAtTime(.0001, actx.currentTime); g.gain.exponentialRampToValueAtTime(.12, actx.currentTime + .005); g.gain.exponentialRampToValueAtTime(.0001, actx.currentTime + .09);
    o.connect(g).connect(actx.destination); o.start(); o.stop(actx.currentTime + .1);
  } catch (e) {}
}
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600); }
let wl;
async function wake(on) {
  try {
    if (on && S.awake && 'wakeLock' in navigator && !wl) { wl = await navigator.wakeLock.request('screen'); wl.addEventListener('release', () => { wl = null; }); }
    else if (!on && wl) { await wl.release(); wl = null; }
  } catch (e) {}
}
const reading = () => tab === 'read' || tab === 'mushaf';
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && reading()) wake(true); });

/* ---------- sheet ---------- */
let sheetOnClose = null;
function openSheet(html, mount, onClose) {
  const sh = $('#sheet'); $('.body', sh).innerHTML = html; sh.hidden = false; $('.body', sh).scrollTop = 0;
  sheetOnClose = onClose || null;
  if (mount) mount($('.body', sh));
}
function closeSheet(dismissed) {
  const f = sheetOnClose; sheetOnClose = null;
  if (dismissed === true && f) f();
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  $('#sheet').hidden = true; $('#sheet .body').innerHTML = '';
}
$('#sheet .backdrop').addEventListener('click', () => closeSheet(true));
$('#sheet .x').addEventListener('click', () => closeSheet(true));
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#sheet').hidden) closeSheet(true); });
(() => {
  const panel = $('#sheet .panel'); let y0 = null, dy = 0;
  panel.addEventListener('touchstart', e => { const b = $('#sheet .body'); dy = 0; y0 = e.target.closest('input,textarea') || (b.contains(e.target) && b.scrollTop > 0) ? null : e.touches[0].clientY; }, { passive: true });
  panel.addEventListener('touchmove', e => { if (y0 === null) return; dy = e.touches[0].clientY - y0; panel.style.transition = 'none'; panel.style.transform = dy > 0 ? `translateY(${dy}px)` : ''; }, { passive: true });
  const end = () => {
    if (y0 === null) return; y0 = null; panel.style.transition = 'transform .2s ease-out';
    if (dy > 90) { panel.style.transform = 'translateY(100%)'; setTimeout(() => { closeSheet(true); panel.style.transform = ''; panel.style.transition = ''; }, 190); }
    else { panel.style.transform = ''; setTimeout(() => { panel.style.transition = ''; }, 210); }
    dy = 0;
  };
  panel.addEventListener('touchend', end); panel.addEventListener('touchcancel', end);
})();
if (window.visualViewport) {
  const vv = window.visualViewport;
  const kb = () => document.documentElement.style.setProperty('--kb', Math.max(0, window.innerHeight - vv.height - vv.offsetTop) + 'px');
  vv.addEventListener('resize', kb); vv.addEventListener('scroll', kb);
}

/* ---------- icons ---------- */
const IC = {
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  read: '<svg viewBox="0 0 24 24"><path d="M4 5.5C4 4.7 4.7 4 5.5 4H11v15H5.5A1.5 1.5 0 0 0 4 20.5z"/><path d="M20 5.5c0-.8-.7-1.5-1.5-1.5H13v15h5.5c.8 0 1.5.7 1.5 1.5z"/></svg>',
  week: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
  mushaf: '<svg viewBox="0 0 24 24"><path d="M12 3l2.4 4.9 5.4.8-3.9 3.8.9 5.4L12 15.4 7.2 18l.9-5.4L4.2 8.7l5.4-.8z"/></svg>',
  errors: '<svg viewBox="0 0 24 24"><path d="M12 3.5l9 16H3z"/><path d="M12 10v4.5M12 17.2v.1"/></svg>',
  more: '<svg viewBox="0 0 24 24"><circle cx="5.5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18.5" cy="12" r="1.3"/></svg>',
  undo: '<svg viewBox="0 0 24 24"><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg>',
  l: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
  r: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>',
  ok: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>'
};

/* ---------- mushaf rendering ---------- */
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function wordHtml(w, hl) {
  if (w[1].endsWith(':0')) return `<span class="ae">${w[0]}</span>`;
  const m = S.marks[w[1]]; const cl = 'wd' + (m ? (m.ok ? ' mk ok' : ' mk') : '') + (hl === w[1] ? ' hl' : '');
  return `<span class="${cl}" data-k="${w[1]}">${w[0]}</span>`;
}
function buildPage(p, hl) {
  const pg = M.pages[p]; const d = document.createElement('div'); const flow = S.view === 'flow';
  const fat = p <= 2 && !flow;
  d.className = 'mp' + (p <= 2 ? ' short' : '') + (fat ? ' fat' : '') + (S.paper === 'night' ? ' night' : '') + (flow ? ' flow' : ''); d.dir = 'rtl'; d.dataset.p = p;
  if (flow) d.style.setProperty('--ffs', (S.flowFs || 32) + 'px');
  let h = '', hd = '', para = [];
  const flush = () => { if (para.length) { h += `<p class="fl">${para.join(' ')}</p>`; para = []; } };
  for (const l of pg.l) {
    if (l[0] === 'h') { flush(); const x = `<div class="ln h"><div class="hd">سُورَةُ ${esc(M.surahs[l[1] - 1][0])}</div></div>`; if (fat) hd += x; else h += x; }
    else if (l[0] === 'b') { flush(); h += `<div class="ln b"><span class="bsmg" role="img" aria-label="${esc(M.bsm)}">﷽</span></div>`; }
    else if (flow) l[1].forEach(w => para.push(wordHtml(w, hl)));
    else h += '<div class="ln w">' + l[1].map(w => wordHtml(w, hl)).join('') + '</div>';
  }
  flush();
  if (fat) h = `<div class="orn">${hd}<div class="med"><div class="medin">${h}</div></div></div>`;
  d.innerHTML = `<div class="rh"><span>${tr('juz')} ${juzOf(p)}</span><span>${esc(pageTitle(p))}</span></div>` + h + `<div class="pn">${p.toLocaleString('ar-EG')}</div>`;
  return d;
}
function fitFramed(d) {
  const med = $('.med', d); if (!med) return; const D = med.clientWidth; if (D <= 0) return;
  const lines = $$('.med .ln', d); const n = lines.length, R = D / 2 - 9, K = 1.7;
  d.style.setProperty('--fs', '20px');
  const nat = lines.map(l => { l.style.transform = 'none'; l.style.width = 'max-content'; const w = l.offsetWidth; l.style.width = ''; return w; });
  const room = (i, f) => { const lh = f * K, y = Math.abs(i - (n - 1) / 2) * lh + lh * 0.28; return y >= R ? 0 : 2 * Math.sqrt(R * R - y * y) - 10; };
  let fs = Math.min(0.86 * D / (n * K), D / 337 * 27);
  for (let t = 0; t < 60 && lines.some((_, i) => nat[i] * fs / 20 * 0.88 > room(i, fs)); t++) fs *= 0.98;
  d.style.setProperty('--fs', fs + 'px'); d.style.setProperty('--lh', (fs * K) + 'px');
  lines.forEach((l, i) => { const w = nat[i] * fs / 20, r = room(i, fs); l.style.transform = w > r ? `scaleX(${r / w})` : 'none'; });
}
function fitPage(d) {
  if (d.classList.contains('flow')) return;
  if (d.classList.contains('fat')) return fitFramed(d);
  const cs = getComputedStyle(d);
  const W = d.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); if (W <= 0) return;
  const lines = $$('.ln.w', d); if (!lines.length) return;
  d.style.setProperty('--fs', '20px');
  const nat = lines.map(l => { l.style.transform = 'none'; l.style.width = 'max-content'; const w = l.offsetWidth; l.style.width = ''; return w; });
  const srt = [...nat].sort((x, y) => x - y); const p80 = srt[Math.floor(srt.length * 0.5)];
  const base = Math.min(W / 364 * 25, 20 * W / p80, 20 * W / srt[srt.length - 1] / 0.86);
  d.style.setProperty('--fs', base + 'px'); d.style.setProperty('--lh', (base * 1.86) + 'px');
  lines.forEach((l, i) => {
    const w0 = nat[i] * base / 20;
    const short = w0 < 0.6 * W;
    l.classList.toggle('c', short);
    if (short) { l.style.transform = 'none'; l.style.width = ''; return; }
    const sc = Math.max(0.86, Math.min(1.14, W / w0));
    l.style.width = (W / sc) + 'px'; l.style.transform = `scaleX(${sc})`;
  });
}
function mountPage(host, p, hl) {
  host.innerHTML = ''; const d = buildPage(p, hl); host.appendChild(d);
  const run = () => fitPage(d);
  run();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(run);
  d.addEventListener('click', e => { const w = e.target.closest('.wd'); if (w) wordSheet(w.dataset.k, p); });
  return d;
}
window.addEventListener('resize', () => $$('.mp').forEach(fitPage));

/* ---------- view sheet ---------- */
function viewSheet() {
  const body = () => `<h1 style="font-size:22px;margin:4px 0 14px">${tr('view')}</h1>
    <div class="seg"><button data-v="lines" class="${S.view !== 'flow' ? 'on' : ''}">${tr('viewLines')}</button><button data-v="flow" class="${S.view === 'flow' ? 'on' : ''}">${tr('viewFlow')}</button></div>
    <div class="row" style="margin-top:18px;opacity:${S.view === 'flow' ? 1 : .35}"><span class="sp">${tr('fsize')}</span><div class="step"><button data-d="-2">A−</button><b>${S.flowFs || 32}</b><button data-d="2">A+</button></div></div>`;
  const mount = b => {
    $$('[data-v]', b).forEach(x => x.onclick = () => { S.view = x.dataset.v; save(); render(); b.innerHTML = body(); mount(b); });
    $$('[data-d]', b).forEach(x => x.onclick = () => { if (S.view !== 'flow') return; S.flowFs = Math.max(22, Math.min(56, (S.flowFs || 32) + +x.dataset.d)); save(); render(); b.innerHTML = body(); mount(b); });
  };
  openSheet(body(), mount);
}

/* ---------- word / mark sheet ---------- */
function findWord(k, p) { for (const l of M.pages[p].l) if (l[0] === 'w') for (const w of l[1]) if (w[1] === k) return w[0]; return ''; }
function wordSheet(k, p) {
  const [s, a] = k.split(':').map(Number); const m = S.marks[k]; const word = findWord(k, p);
  openSheet(`
    <div class="wordbig">${esc(word)}</div>
    <div class="sub" style="text-align:center;margin-bottom:14px">${sName(s)} · ${s}:${a} · ${tr('page')} ${p}</div>
    <textarea class="in" id="nt" rows="2" placeholder="${tr('note')}">${m ? esc(m.note || '') : ''}</textarea>
    <div style="height:12px"></div>
    ${m ? `<div class="row"><button class="btn sp" id="fx">${m.ok ? tr('unfix') : '✓ ' + tr('markFixed')}</button><button class="btn dng" id="dl">${tr('del')}</button></div><div style="height:10px"></div><button class="btn pri" style="width:100%" id="sv">${tr('save')}</button>`
        : `<button class="btn pri" style="width:100%" id="mk">${tr('markErr')}</button>`}
  `, b => {
    const nt = () => $('#nt', b).value.trim();
    const done = () => { closeSheet(); refreshPages(); updateBadge(); };
    if (m) {
      $('#fx', b).onclick = () => { m.ok = !m.ok; m.note = nt(); save(); haptic(); done(); };
      $('#dl', b).onclick = () => { delete S.marks[k]; save(); done(); };
      $('#sv', b).onclick = () => { m.note = nt(); save(); done(); };
    } else {
      $('#mk', b).onclick = () => { S.marks[k] = { p, w: word, note: nt(), ok: false, t: Date.now() }; save(); haptic(true); done(); };
    }
  }, () => { const el = $('#nt'); if (m && el && el.value.trim() !== (m.note || '')) { m.note = el.value.trim(); save(); } });
}
function refreshPages() { if (tab === 'errors') render(); else $$('.mp').forEach(d => { const host = d.parentElement; const hl = d.dataset.hl; mountPage(host, +d.dataset.p, hl); }); }
const openErrors = () => Object.values(S.marks).filter(m => !m.ok).length;
function updateBadge() { const n = openErrors(); const b = $('#tabs .bdg'); if (b) { b.textContent = n; b.style.display = n ? 'flex' : 'none'; } }

/* ---------- ring ---------- */
const ring = (f, color, size, sw) => { const r = 46, C = 2 * Math.PI * r; return `<svg viewBox="0 0 100 100" ${size ? `width="${size}" height="${size}"` : ''}><circle cx="50" cy="50" r="${r}" fill="none" stroke="#1d1d21" stroke-width="${sw}"/><circle cx="50" cy="50" r="${r}" fill="none" stroke-width="${sw}" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - Math.min(1, f))}" style="stroke:${color};transition:stroke-dashoffset .35s cubic-bezier(.2,.9,.3,1),stroke .3s"/></svg>`; };
const segColor = (seg, done) => done ? 'var(--ok)' : seg === 'A' ? 'var(--gold)' : 'var(--teal)';

/* ---------- tabs ---------- */
let tab = 'read', inT = 0;
const TABS = ['read', 'week', 'mushaf', 'errors', 'more'];
function renderTabs() {
  $('#tabs').innerHTML = TABS.map((t, i) => `<button data-t="${t}" class="${t === tab ? 'on' : ''}">${IC[t]}<span>${tr('tabs')[i]}</span>${t === 'errors' ? '<i class="bdg"></i>' : ''}</button>`).join('');
  $$('#tabs button').forEach(b => b.onclick = () => go(b.dataset.t));
  updateBadge();
}
function go(t) { if (t === tab) { $('#main').scrollTo({ top: 0, behavior: 'smooth' }); return; } tab = t; const mn = $('#main'); mn.scrollTop = 0; mn.classList.remove('in'); void mn.offsetWidth; mn.classList.add('in'); clearTimeout(inT); inT = setTimeout(() => mn.classList.remove('in'), 400); renderTabs(); render(); }
function render() {
  const dock = $('#dock'); if (dock && tab !== 'read') { dock.remove(); $('#dockfade')?.remove(); }
  wake(reading());
  ({ read: vRead, week: vWeek, mushaf: vMushaf, errors: vErrors, more: vMore })[tab]();
}

/* ---------- READ ---------- */
function curSeg() { return manualSeg || autoSeg(weekKeyAt(Date.now())); }
function vRead() {
  const k = weekKeyAt(Date.now()); const rk = k + autoSeg(k); if (renderedKey && renderedKey !== rk) manualSeg = null; renderedKey = rk;
  const pg = pagesFor(k); const seg = curSeg(); const p = seg === 'A' ? pg.a : pg.b;
  const main = $('#main');
  const segBtn = (g, pp) => { const c = count(k, g); return `<button class="sg ${g} ${seg === g ? 'on' : ''} ${c >= S.reps ? 'done' : ''}" data-g="${g}"><div class="l">${g}</div><div class="t"><b>${tr('page')} ${pp}</b><span>${c}/${S.reps}</span><em>${hm(segBounds(k, g).to)}</em></div><div class="pbar"><i style="width:${Math.min(100, c / S.reps * 100)}%"></i></div></button>`; };
  main.innerHTML = `
    <div class="top"><div class="segs">${segBtn('A', pg.a)}${segBtn('B', pg.b)}</div>
      <div class="paceRow"><div class="pace" id="pace"></div><button class="aa" id="aa" aria-label="${tr('view')}">Aa</button></div></div>
    <div id="pghost" style="padding-bottom:170px"></div>`;
  $$('.sg', main).forEach(b => b.onclick = () => { manualSeg = b.dataset.g; vRead(); main.scrollTop = 0; });
  mountPage($('#pghost'), p);
  $('#aa').onclick = viewSheet;
  ensureDock();
  updateDock();
  if (!S.hintSeen) { S.hintSeen = true; save(); setTimeout(() => toast(tr('tapHint')), 700); }
}
function ensureDock() {
  if ($('#dock')) return;
  const d = document.createElement('div'); d.id = 'dock';
  d.innerHTML = `<div class="side"><button class="undo" id="undo" aria-label="undo">${IC.undo}</button></div>
    <button id="plus" aria-label="+1"><span class="rgh"></span><div class="in"><div class="n">0</div><div class="of"></div></div></button>
    <div class="side r"><span id="dl1"></span><b id="dl2"></b><span id="dl3"></span></div>`;
  const fd = document.createElement('div'); fd.id = 'dockfade'; document.body.appendChild(fd);
  document.body.appendChild(d);
  $('#plus').addEventListener('click', addRep);
  $('#undo').addEventListener('click', undoRep);
}
function updateDock(popIt) {
  const k = weekKeyAt(Date.now()); const seg = curSeg(); const c = count(k, seg); const f = c / S.reps; const done = c >= S.reps;
  const pl = $('#plus'); if (!pl) return;
  pl.className = seg + (done ? ' done' : '');
  let rg = $('svg.rg', pl); const html = ring(f, segColor(seg, done), 0, 6);
  if (!rg) { const w = document.createElement('div'); w.innerHTML = html; rg = w.firstChild; rg.classList.add('rg'); pl.prepend(rg); $('.rgh', pl)?.remove(); }
  else { const c2 = $$('circle', rg)[1]; const r = 46, C = 2 * Math.PI * r; c2.setAttribute('stroke-dashoffset', C * (1 - Math.min(1, f))); c2.style.stroke = segColor(seg, done); }
  $('.n', pl).textContent = c; $('.of', pl).textContent = done ? '✓' : '/ ' + S.reps;
  $('#undo').classList.toggle('off', c === 0);
  if (popIt) { pl.classList.remove('pop'); void pl.offsetWidth; pl.classList.add('pop'); }
  const p = pace(k, seg);
  const t0 = new Date(); t0.setHours(0, 0, 0, 0); const todayAll = S.events.filter(e => e.t >= t0.getTime()).length;
  const goal = p.started && p.rem > 0 && p.daysLeft > 0;
  $('#dl1').textContent = tr('today'); $('#dl2').innerHTML = goal ? `${p.doneToday}<i>/${p.target}</i>` : todayAll; $('#dl3').textContent = p.rem ? `${tr('remain')} ${p.rem}` : '✓ ' + tr('done');
  const pc = $('#pace'); if (pc) pc.innerHTML = `${paceChip(k, seg, true)}${p.rem && p.left > 0 ? `<span class="lt">${IC.clock}${tr('toLessonCap')}: ${fmtLeft(p.left)}</span>` : ''}`;
  const g = $(`.sg.${seg} .t span`); if (g) g.textContent = `${c}/${S.reps}`;
  $$('.sg').forEach(b => { const cc = count(k, b.dataset.g); b.classList.toggle('done', cc >= S.reps); const pb = $('.pbar i', b); if (pb) pb.style.width = Math.min(100, cc / S.reps * 100) + '%'; const sp = $('.t span', b); if (sp) sp.textContent = `${count(k, b.dataset.g)}/${S.reps}`; });
}
let lastTap = 0;
function addRep() {
  const nowT = Date.now(); if (nowT - lastTap < 300) return; lastTap = nowT;
  const k = weekKeyAt(Date.now()); const seg = curSeg(); const before = count(k, seg);
  S.events.push({ t: Date.now(), g: seg, w: k }); save();
  const hit = before + 1 === S.reps;
  haptic(hit); tick(hit); updateDock(true);
  const pl0 = $('#plus'); pl0.classList.remove('tap'); void pl0.offsetWidth; pl0.classList.add('tap');
  const mn = $('#main'), host = $('#pghost'); if (host && mn.scrollTop > host.offsetTop) mn.scrollTo({ top: host.offsetTop - 6, behavior: 'smooth' });
  if (hit) { const pl = $('#plus'); pl.classList.add('glow'); setTimeout(() => pl && pl.classList.remove('glow'), 1700); toast(tr('ready')); }
}
function undoRep() {
  const k = weekKeyAt(Date.now()); const seg = curSeg();
  for (let i = S.events.length - 1; i >= 0; i--) if (S.events[i].w === k && S.events[i].g === seg) { S.events.splice(i, 1); save(); haptic(); break; }
  updateDock();
}

/* ---------- WEEK ---------- */
function weekStats() {
  const days = [...new Set(S.events.map(e => keyOf(new Date(e.t))))].sort();
  let streak = 0; let d = new Date(); d.setHours(0, 0, 0, 0);
  if (!days.includes(keyOf(d))) d = addDays(d, -1);
  while (days.includes(keyOf(d))) { streak++; d = addDays(d, -1); }
  const weeks = {};
  S.events.forEach(e => { const w = weeks[e.w] = weeks[e.w] || { A: 0, B: 0, Aon: 0, Bon: 0 }; w[e.g]++; if (e.t <= segBounds(e.w, e.g).to) w[e.g + 'on']++; });
  return { streak, weeks, total: S.events.length };
}
function vWeek() {
  const k = weekKeyAt(Date.now()); const pg = pagesFor(k); const st = weekStats();
  const card = g => {
    const p = g === 'A' ? pg.a : pg.b; const c = count(k, g); const done = c >= S.reps; const pc = pace(k, g);
    return `<button class="card wcard ${g}" data-g="${g}"><div class="hero">
      <div class="ringbox s">${ring(c / S.reps, segColor(g, done), 0, 8)}<div class="c"><b>${c}</b><span>/ ${S.reps}</span></div></div>
      <div class="sp"><div class="part ${g}">${tr(g === 'A' ? 'partA' : 'partB').toUpperCase()}</div>
      <div class="big">${tr('page')} ${p}</div><div class="sub">${esc(pageTitle(p))}</div></div>
      <div style="align-self:flex-start">${paceChip(k, g)}</div></div>
      <div class="row sub dl"><span>${dlText(k, g)}</span><span class="go">${pc.rem ? fmtLeft(pc.left) : '✓'}${IC.r}</span></div></button>`;
  };
  const aSeg = autoSeg(k); const pcs = pace(k, aSeg); const totA = count(k, 'A'), totB = count(k, 'B');
  const todayK = keyOf(new Date());
  const tl = [0, 1, 2, 3, 4, 5, 6, 7].map(i => {
    const d0 = addDays(dateOf(k), i); const a0 = d0.getTime(); const b0 = addDays(d0, 1).getTime();
    const has = S.events.some(e => e.t >= a0 && e.t < b0); const isT = keyOf(d0) === todayK; const past = b0 <= Date.now() && !isT; const les = i === 4 || i === 7;
    return `<div class="tl ${isT ? 'now' : ''} ${past ? 'past' : ''} ${has ? 'has' : ''} ${les ? 'ls' : ''}"><i>${les ? IC.read : has ? IC.ok : ''}</i><small>${tr('days')[d0.getDay()]}</small></div>`;
  }).join('');
  const hero = `<div class="card hero2"><div class="row"><div class="sp"><div class="mu" style="font-size:12.5px;font-weight:600">${tr('toLessonCap')}</div>
      <div class="bigt">${pcs.rem || pcs.left > 0 ? fmtLeft(pcs.left) : '✓'}</div>
      <div class="sub" style="margin-top:2px">${dlText(k, aSeg)} · <span class="gold">${tr(aSeg === 'A' ? 'partA' : 'partB')}</span></div></div>
      <div class="ringbox">${ring((totA + totB) / (2 * S.reps), 'url(#gg)', 0, 8)}<div class="c"><b>${totA + totB}</b><span>/ ${2 * S.reps}</span></div></div></div>
    <div class="tls">${tl}</div></div>
    <svg width="0" height="0" style="position:absolute"><defs><linearGradient id="gg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ecd089"/><stop offset="1" stop-color="#b8904a"/></linearGradient></defs></svg>`;
  const bars = [0, 1, 2, 3, 4, 5, 6, 7].map(i => {
    const d0 = addDays(dateOf(k), i); const a = d0.getTime(); const b = addDays(d0, 1).getTime();
    const ev = S.events.filter(e => e.w === k && e.t >= a && e.t < b); return { i, A: ev.filter(e => e.g === 'A').length, B: ev.filter(e => e.g === 'B').length, today: keyOf(d0) === keyOf(new Date()), dow: d0.getDay() };
  });
  const mx = Math.max(10, ...bars.map(b => b.A + b.B));
  const past = Object.keys(st.weeks).filter(w => w < k).sort().reverse().slice(0, 8);
  const onTimeW = Object.keys(st.weeks).filter(w => w < k && st.weeks[w].Aon >= S.reps && st.weeks[w].Bon >= S.reps).length;
  $('#main').innerHTML = `<div class="pad">
    <div class="head"><div class="sp"><h1>${tr('thisWeek')}</h1><div class="sub">${tr('days')[0]} ${dateOf(k).getDate()}.${pad2(dateOf(k).getMonth() + 1)} → ${tr('days')[0]} ${addDays(dateOf(k), 7).getDate()}.${pad2(addDays(dateOf(k), 7).getMonth() + 1)}</div></div>
      <button class="btn sm ghost" id="chp">${tr('changePage')}</button></div>
    <div style="height:16px"></div>${hero}<div style="height:12px"></div>${card('A')}${card('B')}
    <h2>${tr('activity')}</h2>
    <div class="card"><div class="bars">${bars.map(b => `<div class="bar ${b.today ? 'today' : ''}"><em>${b.A + b.B || ''}</em><div class="col" style="height:${Math.max(4, (b.A + b.B) / mx * 100)}%"><i class="a" style="height:${b.A + b.B ? b.A / (b.A + b.B) * 100 : 0}%"></i><i class="b" style="height:${b.A + b.B ? b.B / (b.A + b.B) * 100 : 0}%"></i></div><small>${tr('days')[b.dow]}</small></div>`).join('')}</div></div>
    <h2>${tr('summary')}</h2>
    <div class="stats"><div class="stat"><b class="gold">${st.streak}</b><span>${tr('streak')}</span></div><div class="stat"><b>${st.total}</b><span>${tr('total')}</span></div><div class="stat"><b class="ok">${onTimeW}</b><span>${tr('onTimeW')}</span></div></div>
    ${past.length ? `<h2>${tr('history')}</h2><div class="card" style="padding:4px 16px">${past.map(w => {
      const pp = pagesFor(w); const x = st.weeks[w]; const ok = x.Aon >= S.reps && x.Bon >= S.reps;
      return `<div class="hist"><div class="sp"><div class="pp"><b>${pp.a}</b> · <b>${pp.b}</b></div><div class="sub" style="font-size:12.5px">${w.slice(8)}.${w.slice(5, 7)} · A ${x.A}/${S.reps} · B ${x.B}/${S.reps}</div></div><span class="chip ${ok ? 'ok' : 'warn'}">${ok ? '✓ ' + tr('weeksOn') : tr('late')}</span></div>`;
    }).join('')}</div>` : ''}
  </div>`;
  $('#chp').onclick = () => assignSheet(k, pg.a);
  $$('.wcard').forEach(c => c.onclick = () => { manualSeg = c.dataset.g; go('read'); });
}
function assignSheet(k, cur) {
  openSheet(`<h1 style="font-size:22px;margin:4px 0 14px">${tr('startPage')}</h1>
    <input class="in" id="ap" type="number" inputmode="numeric" min="1" max="604" value="${cur}">
    <div style="height:14px"></div><button class="btn pri" id="ok" style="width:100%">${tr('save')}</button>`, b => {
    $('#ok', b).onclick = () => { setWeekPage(k, clampP($('#ap', b).value)); closeSheet(); render(); };
  });
}
function setWeekPage(k, a) { S.pw[k] = { a: wrapP(a), b: wrapP(a + 1) }; S.anchorKey = k; S.anchorPage = wrapP(a); S.onboarded = true; Object.keys(S.pw).forEach(w => { if (w > k) delete S.pw[w]; }); save(); }

/* ---------- MUSHAF ---------- */
let mHL = null, turn = 0;
function vMushaf() {
  const p = S.mpage || 1; const ss = pageSurahs(p);
  $('#main').innerHTML = `
    <div class="nav"><button class="arrow" id="nx" aria-label="next">${IC.l}</button>
      <button class="mid" id="gt"><b>${tr('page')} ${p} / 604</b><span>${esc(pageTitle(p))} · ${tr('juz')} ${juzOf(p)}</span></button>
      <button class="arrow" id="pv" aria-label="prev">${IC.r}</button><button class="arrow aa" id="aa" aria-label="${tr('view')}">Aa</button></div>
    <div id="pghost" style="padding-bottom:40px"></div>`;
  const host = $('#pghost'); const d = mountPage(host, p, mHL); if (mHL) d.dataset.hl = mHL;
  mHL = null;
  if (turn) { d.classList.add(turn > 0 ? 'tn' : 'tp'); turn = 0; }
  const setP = n => { turn = n === p + 1 ? 1 : n === p - 1 ? -1 : 0; S.mpage = wrapP(n); save(); $('#main').scrollTop = 0; vMushaf(); };
  $('#nx').onclick = () => setP(p + 1); $('#pv').onclick = () => setP(p - 1);
  $('#gt').onclick = () => gotoSheet(p, setP);
  $('#aa').onclick = viewSheet;
  let x0 = 0, y0 = 0;
  host.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
  host.addEventListener('touchend', e => { const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 2) setP(p + (dx > 0 ? 1 : -1)); }, { passive: true });
}
function gotoSheet(p, setP) {
  openSheet(`
    <div class="row"><input class="in" id="gp" type="number" inputmode="numeric" min="1" max="604" placeholder="${tr('gotoPage')}" value=""><button class="btn pri" id="gb" style="flex:none">${tr('goto')}</button></div>
    <div class="row" style="margin-top:12px"><button class="btn sm sp" id="asg">${tr('assignA')}</button></div>
    <h2 style="margin-top:20px">${tr('juzs')}</h2><div class="grid j">${JUZ.map((pp, i) => `<button class="jb ${juzOf(p) === i + 1 ? 'on' : ''}" data-p="${pp}">${i + 1}</button>`).join('')}</div>
    <h2>${tr('surahs')}</h2><input class="in" id="q" placeholder="${tr('search')}" style="margin-bottom:10px">
    <div class="grid" id="sl"></div>`, b => {
    const go2 = n => { closeSheet(); setP(n); };
    $('#gb', b).onclick = () => { const v = $('#gp', b).value; if (v !== '') go2(clampP(v)); };
    $('#gp', b).addEventListener('keydown', e => { if (e.key === 'Enter') $('#gb', b).click(); });
    $('#asg', b).onclick = () => { setWeekPage(weekKeyAt(Date.now()), p); closeSheet(); toast(`${tr('assigned')}: ${tr('page')} ${p}`); };
    $$('.jb', b).forEach(x => x.onclick = () => go2(+x.dataset.p));
    const list = () => { const q = $('#q', b).value.trim().toLowerCase(); $('#sl', b).innerHTML = M.surahs.map((s, i) => ({ s, i })).filter(({ s, i }) => !q || s[1].toLowerCase().includes(q) || String(i + 1) === q || s[0].includes(q)).map(({ s, i }) => `<button class="sr" data-p="${s[2]}"><i>${i + 1}</i><span class="n">${esc(s[1])}</span><span class="a">${s[0]}</span></button>`).join(''); $$('.sr', b).forEach(x => x.onclick = () => go2(+x.dataset.p)); };
    $('#q', b).oninput = list; list();
  });
}

/* ---------- ERRORS ---------- */
let errFilter = 'open';
function vErrors() {
  const all = Object.entries(S.marks).map(([k, m]) => ({ k, ...m })).sort((a, b) => a.p - b.p || a.k.localeCompare(b.k, undefined, { numeric: true }));
  const list = all.filter(m => errFilter === 'open' ? !m.ok : m.ok);
  $('#main').innerHTML = `<div class="pad"><h1>${tr('errors')}</h1>
    <div style="height:12px"></div>
    <div class="seg"><button data-f="open" class="${errFilter === 'open' ? 'on' : ''}">${tr('toTeacher')} · ${all.filter(m => !m.ok).length}</button><button data-f="ok" class="${errFilter === 'ok' ? 'on' : ''}">${tr('fixed')} · ${all.filter(m => m.ok).length}</button></div>
    <div style="height:16px"></div>
    ${list.length ? list.map(m => { const [s, a] = m.k.split(':').map(Number); return `<div class="card err-item" data-k="${m.k}" data-p="${m.p}"><div class="ar">${esc(findWord(m.k, m.p) || m.w)}</div><div class="meta"><b>${tr('page')} ${m.p} · ${sName(s)} ${s}:${a}</b>${m.note ? `<div class="nt">${esc(m.note)}</div>` : ''}</div><button class="ib ${m.ok ? '' : 'ok'}" data-act="fx" aria-label="fix">${m.ok ? IC.back : IC.ok}</button></div>`; }).join('')
      : `<div class="empty"><div class="em">﷽</div><b>${tr('noErr')}</b><p>${tr('noErrHint')}</p></div>`}</div>`;
  $$('#main .seg button').forEach(b => b.onclick = () => { errFilter = b.dataset.f; vErrors(); });
  $$('.err-item').forEach(c => c.onclick = e => {
    const m = S.marks[c.dataset.k];
    if (e.target.closest('[data-act=fx]')) { m.ok = !m.ok; save(); haptic(); vErrors(); updateBadge(); return; }
    S.mpage = +c.dataset.p; mHL = c.dataset.k; save(); tab = 'mushaf'; renderTabs(); render();
  });
}

/* ---------- MORE ---------- */
function vMore() {
  const sw = (id, on) => `<button class="sw ${on ? 'on' : ''}" id="${id}"></button>`;
  const stp = (id, v) => `<div class="step"><button data-id="${id}" data-d="-1">−</button><b>${v}</b><button data-id="${id}" data-d="1">+</button></div>`;
  const k = weekKeyAt(Date.now());
  $('#main').innerHTML = `<div class="pad"><h1>${tr('more')}</h1><div style="height:14px"></div>
    <button class="card helpc" id="hp"><i>?</i><span class="sp"><b>${tr('help')}</b><small>${tr('helpSub')}</small></span>${IC.r}</button>
    <div class="set">
      <div class="it"><span class="sp">${tr('language')}</span><div class="seg" style="width:190px"><button data-l="ru" class="${S.lang === 'ru' ? 'on' : ''}">Русский</button><button data-l="ky" class="${S.lang === 'ky' ? 'on' : ''}">Кыргызча</button></div></div>
      <div class="it"><span class="sp">${tr('target')}</span>${stp('reps', S.reps)}</div>
      <div class="it"><span class="sp">${tr('lessonThu')}</span><input class="in" type="time" id="lt4" value="${pad2(S.th)}:${pad2(S.tm)}"></div>
      <div class="it"><span class="sp">${tr('lessonSun')}</span><input class="in" type="time" id="lt0" value="${pad2(S.lh)}:${pad2(S.lm)}"></div>
      <div class="it"><span class="sp">${tr('startPage')}</span><div class="step"><button data-id="sp" data-d="-1">−</button><input class="in" id="spi" type="number" inputmode="numeric" min="1" max="604" value="${pagesFor(k).a}" aria-label="${tr('startPage')}"><button data-id="sp" data-d="1">+</button></div></div>
    </div>
    <h2>${tr('secRead')}</h2>
    <div class="set">
      <div class="it"><span class="sp">${tr('view')}</span><button class="btn sm" id="vw">${S.view === 'flow' ? tr('viewFlow') + ' · ' + (S.flowFs || 32) : tr('viewLines')}</button></div>
      <div class="it"><span class="sp">${tr('paper')}</span><div class="seg" style="width:190px"><button data-pp="sepia" class="${S.paper !== 'night' ? 'on' : ''}">${tr('sepia')}</button><button data-pp="night" class="${S.paper === 'night' ? 'on' : ''}">${tr('night')}</button></div></div>
      <div class="it"><span class="sp">${tr('awake')}</span>${sw('s_a', S.awake)}</div>
    </div>
    <h2>${tr('secFeel')}</h2>
    <div class="set">
      <div class="it"><span class="sp">${tr('haptic')}</span>${sw('s_h', S.haptic)}</div>
      <div class="it"><span class="sp">${tr('sound')}</span>${sw('s_s', S.sound)}</div>
    </div>
    <h2>${tr('backup')}</h2>
    <div class="row"><button class="btn sp" id="ex">${tr('export')}</button><button class="btn sp" id="im">${tr('import')}</button><input type="file" id="fi" accept="application/json,.json" hidden></div>
    <div style="height:14px"></div><button class="btn dng" id="rs" style="width:100%">${tr('reset')}</button>
    <p class="sub" style="text-align:center;margin-top:26px;font-size:12px">${tr('credits')}</p></div>`;
  $$('[data-l]').forEach(b => b.onclick = () => { S.lang = b.dataset.l; document.documentElement.lang = S.lang; save(); renderTabs(); vMore(); });
  $('#vw').onclick = viewSheet;
  $('#hp').onclick = openGuide;
  $$('[data-pp]').forEach(b => b.onclick = () => { S.paper = b.dataset.pp; save(); vMore(); });
  $$('.step button').forEach(b => b.onclick = () => {
    const d = +b.dataset.d;
    if (b.dataset.id === 'reps') S.reps = Math.max(1, Math.min(200, S.reps + d));
    else { const cur = pagesFor(k).a; setWeekPage(k, cur + d); }
    save(); vMore();
  });
  const spi = $('#spi');
  spi.onfocus = () => spi.select();
  spi.onchange = () => { const v = parseInt(spi.value, 10); if (v >= 1 && v <= 604 && v !== pagesFor(k).a) { setWeekPage(k, v); const pg = pagesFor(k); toast(`A — ${pg.a} · B — ${pg.b}`); } spi.value = pagesFor(k).a; };
  spi.onkeydown = e => { if (e.key === 'Enter') spi.blur(); };
  $('#lt4').onchange = e => { setTime(e.target.value, 'th', 'tm'); save(); };
  $('#lt0').onchange = e => { setTime(e.target.value, 'lh', 'lm'); save(); };
  [['s_h', 'haptic'], ['s_s', 'sound'], ['s_a', 'awake']].forEach(([id, key]) => $('#' + id).onclick = e => { S[key] = !S[key]; e.currentTarget.classList.toggle('on', S[key]); save(); if (key === 'haptic' && S.haptic) haptic(); if (key === 'sound') tick(); });
  $('#ex').onclick = exportData;
  $('#im').onclick = () => $('#fi').click();
  $('#fi').onchange = importData;
  $('#rs').onclick = () => { if (confirm(tr('resetQ'))) { localStorage.removeItem(KEY); location.reload(); } };
}
async function exportData() {
  const json = JSON.stringify(S, null, 1); const name = `hifz-backup-${keyOf(new Date())}.json`;
  try {
    const f = new File([json], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f] }); toast(tr('exported')); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); toast(tr('exported'));
}
function importData(e) {
  const f = e.target.files[0]; if (!f) return; const r = new FileReader();
  r.onload = () => { try { const d = JSON.parse(r.result); if (!Array.isArray(d.events) || typeof d.marks !== 'object') throw 0; S = Object.assign(def(), d); sanitize(); manualSeg = null; document.documentElement.lang = S.lang; save(); toast(tr('imported')); renderTabs(); render(); } catch (x) { toast(tr('badFile')); } };
  r.readAsText(f); e.target.value = '';
}

/* ---------- guide (stories) ---------- */
const STORY = {
ru: v => ({ ui: { all: 'Смотреть всё подряд', pick: 'Выбери тему — откроется её сторис', n: n => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'слайд' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'слайда' : 'слайдов'}`, next: 'Дальше', back: 'Назад', hold: 'Удерживай — пауза', tip: 'Полезно знать', ok: 'Понятно', homeLabel: 'На экран «Домой»', homeDim: 'Добавить в закладки', noteSample: 'Повторить ещё раз' },
  ch: [
    { t: 'Как листать сторис', s: [{ k: 'hi', t: 'Это короткая инструкция в картинках.', s: 'Нажми справа — дальше. Слева — назад. Удерживай — пауза.' }] },
    { t: 'Как идёт неделя', f: 'line', s: [
      { t: `За неделю ты читаешь две страницы. Каждую — ${v.r} раз.` },
      { m: 1, t: 'Часть A читаешь после воскресного урока и сдаёшь в четверг.' },
      { m: 2, t: 'Часть B читаешь после четвергового урока и сдаёшь в воскресенье.' },
      { k: 'tip', t: 'Приложение само знает, какая страница сейчас. Переключать ничего не нужно.' }] },
    { t: 'Читай и считай', f: 'read', s: [
      { m: 1, t: 'Раздел «Чтение» — главный. Здесь страница, которую нужно читать сейчас.' },
      { m: 2, t: 'Прочитал страницу до конца — нажми большую кнопку один раз. Число вырастет на 1.' },
      { m: 3, t: 'Нажал лишний раз? Стрелка назад уберёт одно прочтение.' },
      { m: 4, t: `Справа — сколько прочитал сегодня и сколько нужно за сегодня. Ниже — сколько осталось до ${v.r}.`, s: 'Сколько читать в день, приложение считает само.' },
      { m: 5, t: 'Наверху две страницы этой недели. Нажми на карточку, чтобы открыть другую.' },
      { m: 6, t: 'Здесь видно, сколько времени осталось до урока.' },
      { m: 2, k: 'tip', t: `Когда прочитаешь ${v.r} раз, кнопка станет зелёной.` }] },
    { t: 'Отмечай ошибки', f: 'word', s: [
      { m: 1, t: 'Ошибся в слове или устаз поправил? Нажми пальцем на это слово.' },
      { m: 2, t: 'Запиши, что сказал устаз. Это необязательно.' },
      { m: 3, t: 'Нажми «Отметить ошибку». Слово станет красным и будет видно при каждом чтении.' }] },
    { t: 'Покажи ошибки устазу', f: 'errors', s: [
      { m: 1, t: 'Все отмеченные слова собраны в разделе «Ошибки» внизу экрана.' },
      { m: 2, t: 'Нажми на строку — откроется страница с этим словом.' },
      { m: 3, t: 'Исправил ошибку — нажми галочку. Слово станет зелёным и уйдёт в список «Исправлено».' }] },
    { t: 'Смотри, как идёт неделя', f: 'week', s: [
      { m: 1, t: 'В разделе «Неделя» видно, сколько осталось до ближайшего урока.' },
      { m: 2, t: 'Дни недели. Галочка — в этот день ты читал. Книжка — день урока.' },
      { m: 3, t: 'Сколько прочитано на странице. Нажми на карточку, чтобы открыть страницу.' },
      { m: 4, t: 'Устаз задал другую страницу? Нажми «Изменить страницу» и введи её номер.' }] },
    { t: 'Весь Коран под рукой', f: 'mushaf', s: [
      { m: 1, t: 'В разделе «Мусхаф» — все 604 страницы. Стрелки листают их. Можно и провести пальцем вбок.' },
      { m: 2, t: 'Нажми на номер страницы, чтобы перейти к нужной странице, джузу или суре.' },
      { m: 3, t: 'Кнопка «Aa» делает буквы крупнее.' }] },
    { t: 'Сделай буквы крупнее', f: 'aa', s: [
      { m: 1, t: '«Как в мусхафе» — строки как в печатном мусхафе.' },
      { m: 2, t: '«Крупный текст» — буквы больше, строки переносятся.' },
      { m: 3, t: 'Кнопки «A−» и «A+» меняют размер букв.', s: 'В разделе «Ещё» можно выбрать тёмный фон страницы — «Ночь».' }] },
    { t: 'Не потеряй свои записи', f: 'backup', s: [
      { t: 'Всё хранится только в этом телефоне. Если удалить данные Safari или сменить телефон, записи пропадут.' },
      { m: 1, t: 'В разделе «Ещё» нажми «Экспорт» — все записи сохранятся в файл.', s: 'Делай это раз в неделю и отправляй файл себе в WhatsApp или Telegram.' },
      { m: 2, t: '«Импорт» возвращает записи из такого файла.' }] },
    { t: 'Значок на главном экране', f: 'home', s: [
      { t: 'Поставь значок на главный экран — приложение будет открываться одним нажатием.', s: 'Сначала открой его в Safari.' },
      { m: 2, t: 'Нажми кнопку «Поделиться» — квадрат со стрелкой вверх.', s: 'Если её не видно, нажми «•••» рядом с адресом.' },
      { m: 3, t: `Выбери «На экран "Домой"».` },
      { k: 'tip', t: 'Важно: у значка записи отдельные. Сначала сделай «Экспорт», а после установки значка — «Импорт».' }] },
    { t: 'Частые вопросы', s: [
      { k: 'q', t: `Не успел прочитать ${v.r} раз до урока?`, s: 'Ничего страшного. Нажми на карточку этой страницы и дочитай.' },
      { k: 'q', t: `Прочитал больше ${v.r} раз?`, s: 'Счёт просто идёт дальше.' },
      { k: 'q', t: 'Приложение показывает не ту страницу?', s: 'Раздел «Неделя» → «Изменить страницу».' },
      { k: 'q', t: `Нужно не ${v.r} повторений, а другое число?`, s: 'Раздел «Ещё» → «Повторений на страницу».' },] }
  ], end: { k: 'end', t: 'Готово!', s: 'Инструкция всегда под рукой: раздел «Ещё» → «Как пользоваться».' } }),
ky: v => ({ ui: { all: 'Баарын катары менен көрүү', pick: 'Теманы танда — анын сториси ачылат', n: n => `${n} слайд`, next: 'Кийинки', back: 'Артка', hold: 'Басып тур — тыным', tip: 'Билип кой', ok: 'Түшүнүктүү', homeLabel: 'На экран «Домой»', homeDim: 'Добавить в закладки', noteSample: 'Дагы бир жолу кайтала' },
  ch: [
    { t: 'Стористи кантип барактоо керек', s: [{ k: 'hi', t: 'Бул — сүрөттөрү бар кыска нускама.', s: 'Оң жагын бассаң — кийинкиси. Сол жагын бассаң — артка. Басып турсаң — тыным.' }] },
    { t: 'Апта кандай өтөт', f: 'line', s: [
      { t: `Бир аптада эки бет окуйсуң. Ар бирин ${v.r} жолу.` },
      { m: 1, t: 'A бөлүгүн жекшембидеги сабактан кийин окуп, бейшембиде тапшырасың.' },
      { m: 2, t: 'B бөлүгүн бейшембидеги сабактан кийин окуп, жекшембиде тапшырасың.' },
      { k: 'tip', t: 'Азыр кайсы бет экенин колдонмо өзү билет. Эч нерсе которуунун кереги жок.' }] },
    { t: 'Оку жана эсепте', f: 'read', s: [
      { m: 1, t: '«Окуу» бөлүмү — эң негизгиси. Азыр окула турган бет ушул жерде.' },
      { m: 2, t: 'Бетти аягына чейин окудуңбу — чоң баскычты бир жолу бас. Сан бирге көбөйөт.' },
      { m: 3, t: 'Ашыкча басып алдыңбы? Артка жебе бир окууну алып салат.' },
      { m: 4, t: `Оң жакта — бүгүн канча окудуң жана бүгүн канча окуш керек. Төмөндө — ${v.r} болгонго чейин канча калды.`, s: 'Күнүнө канча окуш керектигин колдонмо өзү эсептейт.' },
      { m: 5, t: 'Үстүдө — ушул аптанын эки бети. Башка бетти ачуу үчүн карточканы бас.' },
      { m: 6, t: 'Бул жерден сабакка чейин канча убакыт калганы көрүнөт.' },
      { m: 2, k: 'tip', t: `${v.r} жолу окуп бүткөндө баскыч жашыл болот.` }] },
    { t: 'Каталарды белгиле', f: 'word', s: [
      { m: 1, t: 'Сөздөн жаңылдыңбы же устаз оңдодубу? Ошол сөздү манжаң менен бас.' },
      { m: 2, t: 'Устаз эмне дегенин жазып кой. Бул милдеттүү эмес.' },
      { m: 3, t: '«Ката деп белгилөө» баскычын бас. Сөз кызыл болуп, ар бир окуганда көрүнүп турат.' }] },
    { t: 'Каталарды устазга көрсөт', f: 'errors', s: [
      { m: 1, t: 'Белгиленген сөздөрдүн баары экрандын ылдый жагындагы «Каталар» бөлүмүндө.' },
      { m: 2, t: 'Сапты бассаң, ошол сөз турган бет ачылат.' },
      { m: 3, t: 'Катаны оңдодуңбу — белгини бас. Сөз жашыл болуп, «Оңдолду» тизмесине өтөт.' }] },
    { t: 'Апта кандай өтүп жатканын көр', f: 'week', s: [
      { m: 1, t: '«Апта» бөлүмүндө жакынкы сабакка чейин канча калганы көрүнөт.' },
      { m: 2, t: 'Аптанын күндөрү. Белги — ал күнү окугансың. Китепче — сабак күнү.' },
      { m: 3, t: 'Бетте канча окулду. Бетти ачуу үчүн карточканы бас.' },
      { m: 4, t: 'Устаз башка бет бердиби? «Бетти өзгөртүү» баскычын басып, беттин номерин жаз.' }] },
    { t: 'Толук Куран колуңда', f: 'mushaf', s: [
      { m: 1, t: '«Мусхаф» бөлүмүндө 604 беттин баары бар. Жебелер аларды барактайт. Манжаң менен капталга сүрсөң да болот.' },
      { m: 2, t: 'Керектүү бетке, жузга же сүрөгө өтүү үчүн беттин номерин бас.' },
      { m: 3, t: '«Aa» баскычы тамгаларды чоңойтот.' }] },
    { t: 'Тамгаларды чоңойт', f: 'aa', s: [
      { m: 1, t: '«Мусхафтагыдай» — саптар басылган мусхафтагыдай.' },
      { m: 2, t: '«Чоң текст» — тамгалар чоңураак, саптар кийинки сапка өтөт.' },
      { m: 3, t: '«A−» жана «A+» баскычтары тамганын өлчөмүн өзгөртөт.', s: '«Дагы» бөлүмүнөн беттин караңгы фонун — «Түн» — тандаса болот.' }] },
    { t: 'Жазууларыңды жоготпо', f: 'backup', s: [
      { t: 'Баары ушул телефондо гана сакталат. Safari маалыматын өчүрсөң же телефонду алмаштырсаң, жазуулар жоголот.' },
      { m: 1, t: '«Дагы» бөлүмүнөн «Экспорт» баскычын бас — бардык жазуулар файлга сакталат.', s: 'Муну аптасына бир жолу жасап, файлды өзүңө WhatsApp же Telegram аркылуу жөнөт.' },
      { m: 2, t: '«Импорт» жазууларды ошол файлдан кайтарат.' }] },
    { t: 'Башкы экрандагы белги', f: 'home', s: [
      { t: 'Белгини башкы экранга койсоң, колдонмо бир басуу менен ачылат.', s: 'Адегенде аны Safari’де ач.' },
      { m: 2, t: '«Поделиться» баскычын бас — өйдө караган жебеси бар төрт бурчтук.', s: 'Ал көрүнбөсө, даректин жанындагы «•••» баскычын бас.' },
      { m: 3, t: `«На экран "Домой"» дегенди танда.` },
      { k: 'tip', t: 'Маанилүү: белгинин жазуулары өзүнчө. Адегенде «Экспорт» жаса, белгини койгондон кийин «Импорт» кыл.' }] },
    { t: 'Көп берилген суроолор', s: [
      { k: 'q', t: `Сабакка чейин ${v.r} жолу окуп үлгүрбөдүңбү?`, s: 'Эч нерсе эмес. Ошол беттин карточкасын басып, окуп бүтүр.' },
      { k: 'q', t: `${v.r} жолудан көп окудуңбу?`, s: 'Эсеп жөн эле уланат.' },
      { k: 'q', t: 'Колдонмо башка бетти көрсөтүп жатабы?', s: '«Апта» бөлүмү → «Бетти өзгөртүү».' },
      { k: 'q', t: `${v.r} эмес, башка сан керекпи?`, s: '«Дагы» бөлүмү → «Бир бетке кайталоо».' },] }
  ], end: { k: 'end', t: 'Даяр!', s: 'Нускама ар дайым жаныңда: «Дагы» бөлүмү → «Кантип колдонуу керек».' } })
};

const FIG_CSS = `
.frame{position:relative;width:390px;overflow:hidden;background:#000;transform-origin:0 0;pointer-events:none;--sat:0px;--sab:0px;--kb:0px;font:16px/1.4 -apple-system,BlinkMacSystemFont,"SF Pro Text","Inter",system-ui,sans-serif;color:var(--tx);-webkit-font-smoothing:antialiased}
.frame *{animation:none!important;transition:none!important}
.frame #main{position:absolute;inset:0;overflow:hidden;padding:0}
.frame #sheet{position:absolute}
.frame #sheet .backdrop{background:rgba(0,0,0,.4)}
.frame #sheet .panel{max-height:100%}
.mk-n{position:absolute;z-index:99;width:32px;height:32px;margin:-16px 0 0 -16px;border-radius:50%;background:#f0d48c;color:#1a1405;font:800 17px/32px var(--num);text-align:center;font-style:normal;box-shadow:0 0 0 3px rgba(0,0,0,.6),0 4px 14px rgba(0,0,0,.7)}
.mk-n[hidden]{display:none}
.mk-n:after{content:"";position:absolute;inset:-5px;border-radius:50%;border:2.5px solid #f0d48c;animation:mkp 1.5s ease-out infinite}
@keyframes mkp{from{transform:scale(.85);opacity:.95}to{transform:scale(1.9);opacity:0}}
.wl{padding:30px 16px 18px}
.wl-bars{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:0 30px}
.wl-b{border-radius:14px;padding:10px 8px;text-align:center}
.wl-b b{display:block;font-size:13px;letter-spacing:.8px;text-transform:uppercase}
.wl-b span{font-size:15px;font-weight:600}
.wl-b.A{background:rgba(217,182,106,.13);border:1px solid rgba(217,182,106,.4)}.wl-b.A b{color:var(--gold)}
.wl-b.B{background:rgba(98,182,198,.13);border:1px solid rgba(98,182,198,.4)}.wl-b.B b{color:var(--teal)}
.wl-nodes{display:flex;justify-content:space-between;margin-top:16px;position:relative}
.wl-nodes:before{content:"";position:absolute;left:30px;right:30px;top:16px;height:2px;background:#2c2c32}
.wl-n{position:relative;display:flex;flex-direction:column;align-items:center;width:76px;gap:4px}
.wl-n i{width:34px;height:34px;border-radius:50%;background:#0c1a1d;border:1.5px solid var(--teal);color:var(--teal);display:flex;align-items:center;justify-content:center}
.wl-n i svg{width:17px;height:17px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.wl-n b{font-size:14.5px;font-family:var(--num)}.wl-n span{font-size:12.5px;color:var(--mu)}
.hs{padding:44px 18px 18px;display:flex;flex-direction:column;gap:38px}
.hs-bar{display:flex;justify-content:space-around;align-items:center;height:54px;border-radius:18px;background:#1c1c1f;border:1px solid #2c2c32}
.hs-bar span{width:40px;height:40px;border-radius:12px;display:flex;align-items:center;justify-content:center;color:#6f6f78}
.hs-bar svg,.hs-row svg{width:23px;height:23px;stroke:currentColor;fill:none;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
.hs-bar .sh{color:#4da3ff;background:rgba(77,163,255,.16)}
.hs-menu{border-radius:18px;background:#1c1c1f;border:1px solid #2c2c32;overflow:hidden}
.hs-row{display:flex;align-items:center;justify-content:space-between;padding:15px 18px;font-size:17px;color:#6f6f78;border-bottom:1px solid #2c2c32}
.hs-row:last-child{border:0}
.hs-row.on{color:#fff;background:rgba(77,163,255,.14)}.hs-row.on svg{color:#4da3ff}
`;
const FIGS = {
  line(c) { const n = (d, t) => `<div class="wl-n"><i>${IC.read}</i><b>${d} ${t}</b><span>${tr('lesson')}</span></div>`;
    return { h: 212, html: `<div class="wl"><div class="wl-bars"><div class="wl-b A"><b>${tr('partA')}</b><span>${tr('page')} ${c.pg.a}</span></div><div class="wl-b B"><b>${tr('partB')}</b><span>${tr('page')} ${c.pg.b}</span></div></div>
      <div class="wl-nodes">${n(tr('days')[0], c.sun)}${n(tr('days')[4], c.thu)}${n(tr('days')[0], c.sun)}</div></div>`,
      marks: [[1, '.wl-b.A', 0, .06, 0], [2, '.wl-b.B', 0, .06, 0]] }; },
  read(c) { const sg = (g, pp, n, d, on) => `<button class="sg ${g} ${on ? 'on' : ''}"><div class="l">${g}</div><div class="t"><b>${tr('page')} ${pp}</b><span>${n}/${c.r}</span><em>${d}</em></div><div class="pbar"><i style="width:${n / c.r * 100}%"></i></div></button>`;
    return { h: 600, page: c.pg.a, tabs: 'read',
      html: `<div id="main"><div class="top"><div class="segs">${sg('A', c.pg.a, c.n, `${tr('days')[4]} ${c.thu}`, 1)}${sg('B', c.pg.b, 0, `${tr('days')[0]} ${c.sun}`, 0)}</div>
        <div class="paceRow"><div class="pace"><span class="lt">${IC.clock}${tr('toLessonCap')}: ${fmtLeft(DAY + 4 * 3600000)}</span></div><button class="aa">Aa</button></div></div><div id="pghost"></div></div>
        <div id="dockfade"></div><div id="dock"><div class="side"><button class="undo">${IC.undo}</button></div>
        <button id="plus" class="A">${ring(c.n / c.r, segColor('A'), 0, 6).replace('<svg', '<svg class="rg"')}<div class="in"><div class="n">${c.n}</div><div class="of">/ ${c.r}</div></div></button>
        <div class="side r"><span id="dl1">${tr('today')}</span><b id="dl2">2<i>/${c.tg}</i></b><span id="dl3">${tr('remain')} ${c.r - c.n}</span></div></div>`,
      marks: [[1, '.mp .rh', 0, .5, .3], [2, '#plus', 0, .86, .12], [3, '.undo', 0, .12, .06], [4, '#dock .side.r', 0, .2, .2], [5, '.sg.A', 0, .96, .12], [6, '.pace .lt', 0, 1, .5, 32]] }; },
  word(c) { return { h: 540, page: c.pg.a,
      mount(frame) {
        const host = frame.querySelector('#pghost'); host.style.marginTop = '0px';
        frame.querySelectorAll('.wd.hl').forEach(x => x.classList.remove('hl')); frame.querySelectorAll('.anch').forEach(x => x.remove());
        const fr = frame.getBoundingClientRect(), s = fr.width / 390 || 1, y = el => (el.getBoundingClientRect().bottom - fr.top) / s;
        const top = (frame.querySelector('.panel').getBoundingClientRect().top - fr.top) / s;
        const ln = [...frame.querySelectorAll('.ln.w')].filter(l => y(l) <= top - 4).pop(); if (!ln) return;
        host.style.marginTop = Math.max(0, top - 6 - y(ln)) + 'px';
        let best = null, bd = 1e9;
        ln.querySelectorAll('.wd').forEach(w => { const r = w.getBoundingClientRect(); const d = Math.abs((r.left + r.width / 2 - fr.left) / s - 120); if (d < bd) { bd = d; best = w; } });
        if (!best) return; best.classList.add('hl'); frame.querySelector('.wordbig').textContent = best.textContent;
        const [a, b] = best.dataset.k.split(':'); frame.querySelector('.sub').textContent = `${sName(+a)} · ${a}:${b} · ${tr('page')} ${c.pg.a}`;
        const r = best.getBoundingClientRect(); const an = document.createElement('i'); an.className = 'anch';
        an.style.cssText = `position:absolute;width:0;height:0;left:${(r.left + r.width / 2 - fr.left) / s}px;top:${top + 10}px`; frame.appendChild(an);
      },
      html: `<div id="main" style="padding-top:8px"><div id="pghost"></div></div><div id="sheet"><div class="backdrop"></div><div class="panel"><div class="grab"></div><button class="x">${IC.x}</button><div class="body">
        <div class="wordbig">${c.word}</div><div class="sub" style="text-align:center;margin-bottom:14px"></div>
        <textarea class="in" rows="2" placeholder="${tr('note')}"></textarea><div style="height:12px"></div><button class="btn pri" style="width:100%">${tr('markErr')}</button></div></div></div>`,
      marks: [[1, '.anch', 0, 0, 0], [2, 'textarea', 0, .93, .5], [3, '.btn.pri', 0, .1, .5]] }; },
  errors(c) { return { h: 340, tabs: 'errors', badge: 1,
      html: `<div id="main"><div class="pad"><h1>${tr('errors')}</h1><div style="height:12px"></div><div class="seg"><button class="on">${tr('toTeacher')} · 1</button><button>${tr('fixed')} · 0</button></div><div style="height:16px"></div>
        <div class="card err-item"><div class="ar">${c.word}</div><div class="meta"><b>${esc(c.ref2)}</b><div class="nt">${c.g.noteSample}</div></div><button class="ib ok">${IC.ok}</button></div></div></div>`,
      marks: [[1, '#tabs button', 3, .5, 0, 0, -6], [2, '.err-item', 0, .5, 0], [3, '.ib', 0, .9, 0]] }; },
  week(c) { const tl = [0, 1, 2, 3, 4, 5, 6, 7].map(i => { const has = i < 3, les = i === 4 || i === 7; return `<div class="tl ${i === 3 ? 'now' : ''} ${has ? 'has' : ''} ${les ? 'ls' : ''}"><i>${les ? IC.read : has ? IC.ok : ''}</i><small>${tr('days')[i % 7]}</small></div>`; }).join('');
    return { h: 472,
      html: `<div id="main"><div class="pad"><div class="head"><div class="sp"><h1>${tr('thisWeek')}</h1></div><button class="btn sm ghost">${tr('changePage')}</button></div><div style="height:14px"></div>
        <div class="card hero2"><div class="row"><div class="sp"><div class="mu" style="font-size:12.5px;font-weight:600">${tr('toLessonCap')}</div><div class="bigt">${fmtLeft(DAY + 4 * 3600000)}</div><div class="sub" style="margin-top:2px">${tr('lesson')} ${tr('days')[4]} ${c.thu}</div></div>
          <div class="ringbox">${ring(c.n / (2 * c.r), 'var(--gold)', 0, 8)}<div class="c"><b>${c.n}</b><span>/ ${2 * c.r}</span></div></div></div><div class="tls">${tl}</div></div><div style="height:12px"></div>
        <div class="card wcard A"><div class="hero"><div class="ringbox s">${ring(c.n / c.r, 'var(--gold)', 0, 8)}<div class="c"><b>${c.n}</b><span>/ ${c.r}</span></div></div>
          <div class="sp"><div class="part A">${tr('partA').toUpperCase()}</div><div class="big">${tr('page')} ${c.pg.a}</div><div class="sub">${esc(pageTitle(c.pg.a))}</div></div><div style="align-self:flex-start"><span class="chip warn">${tr('today')} 2/${c.tg}</span></div></div>
          <div class="row sub dl"><span>${tr('lesson')} ${tr('days')[4]} ${c.thu}</span><span class="go">${fmtLeft(DAY + 4 * 3600000)}${IC.r}</span></div></div></div></div>`,
      marks: [[1, '.hero2 .mu', 0, .9, .6], [2, '.tls', 0, .5, 0], [3, '.wcard', 0, .04, .04], [4, '.btn.ghost', 0, 0, .5, -8, 0]] }; },
  mushaf(c) { return { h: 350, page: c.pg.a,
      html: `<div id="main" style="padding-top:22px"><div class="nav"><button class="arrow">${IC.l}</button><button class="mid"><b>${tr('page')} ${c.pg.a} / 604</b><span>${esc(pageTitle(c.pg.a))} · ${tr('juz')} ${juzOf(c.pg.a)}</span></button><button class="arrow">${IC.r}</button><button class="arrow aa">Aa</button></div><div id="pghost"></div></div>`,
      marks: [[1, '.nav .arrow', 0, .5, 0, 0, -4], [2, '.nav .mid', 0, .1, 0, 0, -4], [3, '.nav .aa', 0, .5, 0, 0, -4]] }; },
  aa() { return { h: 262,
      html: `<div id="sheet"><div class="panel"><div class="grab"></div><button class="x">${IC.x}</button><div class="body"><h1 style="font-size:22px;margin:4px 0 14px">${tr('view')}</h1>
        <div class="seg"><button>${tr('viewLines')}</button><button class="on">${tr('viewFlow')}</button></div>
        <div class="row" style="margin-top:18px"><span class="sp">${tr('fsize')}</span><div class="step"><button>A−</button><b>32</b><button>A+</button></div></div></div></div></div>`,
      marks: [[1, '.seg button', 0, .5, 0, 0, -4], [2, '.seg button', 1, .5, 0, 0, -4], [3, '.step', 0, 1, 0, -4, -6]] }; },
  backup() { return { h: 150,
      html: `<div id="main"><div class="pad" style="padding-top:28px"><h2 style="margin-top:0">${tr('backup')}</h2><div class="row"><button class="btn sp">${tr('export')}</button><button class="btn sp">${tr('import')}</button></div></div></div>`,
      marks: [[1, '.btn', 0, .88, 0], [2, '.btn', 1, .88, 0]] }; },
  home(c) { const sh = '<svg viewBox="0 0 24 24"><path d="M12 15V3.5M8 7l4-4 4 4"/><path d="M7.5 10H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2h-1.5"/></svg>';
    const ps = '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="4.5"/><path d="M12 8.5v7M8.5 12h7"/></svg>';
    const bk = '<svg viewBox="0 0 24 24"><path d="M6 4h12v16l-6-4-6 4z"/></svg>'; const tb = '<svg viewBox="0 0 24 24"><rect x="4" y="7" width="13" height="13" rx="3"/><path d="M8 4h9a3 3 0 0 1 3 3v9"/></svg>';
    return { h: 290, html: `<div class="hs"><div class="hs-bar"><span>${IC.l}</span><span>${IC.r}</span><span class="sh">${sh}</span><span>${IC.read}</span><span>${tb}</span></div>
      <div class="hs-menu"><div class="hs-row"><span>${c.g.homeDim}</span>${bk}</div><div class="hs-row on"><span>${c.g.homeLabel}</span>${ps}</div></div></div>`,
      marks: [[2, '.hs-bar .sh', 0, .5, 0, 0, -10], [3, '.hs-row.on', 0, .74, .5]] }; }
};
let figCss = null;
function figure(host, name, c, w, h) {
  const f = FIGS[name](c);
  if (figCss === null) { try { const sh = [...document.styleSheets].find(x => (x.href || '').includes('style.css')); figCss = [...sh.cssRules].map(r => r.cssText).join('\n'); } catch (e) { figCss = ''; } }
  const tabs = f.tabs ? `<nav id="tabs">${TABS.map((t, i) => `<button class="${t === f.tabs ? 'on' : ''}">${IC[t]}<span>${tr('tabs')[i]}</span>${t === 'errors' && f.badge ? `<i class="bdg">${f.badge}</i>` : ''}</button>`).join('')}</nav>` : '';
  const root = host.shadowRoot || host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${figCss}${FIG_CSS}</style><div class="frame" style="height:${f.h}px">${f.html}${tabs}</div>`;
  const frame = root.querySelector('.frame');
  host._scale = (w, h) => { const s = Math.max(.3, Math.min(w / 390, h / f.h, 1.15)); frame.style.transform = `scale(${s})`; host.style.width = Math.round(390 * s) + 'px'; host.style.height = Math.round(f.h * s) + 'px'; };
  host._n = 0;
  host._focus = n => { host._n = n; frame.querySelectorAll('.mk-n').forEach(m => { m.hidden = +m.textContent !== n; }); };
  host._scale(w, h);
  if (f.page) { const d = buildPage(f.page); frame.querySelector('#pghost').appendChild(d); }
  const place = () => {
    frame.querySelectorAll('.mp').forEach(fitPage);
    if (f.mount) f.mount(frame);
    frame.querySelectorAll('.mk-n').forEach(x => x.remove());
    const fr = frame.getBoundingClientRect(); const s = fr.width / 390 || 1;
    (f.marks || []).forEach(([n, sel, idx, ax, ay, dx, dy]) => {
      const el = frame.querySelectorAll(sel)[idx]; if (!el) return; const r = el.getBoundingClientRect();
      const m = document.createElement('i'); m.className = 'mk-n'; m.textContent = n;
      m.style.left = Math.max(22, Math.min(368, (r.left - fr.left + r.width * ax) / s + (dx || 0))) + 'px';
      m.style.top = Math.max(22, Math.min(f.h - 22, (r.top - fr.top + r.height * ay) / s + (dy || 0))) + 'px';
      frame.appendChild(m);
    });
    host._focus(host._n);
  };
  place(); if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (host.isConnected && host.offsetParent) place(); });
}
function closeGuide() { const p = $('.st'); if (p) { if (p._close) p._close(); else p.remove(); return; } const m = $('.gm'); if (m) m.remove(); }
function openGuide() {
  const p = $('.st'); if (p && p._close) p._close(); const old = $('.gm'); if (old) old.remove();
  const g = (STORY[S.lang] || STORY.ru)({ r: S.reps }); const ui = g.ui;
  const o = document.createElement('div'); o.className = 'gm';
  const draw = () => {
    const seen = S.gseen || {}; const body = $('.gm-b', o); const y = body ? body.scrollTop : 0;
    o.innerHTML = `<div class="gm-h"><div class="sp"><h1>${tr('help')}</h1><div class="sub">${ui.pick}</div></div><button class="gx" aria-label="${tr('close')}">${IC.x}</button></div>
      <div class="gm-b">${g.ch.map((ch, i) => `<button class="gm-it ${seen[i] ? 'seen' : ''}" data-i="${i}"><i class="st-n">${i + 1}</i><span class="sp"><b>${esc(ch.t)}</b><small>${ui.n(ch.s.length)}</small></span>${IC.r}</button>`).join('')}
      <button class="btn gm-all"><svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z"/></svg>${ui.all}</button></div>`;
    $('.gm-b', o).scrollTop = y;
    $('.gx', o).onclick = () => o.remove(); $('.gm-all', o).onclick = () => playStories(0, true, draw);
    $$('.gm-it', o).forEach(b => { b.onclick = () => playStories(+b.dataset.i, false, draw); });
  };
  draw(); document.body.appendChild(o);
}
function playStories(start, all, done) {
  const g = (STORY[S.lang] || STORY.ru)({ r: S.reps }); const ui = g.ui;
  const chs = all ? g.ch.map((ch, i) => i === g.ch.length - 1 ? { t: ch.t, f: ch.f, s: [...ch.s, g.end] } : ch) : g.ch;
  const pg = pagesFor(weekKeyAt(Date.now())); const n = Math.round(S.reps * .6);
  let wk = '', word = '';
  for (const l of M.pages[pg.a].l) { if (l[0] !== 'w') continue; const w = l[1].find((x, i) => i > 0 && !x[1].endsWith(':0')) || l[1][0]; wk = w[1]; word = w[0]; break; }
  const [ws, wa] = wk.split(':');
  const c = { g: ui, pg, r: S.reps, n, tg: Math.ceil((S.reps - n + 2) / 2), thu: `${pad2(S.th)}:${pad2(S.tm)}`, sun: `${pad2(S.lh)}:${pad2(S.lm)}`, wk, word,
    ref2: `${tr('page')} ${pg.a} · ${sName(+ws)} ${ws}:${wa}` };
  const b = s => esc(s).replace(/«([^»]+)»/g, '<b>«$1»</b>');
  const o = document.createElement('div'); o.className = 'st';
  o.innerHTML = `<div class="st-bars"></div><div class="st-head"><i class="st-n"></i><div class="sp"><b></b><small></small></div><button class="gx" aria-label="${tr('close')}">${IC.x}</button></div><div class="st-stage"></div><div class="st-cap"></div>`;
  document.body.appendChild(o);
  const stage = $('.st-stage', o), cap = $('.st-cap', o), bars = $('.st-bars', o), hosts = {};
  let ci = start || 0, si = 0, el = 0, dur = 6000, paused = false, last = 0, alive = true, raf = 0, cur = null;
  const box = () => [stage.clientWidth - 24, stage.clientHeight - 8];
  const isLast = () => all && ci === chs.length - 1 && si === chs[ci].s.length - 1;
  const show = () => {
    const ch = chs[ci], sl = ch.s[si]; el = 0; cur = null;
    if (si === ch.s.length - 1) { if (!S.gseen) S.gseen = {}; if (!S.gseen[ci]) { S.gseen[ci] = 1; save(); } }
    dur = Math.max(5000, Math.min(12000, 3200 + 62 * (sl.t.length + (sl.s || '').length)));
    bars.innerHTML = ch.s.map((_, i) => `<i><b style="width:${i < si ? 100 : 0}%"></b></i>`).join('');
    $('.st-n', o).textContent = ci + 1; $('.st-head b', o).textContent = ch.t; $('.st-head small', o).textContent = `${ci + 1} / ${chs.length}`;
    Object.values(hosts).forEach(h => { h.style.display = 'none'; }); $$('.st-card', stage).forEach(x => x.remove());
    const f = sl.k === 'q' || sl.k === 'hi' || sl.k === 'end' ? null : (sl.f || ch.f);
    if (f) {
      const [w, h] = box(); let host = hosts[f];
      if (!host) { host = hosts[f] = document.createElement('div'); host.className = 'fig'; stage.appendChild(host); try { figure(host, f, c, w, h); } catch (e) { host._focus = host._scale = () => {}; } }
      else { host.style.display = ''; host._scale(w, h); }
      host._focus(sl.m || 0); cur = host;
    } else if (sl.k === 'hi') stage.insertAdjacentHTML('beforeend', `<div class="st-card hi"><h2>${tr('help')}</h2><div class="st-zones"><div>${IC.l}<span>${ui.back}</span></div><div>${IC.r}<span>${ui.next}</span></div></div><small>${ui.hold}</small></div>`);
    else stage.insertAdjacentHTML('beforeend', `<div class="st-card ${sl.k}"><i>${sl.k === 'q' ? '?' : IC.ok}</i><h2>${esc(sl.t)}</h2></div>`);
    const card = sl.k === 'q' || sl.k === 'end';
    cap.innerHTML = `${sl.k === 'tip' ? `<small class="st-tip">${ui.tip}</small>` : ''}<p>${sl.m && sl.k !== 'tip' ? `<i class="st-m">${sl.m}</i>` : ''}${b(card ? sl.s : sl.t)}</p>${!card && sl.s ? `<p class="s">${b(sl.s)}</p>` : ''}${sl.k === 'end' ? `<button class="btn pri" style="width:100%;margin-top:18px">${ui.ok}</button>` : ''}`;
    const ok = $('.btn.pri', cap); if (ok) ok.onclick = close;
  };
  const go = d => {
    const len = chs[ci].s.length;
    if (d > 0) { if (si + 1 < len) si++; else if (!all) return close(); else if (ci + 1 < chs.length) { ci++; si = 0; } else return; }
    else { if (si > 0) si--; else if (all && ci > 0) { ci--; si = chs[ci].s.length - 1; } }
    show();
  };
  const chap = d => { const x = ci + d; if (x < 0 || x >= chs.length) return; ci = x; si = 0; show(); };
  const tick = t => {
    if (!alive) return;
    if (!paused && !document.hidden && last) {
      el += Math.min(100, t - last); const bar = bars.children[si] && bars.children[si].firstChild;
      if (bar) bar.style.width = Math.min(100, el / dur * 100) + '%';
      if (el >= dur && !isLast()) go(1);
    }
    last = t; raf = requestAnimationFrame(tick);
  };
  function close() { if (!alive) return; alive = false; cancelAnimationFrame(raf); document.removeEventListener('keydown', key); o.remove(); if (done) done(); }
  const key = e => { if (e.key === 'ArrowRight' || e.key === ' ') go(1); else if (e.key === 'ArrowLeft') go(-1); };
  document.addEventListener('keydown', key);
  o._close = close; o._resize = () => { if (cur) cur._scale(...box()); };
  $('.gx', o).onclick = close;
  let p0 = null;
  o.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; p0 = { x: e.clientX, y: e.clientY, t: performance.now() }; paused = true; o.classList.add('hold'); });
  const up = e => {
    if (!p0) return; const dx = e.clientX - p0.x, dy = e.clientY - p0.y, dt = performance.now() - p0.t; p0 = null; paused = false; o.classList.remove('hold');
    if (e.type === 'pointercancel') return;
    if (dy > 80 && dy > Math.abs(dx)) return close();
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) return chap(dx < 0 ? 1 : -1);
    if (dt < 350 && Math.abs(dx) < 14 && Math.abs(dy) < 14) go(e.clientX < o.clientWidth * .3 ? -1 : 1);
  };
  o.addEventListener('pointerup', up); o.addEventListener('pointercancel', up);
  show(); raf = requestAnimationFrame(tick);
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeGuide(); });
window.addEventListener('resize', () => { const o = $('.st'); if (o && o._resize) o._resize(); });

/* ---------- onboarding ---------- */
function onboard() {
  const o = document.createElement('div'); o.className = 'onb';
  o.innerHTML = `<div class="logo">﷽</div><h1 style="text-align:center">${tr('welcome')}</h1><div class="sub" style="text-align:center">${tr('welcomeSub')}</div>
    <div class="fld">${tr('language')}</div>
    <div class="seg"><button data-l="ru" class="${S.lang === 'ru' ? 'on' : ''}">Русский</button><button data-l="ky" class="${S.lang === 'ky' ? 'on' : ''}">Кыргызча</button></div>
    <div class="fld">${tr('whichPage')}</div><input class="in" id="op" type="number" inputmode="numeric" min="1" max="604" value="${S.anchorPage || 64}">
    <div class="fld">${tr('lessonTime')}</div>
    <div class="two"><label><span>${tr('thu')}</span><input class="in" id="ot4" type="time" value="${pad2(S.th)}:${pad2(S.tm)}"></label><label><span>${tr('sun')}</span><input class="in" id="ot0" type="time" value="${pad2(S.lh)}:${pad2(S.lm)}"></label></div>
    <div style="height:26px"></div><button class="btn pri" id="go" style="width:100%">${tr('start')}</button>`;
  document.body.appendChild(o);
  $$('[data-l]', o).forEach(b => b.onclick = () => { S.lang = b.dataset.l; S.anchorPage = clampP($('#op', o).value); setTime($('#ot4', o).value, 'th', 'tm'); setTime($('#ot0', o).value, 'lh', 'lm'); document.documentElement.lang = S.lang; save(); o.remove(); renderTabs(); onboard(); });
  $('#go', o).onclick = () => {
    setTime($('#ot4', o).value, 'th', 'tm'); setTime($('#ot0', o).value, 'lh', 'lm');
    S.mpage = clampP($('#op', o).value); setWeekPage(weekKeyAt(Date.now()), S.mpage);
    S.hintSeen = true; save();
    o.remove(); renderTabs(); render(); openGuide();
  };
}

/* ---------- boot ---------- */
function start() {
  document.documentElement.lang = S.lang;
  if (!S.onboarded) { renderTabs(); onboard(); } else { renderTabs(); render(); }
  setTimeout(() => $('#boot').classList.add('gone'), 120);
  const tickUI = () => { if (tab !== 'read' || !$('#dock')) return; const k = weekKeyAt(Date.now()); if (renderedKey !== k + autoSeg(k)) vRead(); else updateDock(); };
  setInterval(tickUI, 30000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible') return; tickUI(); if (tab === 'week' && $('#sheet').hidden) vWeek(); });
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) {}
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
}
start();
})();
