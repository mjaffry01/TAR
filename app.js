'use strict';

/* =========================================================
 * Shared by both phone apps (TAR Manager and TAR Employee): server calls,
 * photos, voice, task screen. Each app file (manager.html / employee.html)
 * adds its own APP_NAME, goHome(), tabs() and screens.
 * The personal key comes from the personal link (?key=...).
 * ========================================================= */

var KEY_STORE = 'tar.key';
var MAX_AUDIO_BYTES = 10 * 1024 * 1024;

function storeGet(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
function storeSet(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) {} }

var KEY = BOOT.key || storeGet(KEY_STORE);
if (BOOT.key) storeSet(KEY_STORE, BOOT.key);

var App = { me: null, today: '', workers: [], priorities: [], proofTypes: [], tab: '', back: null, plugins: [] };

// Plugins add themselves here: PLUGINS.<id> = { task: function (t, d) {...}, create: function () {...} }
var PLUGINS = {};

/* ---------- Phones set to "Desktop site" ---------- */

/** How much to enlarge the page: 1 normally, more when a phone is pretending to be a computer. */
function phoneZoom(w, height, screenW, screenH, touch) {
  if (!touch || !w) return 1;
  var wide = w > height;
  var real = wide ? Math.max(screenW, screenH) : Math.min(screenW, screenH);
  if (Math.min(screenW, screenH) <= 600) return w > real * 1.25 ? w / real : 1;
  // Some browsers also hide the real screen size: a very tall, "wide" touch screen is still a phone.
  if (!wide && w >= 900 && height > w * 1.6) return w / 400;
  return 1;
}

function fitPhone() {
  var touch = !!window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  var z = phoneZoom(window.innerWidth, window.innerHeight, screen.width, screen.height, touch);
  document.documentElement.style.zoom = z === 1 ? '' : String(z);
}
fitPhone();
window.addEventListener('resize', fitPhone);

// A bug should never look like a dead button: say that something went wrong.
window.addEventListener('error', function (e) {
  if (e.message && document.getElementById('toast')) toast('Something went wrong: ' + e.message, true);
});

/* ---------- Server calls ---------- */

// Calls that only read. Anything else may change data, so it empties the remembered screens.
var READS = ['apiBootstrap', 'apiMyDay', 'apiTeamDay', 'apiGetTask', 'apiGetMedia', 'apiEndOfDay', 'apiWeek',
  'apiListRepeating', 'apiReports', 'apiPlugins', 'apiListTeam'];
var viewCache = {};
var cacheAge = 0; // goes up with every change
var navCount = 0; // goes up with every screen shown

function api(fn) {
  var args = Array.prototype.slice.call(arguments, 1);
  var changes = READS.indexOf(fn) === -1;
  return new Promise(function (resolve, reject) {
    var runner = google.script.run
      .withSuccessHandler(function (r) {
        if (changes) { viewCache = {}; cacheAge++; App.bootAt = 0; }
        resolve(r);
      })
      .withFailureHandler(function (err) {
        var msg = (err && err.message) || String(err);
        if (msg.indexOf('ACCESS_DENIED') !== -1) {
          storeSet(KEY_STORE, '');
          KEY = '';
          showNoAccess();
          msg = 'Your link is not valid.';
        }
        reject(new Error(msg.replace(/^(Exception|Error):\s*/, '')));
      });
    runner[fn].apply(runner, [KEY].concat(args));
  });
}

/* ---------- Tiny DOM helper (text is always inserted as text, never as HTML) ---------- */

function h(tag, attrs) {
  var el = document.createElement(tag);
  Object.keys(attrs || {}).forEach(function (k) {
    var v = attrs[k];
    if (v === null || v === undefined || v === false) return;
    if (k.indexOf('on') === 0) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  });
  var kids = Array.prototype.slice.call(arguments, 2);
  (function add(list) {
    list.forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      if (Array.isArray(c)) return add(c);
      el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
    });
  })(kids);
  return el;
}

/** Line icons (drawn, so they look the same on every phone, unlike emoji). */
var ICONS = {
  today: 'M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2',
  review: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8.5 12.2l2.5 2.5 4.6-5',
  'new': 'M12 5v14M5 12h14',
  plan: 'M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM4 10h16M8.5 3v4M15.5 3v4',
  team: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-3.5 2.9-5.5 6.5-5.5s6.5 2 6.5 5.5M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14.9c2.1.8 3.5 2.5 3.5 5.1',
  back: 'M15 5l-7 7 7 7',
  go: 'M9 6l6 6-6 6'
};
function icon(name) {
  var ns = 'http://www.w3.org/2000/svg';
  var svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'svg');
  svg.setAttribute('aria-hidden', 'true');
  var path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICONS[name] || '');
  svg.appendChild(path);
  return svg;
}

/** Round badge with the person's initials: "Mr. A" -> A, "Ravi Kumar" -> RK. */
function avatar(name) {
  var words = String(name || '?').replace(/^(mr|mrs|ms|dr|miss)\.?\s+/i, '').trim().split(/\s+/);
  var letters = words.slice(0, 2).map(function (w) { return Array.from(w)[0] || ''; }).join('').toUpperCase();
  return h('span', { class: 'avatar', 'aria-hidden': 'true' }, letters || '?');
}

/** part = 0..1 */
function progressBar(part) {
  return h('div', { class: 'progress' }, h('span', { style: 'width:' + Math.round(Math.max(0, Math.min(1, part || 0)) * 100) + '%' }));
}

/* ---------- Calls ---------- */

/** On a computer there is usually nothing to dial with, so WhatsApp comes first there. */
var ON_PHONE = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
  !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);

function openLink(href, target) {
  var a = h('a', { href: href, target: target, rel: 'noopener noreferrer' });
  document.body.appendChild(a);
  a.click();
  a.remove();
}
/**
 * Saves a file the server made (base64) on this device: the Android app saves it in Downloads and offers to
 * share it; a phone browser offers to share it; a computer downloads it.
 */
function saveFile(f) {
  var app = window.TARApp;
  if (app && typeof app.saveFile === 'function') { app.saveFile(f.name, f.mime, f.data); return; }
  if (app) {
    toast('Please update the TAR app to download files.', true);
    openLink(new URL('TAR.apk', location.href).href, '_blank');
    return;
  }
  var bin = atob(f.data), bytes = new Uint8Array(bin.length);
  for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  var blob = new Blob([bytes], { type: f.mime });
  var mobile = /Android|iPhone|iPad/i.test(navigator.userAgent);
  if (mobile && navigator.canShare && typeof File === 'function') {
    var file = new File([blob], f.name, { type: f.mime });
    if (navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: f.name }).catch(function () {});
      return;
    }
  }
  var url = URL.createObjectURL(blob);
  var a = h('a', { href: url, download: f.name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  toast('Downloaded: ' + f.name);
}

/** A "📄 Download PDF" button that asks the server for the file, then saves it. */
function pdfButton(label, fn, args) {
  var btn = h('button', { class: 'secondary', type: 'button' }, label || '📄 Download PDF');
  btn.addEventListener('click', function () {
    busy(btn, true, 'Making the PDF…');
    api.apply(null, [fn].concat(args)).then(function (f) { busy(btn, false); saveFile(f); })
      .catch(function (e) { busy(btn, false); toast(e.message, true); });
  });
  return btn;
}

function dial(p) { openLink('tel:' + p.tel, '_top'); }
function whatsApp(p) { openLink('https://wa.me/' + p.tel.replace(/\D/g, ''), '_blank'); }

/** Call buttons for { name, tel }, or null if there is no number. */
function callRow(p) {
  if (!p || !p.tel) return null;
  var wa = h('button', { class: 'secondary', type: 'button', onclick: function () { whatsApp(p); } }, '💬 WhatsApp');
  var call = h('button', { class: 'secondary', type: 'button', onclick: function () { dial(p); } },
    '📞 ' + (ON_PHONE ? 'Call ' + p.name : p.tel));
  return h('div', { class: 'row whole', style: 'margin-top:8px' }, ON_PHONE ? [call, wa] : [wa, call]);
}

/** A small 📞 for lists. */
function callIcon(p) {
  if (!p || !p.tel) return null;
  return h('button', { class: 'icon', type: 'button', 'aria-label': (ON_PHONE ? 'Call ' : 'WhatsApp ') + p.name,
    onclick: function () { if (ON_PHONE) dial(p); else whatsApp(p); } }, ON_PHONE ? '📞' : '💬');
}

/** Paradise Farms: the company's name and leaves, at the top of the home screens. */
var BRAND = { name: 'Paradise Farms', motto: 'Completely Organic', leaves: 'icons/leaves-96.png' };
function brandHeader() {
  var img = h('img', { class: 'brand-leaves', src: BRAND.leaves, alt: '', width: '54', height: '54' });
  img.addEventListener('error', function () { img.remove(); }); // Google's old page has no picture files
  return h('div', { class: 'brand whole', lang: 'en' }, img,
    h('div', {}, h('div', { class: 'brand-name' }, BRAND.name), h('div', { class: 'brand-motto' }, BRAND.motto)));
}

function personHeading(name, right) {
  return h('h3', { class: 'person' }, avatar(name), h('span', { class: 'person-name' }, name), h('span', {}, right));
}

/**
 * Shows a list screen: at once from memory if we have it, then again if the server has something newer.
 * Answers that arrive after the person has moved to another screen are remembered but not shown.
 */
function openScreen(title, fn, args, paint, retry) {
  var id = fn + JSON.stringify(args);
  var hit = viewCache[id];
  if (hit) paint(JSON.parse(hit)); else loading(title);
  var nav = navCount;
  var age = cacheAge;
  document.body.classList.add('refreshing');
  api.apply(null, [fn].concat(args)).then(function (d) {
    var json = JSON.stringify(d);
    if (age === cacheAge) viewCache[id] = json;
    if (nav !== navCount) return;
    document.body.classList.remove('refreshing');
    if (json === hit) return;
    var el = document.activeElement;
    if (hit && el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return; // don't disturb typing
    var y = window.scrollY;
    paint(d);
    if (hit) window.scrollTo(0, y);
  }).catch(function (e) {
    if (nav !== navCount) return;
    document.body.classList.remove('refreshing');
    if (!KEY) return;
    if (hit) toast('Could not refresh: ' + e.message, true); else showError(e, retry);
  });
}

function render() {
  navCount++;
  document.body.classList.remove('refreshing');
  var app = document.getElementById('app');
  while (app.firstChild) app.removeChild(app.firstChild);
  Array.prototype.slice.call(arguments).forEach(function (n) { if (n) app.appendChild(n); });
  window.scrollTo(0, 0);
}

var toastTimer = null;
function toast(msg, isError) {
  var t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'toast' + (isError ? ' error' : '');
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { t.hidden = true; }, isError ? 5000 : 2500);
}

function busy(btn, on, label) {
  if (on) { btn.dataset.label = btn.textContent; btn.textContent = label || 'Please wait…'; btn.disabled = true; }
  else { btn.textContent = btn.dataset.label || btn.textContent; btn.disabled = false; }
}

/** Two taps to confirm a risky action (no pop-ups needed). */
function confirmTap(btn, action) {
  var original = btn.textContent;
  var armed = false;
  var timer = null;
  btn.addEventListener('click', function () {
    if (!armed) {
      armed = true;
      btn.textContent = 'Tap again to confirm';
      timer = setTimeout(function () { armed = false; btn.textContent = original; }, 4000);
      return;
    }
    clearTimeout(timer);
    armed = false;
    btn.textContent = original;
    action();
  });
  return btn;
}

/* ---------- Formatting ---------- */

function isManager() { return App.me && App.me.role === 'Manager'; }
function isDone(s) { return s === 'Submitted' || s === 'Approved'; }
var OPEN = ['Assigned', 'Acknowledged', 'In Progress', 'Rejected', 'Blocked'];
function isOverdue(t) { return !!t.deadline && t.deadline < App.today && OPEN.indexOf(t.status) !== -1; }

function addDaysStr(day, n) {
  var p = day.split('-').map(Number);
  var d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + n));
  return d.toISOString().slice(0, 10);
}

function formatDay(day) {
  if (!day) return '';
  if (day === App.today) return 'Today';
  if (day === addDaysStr(App.today, 1)) return 'Tomorrow';
  if (day === addDaysStr(App.today, -1)) return 'Yesterday';
  return day;
}

function formatTime(iso) {
  if (!iso) return '';
  var d = new Date(iso);
  return isNaN(d) ? iso : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

var PROOF_LABELS = { photo: 'Photo', text: 'Written note', voice: 'Voice note' };
var ACTION_LABELS = {
  created: 'Created', acknowledged: 'Acknowledged', started: 'Started', submitted: 'Proof submitted',
  approved: 'Approved', rejected: 'Sent back for rework', carried_over: 'Carried over',
  blocked: 'Blocked', moved: 'Moved', move_overridden: 'Move undone by manager', reassigned: 'Reassigned',
  declined: 'Declined', locked: 'Day fixed', unlocked: 'Day unfixed',
  progress: 'Progress', handed_over: 'Handed over',
  missed: 'Missed (repeating task not done that day)', cancelled: 'Cancelled', deadline_changed: 'Deadline changed'
};
var REPEAT_LABELS = { '': 'Does not repeat', daily: 'Every day', weekdays: 'Mon–Fri', weekly: 'Every week (same weekday)' };

function priorityChip(p) {
  if (!p || p === 'Normal') return null;
  return h('span', { class: 'chip ' + p.toLowerCase() }, p);
}

function statusChip(s) {
  var cls = { Approved: 'ok', Submitted: 'info', Rejected: 'bad', 'In Progress': 'info', Blocked: 'bad', Declined: 'bad', Missed: 'bad' }[s] || '';
  var label = s === 'Submitted' ? 'Waiting for review' : s === 'Rejected' ? 'Rework needed' : s;
  return h('span', { class: 'chip status ' + cls }, label);
}

function taskChips(t, showAssignee) {
  // Workers see their own carry-overs; the manager sees the task's whole history.
  var carried = isManager() ? t.carryOverCount : t.assigneeCarryOver;
  return h('div', { class: 'meta' },
    showAssignee ? h('span', { class: 'chip' }, '👤 ' + t.assigneeName) : null,
    statusChip(t.status),
    t.plugin ? h('span', { class: 'chip info' }, t.plugin.summary) : null,
    t.repeating ? h('span', { class: 'chip' }, '🔁 Repeats') : null,
    t.locked ? h('span', { class: 'chip' }, '🔒 Fixed day') : null,
    carried > 0 ? h('span', { class: 'chip warn' }, 'Carried over ×' + carried) : null,
    t.moveCount > 0 ? h('span', { class: 'chip' }, 'Moved ×' + t.moveCount) : null,
    t.reassignedFromName ? h('span', { class: 'chip info' }, 'From ' + t.reassignedFromName) : null,
    t.escalated ? h('span', { class: 'chip bad' }, 'Needs attention') : null,
    t.day && t.day < App.today ? h('span', { class: 'chip' }, 'From ' + formatDay(t.day)) : null,
    t.day && t.day > App.today ? h('span', { class: 'chip' }, formatDay(t.day)) : null,
    t.deadline ? h('span', { class: 'chip' + (isOverdue(t) ? ' bad' : t.deadline === App.today ? ' warn' : '') },
      (isOverdue(t) ? 'Overdue · was due ' : 'Due ') + formatDay(t.deadline)) : null
  );
}

function taskCard(t, showAssignee) {
  var plugin = t.plugin && PLUGINS[t.plugin.id];
  var bar = null;
  try { if (plugin && plugin.progress) bar = progressBar(plugin.progress(t)); } catch (e) {}
  return h('div', { class: 'card' + (isDone(t.status) ? ' finished' : ''), role: 'button', tabindex: '0', onclick: function () { showTask(t.id); } },
    h('div', { class: 'card-top' }, h('span', { class: 'title' }, t.title), priorityChip(t.priority), icon('go')),
    taskChips(t, showAssignee),
    bar
  );
}

/* ---------- Layout ---------- */

function topBar(title, onBack) {
  return h('header', { class: 'bar' },
    onBack ? h('button', { class: 'icon', 'aria-label': 'Back', onclick: onBack }, icon('back')) : null,
    h('div', { class: 'bar-title' }, title),
    App.me ? h('div', { class: 'bar-user' }, isManager() ? null : App.me.name, avatar(App.me.name)) : null
  );
}

function loading(title) {
  render(topBar(title), h('main', {}, h('div', { class: 'ghosts', role: 'status', 'aria-label': 'Loading' }, h('i', {}), h('i', {}), h('i', {}))), tabs());
}

function showNoAccess(message) {
  render(h('main', { class: 'center' },
    h('h2', {}, APP_NAME),
    h('p', {}, message || 'Please open TAR using the personal link your manager gave you.'),
    h('p', { class: 'sub' }, 'Tip: after opening it, add it to your home screen.')
  ));
}

function showError(err, retry) {
  render(topBar(APP_NAME), h('main', { class: 'center' },
    h('p', {}, err.message || String(err)),
    retry ? h('button', { class: 'secondary', onclick: retry }, 'Try again') : null
  ), tabs());
}

function goBack() { (App.back || goHome)(); }

/* ---------- Media ---------- */

var mediaCache = {};
function loadMedia(id) {
  if (!mediaCache[id]) {
    mediaCache[id] = api('apiGetMedia', id).catch(function (e) { delete mediaCache[id]; throw e; });
  }
  return mediaCache[id];
}

function mediaImage(id) {
  var img = h('img', { class: 'media', alt: 'Photo' });
  loadMedia(id).then(function (m) { img.src = 'data:' + m.mimeType + ';base64,' + m.data; })
    .catch(function () { img.alt = 'Could not load photo'; });
  return img;
}

function mediaAudio(id) {
  var a = h('audio', { controls: true, preload: 'metadata' });
  var info = h('div', { class: 'sub' });
  a.addEventListener('error', function () {
    if (a.getAttribute('src')) info.textContent = 'This phone can’t play this voice note’s format (' + a.dataset.type + ').';
  });
  loadMedia(id).then(function (m) {
    a.dataset.type = m.mimeType;
    a.src = 'data:' + m.mimeType + ';base64,' + m.data;
  }).catch(function () { info.textContent = 'Could not load this voice note.'; });
  return h('div', {}, a, info);
}

function blobToBase64(blob) {
  return new Promise(function (resolve, reject) {
    var r = new FileReader();
    r.onload = function () { resolve(String(r.result).split(',')[1] || ''); };
    r.onerror = function () { reject(new Error('Could not read the file.')); };
    r.readAsDataURL(blob);
  });
}

/** Shrinks a photo to max 1600px JPEG so uploads stay small on mobile data. */
function compressImage(file) {
  return new Promise(function (resolve, reject) {
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      var scale = Math.min(1, 1600 / Math.max(img.width, img.height));
      var c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      var dataUrl = c.toDataURL('image/jpeg', 0.8);
      resolve({
        name: String(file.name || 'photo').replace(/\.[^.]+$/, '') + '.jpg',
        mimeType: 'image/jpeg',
        data: dataUrl.split(',')[1]
      });
    };
    img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('Could not read that photo.')); };
    img.src = url;
  });
}

/** Photo picker. cameraOnly = open the camera directly (used for proof). */
function imagePicker(label, cameraOnly) {
  var items = [];
  var thumbs = h('div', { class: 'thumbs' });
  var input = h('input', {
    type: 'file', accept: 'image/*', multiple: true, class: 'hidden-input',
    capture: cameraOnly ? 'environment' : null
  });
  input.addEventListener('change', function () {
    var files = Array.prototype.slice.call(input.files || []);
    input.value = '';
    files.reduce(function (p, f) {
      return p.then(function () {
        return compressImage(f).then(function (item) {
          items.push(item);
          var box = h('div', { class: 'thumb' },
            h('img', { src: 'data:image/jpeg;base64,' + item.data, alt: 'Photo' }),
            h('button', { type: 'button', class: 'icon', 'aria-label': 'Remove', onclick: function () {
              items.splice(items.indexOf(item), 1);
              box.remove();
            } }, '✕'));
          thumbs.appendChild(box);
        }).catch(function (e) { toast(e.message, true); });
      });
    }, Promise.resolve());
  });
  var btn = h('button', { type: 'button', class: 'secondary', onclick: function () { input.click(); } }, '📷 ' + label);
  return { el: h('div', { class: 'field' }, btn, input, thumbs), files: function () { return items.slice(); } };
}

/** Picks a recording format this phone supports. MP4/AAC first: it plays on both iPhone and Android. */
function pickAudioType() {
  if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return '';
  var types = ['audio/mp4', 'audio/mp4;codecs=mp4a.40.2', 'audio/aac', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];
  for (var i = 0; i < types.length; i++) if (MediaRecorder.isTypeSupported(types[i])) return types[i];
  return '';
}

/** "audio/webm;codecs=opus" -> "audio/webm"; anything unusable -> fallback. */
function baseAudioType(t, fallback) {
  var b = String(t || '').split(';')[0].trim().toLowerCase();
  return /^audio\/[\w.+-]+$/.test(b) ? b : fallback;
}

/** Some phones give uploaded audio files no type: guess it from the file name. */
function audioTypeFromName(name) {
  var ext = String(name || '').split('.').pop().toLowerCase();
  return {
    m4a: 'audio/mp4', mp4: 'audio/mp4', aac: 'audio/aac', mp3: 'audio/mpeg', wav: 'audio/wav',
    ogg: 'audio/ogg', opus: 'audio/ogg', oga: 'audio/ogg', webm: 'audio/webm', amr: 'audio/amr', '3gp': 'audio/3gpp'
  }[ext] || 'audio/mpeg';
}

function sizeLabel(bytes) {
  return bytes < 1048576 ? Math.max(1, Math.round(bytes / 1024)) + ' KB' : (bytes / 1048576).toFixed(1) + ' MB';
}

/** Voice note: records in the page if the phone allows it, otherwise upload an audio file. */
function voiceRecorder() {
  var items = [];
  var list = h('div', {});
  var status = h('div', { class: 'sub' });
  var rec = null, stream = null, chunks = [], timer = null, seconds = 0;

  function addItem(item, bytes, secs) {
    items.push(item);
    // A data: URL, not blob:, because Google's page frame may refuse blob: media.
    var player = h('audio', { controls: true, preload: 'metadata', src: 'data:' + item.mimeType + ';base64,' + item.data });
    var info = h('div', { class: 'sub' }, (secs ? secs + 's · ' : '') + sizeLabel(bytes) + ' · ' + item.mimeType);
    player.addEventListener('error', function () {
      info.textContent += ' · this phone can’t play this format here, but it can still be sent';
    });
    var row = h('div', {},
      h('div', { class: 'audio-row' }, player,
        h('button', { type: 'button', class: 'icon', 'aria-label': 'Remove', onclick: function () {
          items.splice(items.indexOf(item), 1);
          row.remove();
        } }, '✕')),
      info);
    list.appendChild(row);
  }

  var fileInput = h('input', { type: 'file', accept: 'audio/*', capture: true, class: 'hidden-input' });
  fileInput.addEventListener('change', function () {
    var files = Array.prototype.slice.call(fileInput.files || []);
    fileInput.value = '';
    files.forEach(function (f) {
      if (f.size > MAX_AUDIO_BYTES) { toast('That audio file is too large (max 10 MB).', true); return; }
      var type = baseAudioType(f.type, audioTypeFromName(f.name));
      blobToBase64(f).then(function (data) {
        addItem({ name: f.name || 'voice-note', mimeType: type, data: data }, f.size, 0);
      }).catch(function (e) { toast(e.message, true); });
    });
  });

  var recBtn = h('button', { type: 'button', class: 'secondary' }, '🎤 Record voice');
  recBtn.addEventListener('click', function () {
    if (rec && rec.state === 'recording') { rec.stop(); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      status.textContent = 'Recording is not available here. Please upload an audio file instead.';
      return;
    }
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (s) {
      stream = s;
      chunks = [];
      var wanted = pickAudioType();
      try { rec = wanted ? new MediaRecorder(stream, { mimeType: wanted }) : new MediaRecorder(stream); }
      catch (e) { rec = new MediaRecorder(stream); }
      rec.ondataavailable = function (ev) { if (ev.data && ev.data.size) chunks.push(ev.data); };
      rec.onerror = function (ev) {
        status.textContent = 'Recording failed (' + ((ev.error && ev.error.name) || 'error') + '). Please upload an audio file instead.';
      };
      rec.onstop = function () {
        clearInterval(timer);
        stream.getTracks().forEach(function (t) { t.stop(); });
        recBtn.textContent = '🎤 Record voice';
        recBtn.classList.remove('recording');
        // The real format is on the recorded data; rec.mimeType can be empty on some phones.
        var type = baseAudioType((chunks[0] && chunks[0].type) || rec.mimeType || wanted, 'audio/webm');
        var blob = new Blob(chunks, { type: type });
        if (!blob.size) { status.textContent = 'The recording was empty. Please try again, or upload an audio file.'; return; }
        if (blob.size > MAX_AUDIO_BYTES) { toast('The recording is too large (max 10 MB).', true); return; }
        var ext = /mp4|aac/.test(type) ? 'm4a' : /ogg/.test(type) ? 'ogg' : 'webm';
        var secs = seconds;
        blobToBase64(blob).then(function (data) {
          if (!data) { status.textContent = 'Could not read the recording. Please try again.'; return; }
          addItem({ name: 'voice-note.' + ext, mimeType: type, data: data }, blob.size, secs);
        }).catch(function (e) { status.textContent = e.message; });
      };
      rec.start(1000); // hand over data every second, so nothing is lost if Stop comes early
      seconds = 0;
      status.textContent = '';
      recBtn.textContent = '⏹ Stop (0s)';
      recBtn.classList.add('recording');
      timer = setInterval(function () {
        seconds++;
        recBtn.textContent = '⏹ Stop (' + seconds + 's)';
        if (seconds >= 180) rec.stop();
      }, 1000);
    }).catch(function (e) {
      status.textContent = 'The microphone is blocked here (' + ((e && e.name) || 'error') + '). Please upload an audio file instead.';
    });
  });

  var uploadBtn = h('button', { type: 'button', class: 'link', onclick: function () { fileInput.click(); } },
    'or upload an audio file');
  return {
    el: h('div', { class: 'field' }, recBtn, ' ', uploadBtn, fileInput, status, list),
    files: function () { return items.slice(); }
  };
}

/* ---------- One task ---------- */

function showTask(id) {
  loading('Task');
  var nav = navCount;
  api('apiGetTask', id).then(function (d) {
    if (nav !== navCount) return; // moved to another screen meanwhile
    var t = d.task;
    var a = d.actions;
    App.today = d.today;
    var body = [];

    body.push(h('div', { class: 'card-top' }, h('h2', { class: 'title' }, t.title), priorityChip(t.priority)));
    body.push(taskChips(t, isManager()));
    body.push(callRow(d.call));
    if (t.description) body.push(h('p', { class: 'desc' }, t.description));
    t.instructionImageIds.forEach(function (fid) { body.push(mediaImage(fid)); });
    t.instructionAudioIds.forEach(function (fid) { body.push(mediaAudio(fid)); });
    if (t.proofRequired.length) {
      body.push(h('p', { class: 'sub' }, 'Proof needed: ' + t.proofRequired.map(function (p) { return PROOF_LABELS[p]; }).join(', ')));
    }
    if (t.status === 'Rejected' && t.reviewComment) body.push(h('div', { class: 'notice warn' }, 'Rework needed: ' + t.reviewComment));
    if (t.status === 'Approved') body.push(h('div', { class: 'notice ok' }, 'Approved' + (t.reviewComment ? ': ' + t.reviewComment : '') + ' ✅'));
    if (t.status === 'Blocked' && t.blockedReason) body.push(h('div', { class: 'notice warn' }, '🚫 Blocked: ' + t.blockedReason));
    if (t.status === 'Declined') body.push(h('div', { class: 'notice warn' }, t.assigneeName + ' declined: ' + t.declineReason));
    if (t.reassignedFromName && t.status === 'Assigned') body.push(h('div', { class: 'notice ok' }, 'Reassigned from ' + t.reassignedFromName + '. Earlier notes and proof are below.'));
    if (t.lastMoveFromDay && t.lastMoveReason && !isDone(t.status)) {
      body.push(h('p', { class: 'sub' }, 'Moved from ' + formatDay(t.lastMoveFromDay) + ' · ' + t.lastMoveReason));
    }

    var actionRow = [];
    if (a.acknowledge) actionRow.push(actionButton('Got it', 'apiAcknowledge', t.id, 'primary'));
    if (a.start) actionRow.push(actionButton(t.status === 'Blocked' ? '▶ Resume' : '▶ Start', 'apiStart', t.id, 'secondary'));
    if (actionRow.length) body.push(h('div', { class: 'row', style: 'margin-top:12px' }, actionRow));
    if (t.plugin) body.push(pluginPanel(t, d));
    if (a.submit) body.push(proofForm(t));
    if (a.block) body.push(blockForm(t, d.blockReasons));
    if (a.move) body.push(moveForm(t, d.moveReasons, d.moveRange));
    if (d.repeat) body.push(h('p', { class: 'sub' }, '🔁 Repeating task: ' + d.repeat.label + (d.repeat.active ? '' : ' (stopped)') +
      (isManager() ? '' : '. If it isn’t done today it is marked Missed; tomorrow has its own copy.')));
    if (a.moveFixed && !d.repeat) body.push(h('p', { class: 'sub' }, '🔒 Your manager has fixed the day for this task.'));
    if (a.decline) body.push(declineForm(t));
    if (a.review) body.push(reviewForm(t));
    if (a.overrideMove) body.push(overrideForm(t));
    if (a.reassign) body.push(reassignForm(t, d.workers, d.today, d.repeat));
    if (a.deadline) body.push(deadlineForm(t, d.today));
    if (a.lock && !d.repeat) body.push(lockToggle(t));
    if (a.cancel) body.push(cancelForm(t));
    if (t.status === 'Cancelled') body.push(h('div', { class: 'notice warn' }, 'This task was cancelled.'));
    if (t.status === 'Missed') body.push(h('div', { class: 'notice warn' }, 'Missed: this repeating task was not done on ' + formatDay(t.day) + '.'));

    if (d.submissions.length) {
      body.push(h('h3', {}, 'Proof sent'));
      d.submissions.forEach(function (s) {
        body.push(h('div', { class: 'panel' },
          h('div', { class: 'sub' }, s.userName + ' · ' + formatTime(s.createdAt)),
          s.text ? h('p', { class: 'desc' }, s.text) : null,
          s.imageIds.map(mediaImage),
          s.audioIds.map(mediaAudio)));
      });
    }

    if (d.history.length) {
      body.push(h('details', {},
        h('summary', {}, 'History'),
        h('ul', {}, d.history.map(function (x) {
          return h('li', {}, formatTime(x.createdAt) + ' · ' + (ACTION_LABELS[x.action] || x.action) +
            (x.userName ? ' · ' + x.userName : '') + (x.details ? ' · ' + x.details : ''));
        }))));
    }

    render(topBar('Task', goBack), h('main', {}, body), tabs());
  }).catch(function (e) { if (KEY && nav === navCount) showError(e, function () { showTask(id); }); });
}

/** A plugin's part of the task screen. A broken plugin shows a message; the rest of TAR keeps working. */
function pluginPanel(t, d) {
  var p = PLUGINS[t.plugin.id];
  if (!p || !p.task) return h('div', { class: 'notice warn' }, 'Please close TAR and open it again to use ' + t.plugin.name + '.');
  try { return p.task(t, d); }
  catch (e) { return h('div', { class: 'notice warn' }, t.plugin.name + ' has a problem: ' + e.message); }
}

function actionButton(label, fn, taskId, cls) {
  var btn = h('button', { class: cls }, label);
  btn.addEventListener('click', function () {
    busy(btn, true);
    api(fn, taskId).then(function () { showTask(taskId); })
      .catch(function (e) { busy(btn, false); toast(e.message, true); });
  });
  return btn;
}

/* ---------- Milestone 2 panels (folded, so the task page stays short) ---------- */

function foldPanel(title, content, open) {
  return h('details', { class: 'panel', open: !!open }, h('summary', {}, h('strong', {}, title)), content);
}

function optionsOf(list, selected) {
  return list.map(function (x) { return h('option', { value: x, selected: x === selected }, x); });
}

function submitTo(btn, fnName, args, okMsg, after) {
  busy(btn, true);
  api.apply(null, [fnName].concat(args)).then(function () {
    toast(okMsg);
    after();
  }).catch(function (e) { busy(btn, false); toast(e.message, true); });
}

/* ---------- Start ---------- */

function start() {
  // Opened from a notification: swap the open code for access first.
  if (BOOT.open) {
    var code = BOOT.open;
    BOOT.open = '';
    google.script.run
      .withSuccessHandler(function (r) {
        KEY = r.key;
        storeSet(KEY_STORE, KEY);
        BOOT.task = r.task || '';
        start();
      })
      .withFailureHandler(function () {
        if (KEY) start(); // this phone already knows who you are
        else showNoAccess('This notification is too old to open TAR. Please open TAR from your home-screen link.');
      })
      .apiRedeemOpen(code);
    return;
  }
  if (!KEY) return showNoAccess();
  var home = BOOT.home;
  BOOT.home = null;
  if (home && home.start && KEY === BOOT.key) {
    viewCache[home.fn + '[]'] = JSON.stringify(home.data);
    return begin(home.start);
  }
  api('apiBootstrap').then(begin).catch(function (e) { if (KEY) showError(e, start); });
}

function begin(b) {
    App.bootAt = Date.now();
    App.me = b.me;
    App.today = b.today;
    App.workers = b.workers || [];
    App.priorities = b.priorities;
    App.proofTypes = b.proofTypes;
    App.plugins = b.plugins || [];
    if (BOOT.app && !document.getElementById('new-app')) { // only on Google's page
      document.body.insertBefore(h('a', { id: 'new-app', href: BOOT.app, target: '_top',
        style: 'display:block;padding:14px 16px;background:#fff3cd;color:#5c4300;font-weight:700;text-align:center' },
        '🔔 This is the old TAR. Tap here for the new one, with notifications'), document.getElementById('app'));
    }
    if (BOOT.task) showTask(BOOT.task);
    else goHome();
}