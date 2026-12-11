'use strict';

/* =========================================================
 * TAR Employee: the app on each worker's phone.
 * Contains no manager screens at all.
 * ========================================================= */

var APP_NAME = 'TAR Employee';

function goHome() { showMyDay(); }
function tabs() { return null; }

/* ---------- Worker: My Day ---------- */

function showMyDay() {
  App.back = showMyDay;
  openScreen('My Day', 'apiMyDay', [], function (d) {
    App.today = d.today;
    var open = d.tasks.filter(function (t) { return !isDone(t.status); });
    var done = d.tasks.filter(function (t) { return isDone(t.status); });
    render(topBar('My Day'), h('main', { class: 'board' },
      callRow(d.call),
      d.tasks.length ? h('div', { class: 'hero' },
        h('strong', {}, open.length ? open.length + ' to do today' : 'All done for today'),
        h('span', {}, done.length + ' of ' + d.tasks.length + ' finished'),
        progressBar(done.length / d.tasks.length)) : null,
      h('div', { class: 'row whole' },
        open.length > 1 ? h('button', { class: 'link', style: 'flex:0', onclick: function () { showReorder(open); } }, '↕ Change order') : null),
      open.length ? open.map(function (t) { return taskCard(t, false); })
        : h('div', { class: 'empty' }, d.tasks.length ? 'Nothing left to do. Well done!' : 'Nothing to do right now.'),
      done.length ? [h('h3', { class: 'whole' }, 'Sent / done'), done.map(function (t) { return taskCard(t, false); })] : null,
      h('button', { class: 'link', onclick: showMyDay }, '↻ Refresh')
    ));
  }, showMyDay);
}

/** Reorder mode: ▲ ▼ buttons. Urgent tasks stay pinned at the top. */
function showReorder(open) {
  var pinned = open.filter(function (t) { return t.priority === 'Urgent'; });
  var list = open.filter(function (t) { return t.priority !== 'Urgent'; });
  var box = h('div', {});

  function draw() {
    while (box.firstChild) box.removeChild(box.firstChild);
    pinned.forEach(function (t) {
      box.appendChild(h('div', { class: 'card' }, h('div', { class: 'card-top' },
        h('span', { class: 'title' }, '📌 ' + t.title), h('span', { class: 'chip urgent' }, 'Urgent'))));
    });
    list.forEach(function (t, i) {
      box.appendChild(h('div', { class: 'card' }, h('div', { class: 'card-top' },
        h('span', { class: 'title' }, (i + 1) + '. ' + t.title),
        h('button', { class: 'icon', 'aria-label': 'Up', disabled: i === 0, onclick: function () {
          list.splice(i - 1, 0, list.splice(i, 1)[0]); draw();
        } }, '▲'),
        h('button', { class: 'icon', 'aria-label': 'Down', disabled: i === list.length - 1, onclick: function () {
          list.splice(i + 1, 0, list.splice(i, 1)[0]); draw();
        } }, '▼'))));
    });
  }
  draw();

  var save = h('button', { class: 'primary block' }, 'Save order');
  save.addEventListener('click', function () {
    busy(save, true, 'Saving…');
    api('apiReorder', list.map(function (t) { return t.id; })).then(function () {
      toast('Order saved');
      showMyDay();
    }).catch(function (e) { busy(save, false); toast(e.message, true); });
  });

  render(topBar('Change order', showMyDay), h('main', {},
    h('p', { class: 'sub' }, 'Put your tasks in the order you will do them. Urgent tasks always stay on top.'),
    box, save));
}

/* ---------- Task screen: what an employee can do ---------- */

function proofForm(t) {
  var req = t.proofRequired;
  var photos = imagePicker('Take photo', true);
  var voice = voiceRecorder();
  var note = h('textarea', { rows: '3', placeholder: req.indexOf('text') !== -1 ? 'Write a note (required)' : 'Write a note (optional)' });
  var btn = h('button', { class: 'primary block' }, 'Send proof');
  btn.addEventListener('click', function () {
    var payload = { text: note.value, images: photos.files(), audios: voice.files() };
    if (req.indexOf('photo') !== -1 && !payload.images.length) return toast('Please add a photo.', true);
    if (req.indexOf('text') !== -1 && !payload.text.trim()) return toast('Please write a note.', true);
    if (req.indexOf('voice') !== -1 && !payload.audios.length) return toast('Please add a voice note.', true);
    if (!payload.images.length && !payload.audios.length && !payload.text.trim()) return toast('Please add some proof.', true);
    busy(btn, true, 'Sending…');
    api('apiSubmitProof', t.id, payload).then(function () {
      toast('Proof sent ✅');
      showTask(t.id);
    }).catch(function (e) { busy(btn, false); toast(e.message, true); });
  });
  return h('section', { class: 'panel' },
    h('h3', {}, 'Send proof'),
    req.length ? h('p', { class: 'sub' }, 'Required: ' + req.map(function (p) { return PROOF_LABELS[p]; }).join(', ')) : null,
    photos.el, voice.el, note, btn);
}

function blockForm(t, reasons) {
  var reason = h('select', {}, h('option', { value: '' }, 'Choose a reason…'), optionsOf(reasons));
  var note = h('input', { type: 'text', maxlength: '500', placeholder: 'Add a short note (optional)' });
  var btn = h('button', { class: 'danger block' }, 'Tell my manager');
  btn.addEventListener('click', function () {
    if (!reason.value) return toast('Please choose a reason.', true);
    submitTo(btn, 'apiBlock', [t.id, reason.value, note.value], 'Your manager has been told', function () { showTask(t.id); });
  });
  return foldPanel('🚫 I’m blocked', [h('label', {}, 'What is stopping you?'), reason, h('label', {}, 'Note'), note, btn]);
}

function moveForm(t, reasons, range) {
  var current = t.day < App.today ? App.today : t.day;
  var suggested = current === App.today ? addDaysStr(App.today, 1) : App.today;
  if (suggested > range.max) suggested = range.min;
  var day = h('input', { type: 'date', min: range.min, max: range.max, value: suggested });
  var reason = h('select', {}, h('option', { value: '' }, 'Choose a reason…'), optionsOf(reasons));
  var note = h('input', { type: 'text', maxlength: '500', placeholder: 'Add a short note (optional)' });
  var btn = h('button', { class: 'secondary block' }, 'Move task');
  btn.addEventListener('click', function () {
    if (!day.value) return toast('Please choose a day.', true);
    if (!reason.value) return toast('Please choose a reason.', true);
    submitTo(btn, 'apiMoveTask', [t.id, day.value, reason.value, note.value], 'Moved to ' + formatDay(day.value), function () {
      if (isManager()) showTask(t.id); else showMyDay();
    });
  });
  return foldPanel('📅 Move to another day', [
    h('p', { class: 'sub' }, 'You can choose a day up to ' + formatDay(range.max) + (t.deadline ? ' (deadline ' + formatDay(t.deadline) + ')' : '') + '. Your manager will be told.'),
    h('label', {}, 'New day'), day, h('label', {}, 'Why?'), reason, h('label', {}, 'Note'), note, btn]);
}

function declineForm(t) {
  var reason = h('input', { type: 'text', maxlength: '500', placeholder: 'Why can’t you take this task?' });
  var btn = h('button', { class: 'danger block' }, 'Decline task');
  btn.addEventListener('click', function () {
    if (!reason.value.trim()) return toast('Please give a reason.', true);
    submitTo(btn, 'apiDecline', [t.id, reason.value], 'Sent back to your manager', showMyDay);
  });
  return foldPanel('↩ Can’t take this task?', [reason, btn]);
}

'use strict';

/* PLUGIN: Cattle Attendance, in TAR Employee. */

var ATTENDANCE_LABELS = { present: 'Present', missing: 'Missing', sick: 'Sick' };

PLUGINS.attendance = {
  progress: function (t) {
    var data = t.plugin.data;
    return data.cows.length ? Object.keys(data.marks || {}).length / data.cows.length : 0;
  },

  task: function (t) {
    var data = t.plugin.data;
    var saved = data.marks || {};
    var canWork = t.assigneeId === App.me.id && OPEN.indexOf(t.status) !== -1;
    var pending = {};
    var mode = 'present';
    var cowButtons = {};
    var modeButtons = {};
    var note = h('textarea', { rows: '2', placeholder: 'Note (optional), e.g. cow 5 is limping' });
    var voice = voiceRecorder();
    var send = h('button', { class: 'primary block' });
    var rest = h('button', { class: 'secondary block' });

    function now(c) { return pending[c] || saved[c] || ''; }
    function unmarked() { return data.cows.filter(function (c) { return !now(c); }); }
    function complete() { return data.cows.every(function (c) { return saved[c]; }); }

    function paint() {
      Object.keys(modeButtons).forEach(function (m) { modeButtons[m].className = m + (m === mode ? ' active' : ''); });
      data.cows.forEach(function (c) {
        var b = cowButtons[c];
        b.className = 'att ' + now(c);
        b.textContent = '';
        b.appendChild(document.createTextNode(String(c)));
        if (now(c)) b.appendChild(h('small', {}, ATTENDANCE_LABELS[now(c)]));
      });
      var n = Object.keys(pending).length;
      var left = unmarked().length;
      rest.textContent = 'The other ' + left + ' are present';
      rest.hidden = rest.disabled = !left;
      rest.style.display = left ? '' : 'none';
      send.textContent = n ? (left ? 'Save ' + n + (n === 1 ? ' cow' : ' cows') + ' · ' + left + ' left' : 'Send attendance')
        : complete() ? 'Send for review again' : 'Tap the cows';
    }

    ['present', 'missing', 'sick'].forEach(function (m) {
      modeButtons[m] = h('button', { type: 'button', onclick: function () { mode = m; paint(); } }, ATTENDANCE_LABELS[m]);
    });
    data.cows.forEach(function (c) {
      cowButtons[c] = h('button', { type: 'button', disabled: !canWork, onclick: function () {
        if (pending[c] === mode || (!pending[c] && saved[c] === mode)) delete pending[c]; // tap again to take it back
        else if (saved[c] === mode) delete pending[c];
        else pending[c] = mode;
        paint();
      } });
    });
    rest.addEventListener('click', function () {
      unmarked().forEach(function (c) { pending[c] = 'present'; });
      paint();
    });
    send.addEventListener('click', function () {
      if (!Object.keys(pending).length && !complete()) return toast('Please tap the cows first.', true);
      var done = !unmarked().length;
      submitTo(send, 'apiPlugin', ['attendance', 'mark', { taskId: t.id, marks: pending, text: note.value, audios: voice.files() }],
        done ? 'Attendance sent ✅' : 'Saved ✅', function () { showTask(t.id); });
    });
    paint();

    return h('section', { class: 'panel' },
      h('h3', {}, '🐂 ' + Object.keys(saved).length + ' of ' + data.cows.length + ' cows checked'),
      canWork ? [h('p', { class: 'sub' }, '1. Choose.   2. Tap the cows.'),
        h('div', { class: 'att-modes' }, modeButtons.present, modeButtons.missing, modeButtons.sick)] : null,
      h('div', { class: 'att-grid' }, data.cows.map(function (c) { return cowButtons[c]; })),
      canWork ? [rest, h('div', { style: 'height:10px' }), note, voice.el, send] : null);
  }
};

'use strict';

/* PLUGIN: Housekeeping, in TAR Employee. */

function housekeepingDone(data, i) { return ((data.ticks || {})[i] || []).length === data.chores.length; }

PLUGINS.housekeeping = {
  progress: function (t) {
    var d = t.plugin.data;
    return d.areas.length ? d.areas.filter(function (_, i) { return housekeepingDone(d, i); }).length / d.areas.length : 0;
  },

  task: function (t) {
    var data = t.plugin.data;
    var canWork = t.assigneeId === App.me.id && OPEN.indexOf(t.status) !== -1;
    var refresh = function () { showTask(t.id); };
    var doneCount = data.areas.filter(function (_, i) { return housekeepingDone(data, i); }).length;

    /** One room: chores to tick, photo, note, voice. Built only when opened, so long lists stay quick. */
    function roomBody(i) {
      var room = data.areas[i];
      var ticked = (data.ticks || {})[i] || [];
      var photosBefore = (data.photos || {})[i] || 0;
      var boxes = data.chores.map(function (c, n) { return h('input', { type: 'checkbox', checked: ticked.indexOf(n) !== -1, disabled: !canWork }); });
      var photos = imagePicker('Take photo', true);
      var note = h('textarea', { rows: '2', placeholder: 'Note (optional)' });
      var voice = voiceRecorder();
      var save = h('button', { class: 'primary block' });
      function chosen() { return boxes.map(function (b, n) { return b.checked ? n : -1; }).filter(function (n) { return n !== -1; }); }
      function paint() {
        var n = chosen().length;
        save.textContent = n === boxes.length ? room + ' is done' : n ? 'Save ' + n + ' of ' + boxes.length : 'Tick what you have done';
      }
      boxes.forEach(function (b) { b.addEventListener('change', paint); });
      save.addEventListener('click', function () {
        var ticks = chosen();
        if (!ticks.length) return toast('Please tick what you have done.', true);
        var full = ticks.length === boxes.length;
        if (full && data.photo && !photos.files().length && !photosBefore) return toast('Please add a photo of ' + room + '.', true);
        var last = full && data.areas.every(function (_, n) { return n === i || housekeepingDone(data, n); });
        submitTo(save, 'apiPlugin', ['housekeeping', 'clean', {
          taskId: t.id, area: i, ticks: ticks, text: note.value, images: photos.files(), audios: voice.files()
        }], last ? 'All rooms done. Sent for review ✅' : full ? room + ' is done ✅' : 'Saved ✅', refresh);
      });
      paint();
      return h('div', {},
        data.chores.map(function (c, n) { return h('label', { class: 'hk-chore' }, boxes[n], c); }),
        canWork ? [data.photo && !photosBefore ? h('p', { class: 'sub' }, 'A photo is needed.') : null, photos.el, note, voice.el, save] : null);
    }

    var firstLeft = -1;
    data.areas.some(function (_, i) { if (!housekeepingDone(data, i)) { firstLeft = i; return true; } return false; });
    var rooms = data.areas.map(function (room, i) {
      var full = housekeepingDone(data, i);
      var n = ((data.ticks || {})[i] || []).length;
      var box = foldPanel((full ? '✓ ' : '') + room + (full ? '' : n ? ' · ' + n + ' of ' + data.chores.length : ''), []);
      if (full) box.className += ' hk-done';
      var built = false;
      box.addEventListener('toggle', function () {
        if (!box.open || built) return;
        built = true;
        box.appendChild(roomBody(i));
      });
      if (canWork && i === firstLeft) { built = true; box.appendChild(roomBody(i)); box.open = true; }
      return box;
    });

    var problem = null;
    if (canWork) {
      var where = h('select', {}, h('option', { value: '' }, 'Which room?'), data.areas.map(function (r, i) { return h('option', { value: String(i) }, r); }));
      var what = h('textarea', { rows: '2', placeholder: 'e.g. tap leaking, bulb broken, no soap left' });
      var pics = imagePicker('Take photo', true);
      var talk = voiceRecorder();
      var tell = h('button', { class: 'secondary block' }, 'Tell my manager');
      tell.addEventListener('click', function () {
        if (!where.value) return toast('Please choose a room.', true);
        if (!what.value.trim() && !pics.files().length && !talk.files().length) return toast('Please write, record or photograph the problem.', true);
        submitTo(tell, 'apiPlugin', ['housekeeping', 'problem', {
          taskId: t.id, area: Number(where.value), text: what.value, images: pics.files(), audios: talk.files()
        }], 'Your manager has been told', refresh);
      });
      problem = foldPanel('🔔 Something broken or missing?', [where, h('div', { style: 'height:8px' }), what, pics.el, talk.el, tell]);
    }

    return h('div', {}, h('h3', {}, '🧹 ' + doneCount + ' of ' + data.areas.length + ' rooms done'), rooms, problem);
  }
};

'use strict';

/* PLUGIN: Milk Cow, in TAR Employee. */

/**
 * Cow numbers mentioned in a typed note: "cows 3, 4 and 5 milked", "cow 7 to 9", "3 4 5".
 * Other numbers are ignored ("cow 5 gave 12 litres" -> 5), and so is anything negative ("not milked").
 */
function milkCowFromText(text, left) {
  var s = String(text || '').toLowerCase();
  if (/\bnot\b|n['’]t\b|\bexcept\b|\bno milk\b|\bleft\b/.test(s)) return [];
  var found = [];
  var take = function (part) {
    part = part.replace(/(\d+)\s*(?:-|–|to)\s*(\d+)/g, function (_, a, b) {
      for (var n = +a; n <= +b && n - a < 500; n++) found.push(n);
      return ' ';
    });
    (part.match(/\d+/g) || []).forEach(function (n) { found.push(+n); });
  };
  (s.match(/\bcows?\s*(?:numbers?|nos?\.?|#)?\s*\d+(?:\s*(?:,|and|&|-|–|to)\s*(?:and\s*)?\d+)*/g) || []).forEach(take);
  if (!found.length && /^[\d\s,.&–-]+$/.test(s.replace(/\b(milked|milk|done|and|to|the|i|have|finished)\b/g, ' '))) take(s);
  return left.filter(function (c) { return found.indexOf(c) !== -1; });
}

/** Amounts in a typed note: "cow 5 gave 12 litres" -> { 5: '12' } */
function milkCowLitresFromText(text) {
  var out = {};
  var re = /\bcow\s*(\d+)\b[^\d]*?(\d+(?:[.,]\d+)?)\s*(?:litres?|liters?|ltrs?|l)\b/g;
  var m;
  while ((m = re.exec(String(text || '').toLowerCase()))) out[m[1]] = m[2].replace(',', '.');
  return out;
}

PLUGINS.milkcow = {
  /** How full the bar on the task card is */
  progress: function (t) {
    var data = t.plugin.data;
    return data.cows.length ? (data.done || []).length / data.cows.length : 0;
  },

  task: function (t) {
    var data = t.plugin.data;
    var done = data.done || [];
    var left = data.cows.filter(function (c) { return done.indexOf(c) === -1; });
    var canWork = t.assigneeId === App.me.id && OPEN.indexOf(t.status) !== -1;
    var picked = [];
    var fromNote = [];
    var refresh = function () { showTask(t.id); };
    var buttons = {};

    var note = h('textarea', { rows: '2', placeholder: 'Or type: cow 3 gave 8 litres' });
    var voice = voiceRecorder();
    var send = h('button', { class: 'primary block' });
    var amounts = h('div', {});
    var litreBoxes = {};   // kept while a cow is picked or un-picked, so typed amounts aren't lost

    function litreBox(c) {
      if (!litreBoxes[c]) {
        litreBoxes[c] = h('input', { type: 'text', inputmode: 'decimal', maxlength: '6', placeholder: 'litres', 'aria-label': 'Litres from cow ' + c });
      }
      return litreBoxes[c];
    }
    function sorted() { return picked.slice().sort(function (a, b) { return a - b; }); }
    function paintAmounts() {
      var showing = Array.prototype.map.call(amounts.children, function (el) { return el.getAttribute('data-cow'); }).join();
      if (showing === sorted().join()) return; // don't disturb the box being typed in
      while (amounts.firstChild) amounts.removeChild(amounts.firstChild);
      sorted().forEach(function (c) {
        amounts.appendChild(h('div', { class: 'row', style: 'margin-bottom:8px', 'data-cow': String(c) }, h('div', {}, '🥛 Cow ' + c), litreBox(c)));
      });
    }

    function paint() {
      left.forEach(function (c) { buttons[c].className = 'cow' + (picked.indexOf(c) !== -1 ? ' picked' : ''); });
      send.textContent = picked.length
        ? '✅ Milked: ' + sorted().join(', ')
        : 'Tap the cows you milked';
      paintAmounts();
    }
    function toggle(c) {
      var i = picked.indexOf(c);
      if (i === -1) picked.push(c); else picked.splice(i, 1);
      fromNote = fromNote.filter(function (x) { return x !== c; });
      paint();
    }
    // Cows picked by typing follow the text (typing "1" on the way to "12" must not leave cow 1 picked).
    note.addEventListener('input', function () {
      picked = picked.filter(function (c) { return fromNote.indexOf(c) === -1; });
      fromNote = milkCowFromText(note.value, left).filter(function (c) { return picked.indexOf(c) === -1; });
      picked = picked.concat(fromNote);
      var said = milkCowLitresFromText(note.value);
      Object.keys(said).forEach(function (c) { if (picked.indexOf(+c) !== -1) litreBox(+c).value = said[c]; });
      paint();
    });
    send.addEventListener('click', function () {
      if (!picked.length) {
        return toast(voice.files().length ? 'Please also tap the cows you milked.' : 'Please tap the cows you milked.', true);
      }
      var litres = {};
      picked.forEach(function (c) { litres[c] = litreBox(c).value; });
      var payload = { litres: litres, taskId: t.id, cows: picked, text: note.value, audios: voice.files() };
      var okMsg = picked.length === left.length ? 'All your cows are milked 🎉' : 'Saved ✅';
      submitTo(send, 'apiPlugin', ['milkcow', 'milk', payload], okMsg, refresh);
    });

    var grid = h('div', { class: 'cows' }, data.cows.map(function (c) {
      if (done.indexOf(c) !== -1) return h('div', { class: 'cow done' }, '✓ ' + c + (data.milk && data.milk[c] !== undefined ? ' · ' + data.milk[c] + 'L' : ''));
      return (buttons[c] = h('button', { class: 'cow', disabled: !canWork, onclick: function () { toggle(c); } }, String(c)));
    }));

    var about = h('select', {}, h('option', { value: '' }, 'Which cow?'), data.cows.map(function (c) { return h('option', { value: String(c) }, 'Cow ' + c); }));
    var aboutText = h('textarea', { rows: '2', placeholder: 'e.g. not eating, limping, less milk than usual' });
    var aboutVoice = voiceRecorder();
    var tell = h('button', { class: 'secondary block' }, '🔔 Tell my manager');
    tell.addEventListener('click', function () {
      if (!about.value) return toast('Please choose a cow.', true);
      if (!aboutText.value.trim() && !aboutVoice.files().length) return toast('Please write or record what you want to say.', true);
      submitTo(tell, 'apiPlugin', ['milkcow', 'note', { taskId: t.id, cow: Number(about.value), text: aboutText.value, audios: aboutVoice.files() }],
        'Your manager has been told', refresh);
    });

    var undo = canWork && done.length ? foldPanel('Tapped the wrong cow?', [
      h('p', { class: 'sub' }, 'Choose the cow that is not milked yet.'),
      h('div', { class: 'cows' }, done.map(function (c) {
        var b = h('button', { class: 'cow' }, String(c));
        b.addEventListener('click', function () {
          submitTo(b, 'apiPlugin', ['milkcow', 'undo', { taskId: t.id, cow: c }], 'Cow ' + c + ' is not milked', refresh);
        });
        return b;
      }))]) : null;

    var again = null;
    if (canWork && !left.length) {
      again = h('button', { class: 'primary block' }, 'Send for review again');
      again.addEventListener('click', function () {
        submitTo(again, 'apiPlugin', ['milkcow', 'send', { taskId: t.id }], 'Sent ✅', refresh);
      });
    }
    paint();
    return h('div', {},
      h('section', { class: 'panel' },
        h('h3', {}, '🐄 ' + done.length + ' of ' + data.cows.length + ' cows milked'),
        grid,
        canWork && left.length ? [amounts, note, voice.el, send] : null,
        again),
      canWork ? foldPanel('🔔 Something wrong with a cow?', [about, aboutText, aboutVoice.el, tell]) : null,
      undo);
  }
};