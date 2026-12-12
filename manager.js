'use strict';

/* =========================================================
 * TAR Manager: the app on the manager's phone.
 * ========================================================= */

var APP_NAME = 'TAR Manager';

function goHome() { showTeamDay(); }

function tabs() {
  if (!isManager()) return null;
  var item = function (id, label, fn) {
    return h('button', { class: App.tab === id ? 'active' : '', onclick: fn },
      h('span', { class: 'tab-icon' }, icon(id)), h('span', {}, label));
  };
  return h('nav', { class: 'tabs' },
    item('today', 'Today', showTeamDay),
    item('review', 'Review', showReview),
    item('new', 'New', showNewTask),
    item('plan', 'Plan', showPlan),
    item('team', 'Team', showTeam)
  );
}

/* ---------- Task screen: what the manager can do ---------- */

function reviewForm(t) {
  var comment = h('textarea', { rows: '2', placeholder: 'Comment (required if sending back)' });
  var approve = h('button', { class: 'primary' }, '✅ Approve');
  var reject = h('button', { class: 'danger' }, '↩ Send back');
  function decide(decision, btn) {
    if (decision === 'reject' && !comment.value.trim()) return toast('Please say what needs to be redone.', true);
    busy(btn, true);
    api('apiReview', t.id, decision, comment.value).then(function () {
      toast(decision === 'approve' ? 'Approved ✅' : 'Sent back for rework');
      showTask(t.id);
    }).catch(function (e) { busy(btn, false); toast(e.message, true); });
  }
  approve.addEventListener('click', function () { decide('approve', approve); });
  reject.addEventListener('click', function () { decide('reject', reject); });
  return h('section', { class: 'panel' }, h('h3', {}, 'Review proof'), comment,
    h('div', { class: 'row', style: 'margin-top:10px' }, approve, reject));
}

function overrideForm(t) {
  var btn = h('button', { class: 'secondary block' }, 'Move it back to ' + formatDay(t.lastMoveFromDay < App.today ? App.today : t.lastMoveFromDay));
  btn.addEventListener('click', function () {
    submitTo(btn, 'apiOverrideMove', [t.id], 'Move undone', function () { showTask(t.id); });
  });
  return h('section', { class: 'panel' },
    h('h3', {}, '📅 ' + t.assigneeName + ' moved this task'),
    h('p', { class: 'sub' }, 'From ' + formatDay(t.lastMoveFromDay) + ' to ' + formatDay(t.day) + ' · ' + t.lastMoveReason),
    btn);
}

function reassignForm(t, workers, today, repeat) {
  var others = workers.filter(function (w) { return w.id !== t.assigneeId || t.status === 'Declined'; });
  if (!others.length) return null;
  var who = h('select', {}, others.map(function (w) { return h('option', { value: w.id }, w.name); }));
  var day = h('input', { type: 'date', min: today, max: t.deadline || null, value: today });
  var series = h('input', { type: 'checkbox' });
  var btn = h('button', { class: 'primary block' }, 'Reassign');
  btn.addEventListener('click', function () {
    submitTo(btn, 'apiReassign', [t.id, who.value, day.value || today, series.checked], 'Task reassigned', function () { showTask(t.id); });
  });
  return foldPanel('👥 Reassign to someone else', [
    h('label', {}, 'Give it to'), who,
    h('label', {}, 'For which day'), day,
    repeat && repeat.active ? h('label', { class: 'checks' }, series, '🔁 Also give them the future repeats') : null,
    h('p', { class: 'sub' }, 'They will see the full history, including any proof sent so far.'),
    btn], t.status === 'Blocked' || t.status === 'Declined');
}

function deadlineForm(t, today) {
  var date = h('input', { type: 'date', min: today, value: t.deadline || '' });
  var btn = h('button', { class: 'secondary block' }, 'Save deadline');
  btn.addEventListener('click', function () {
    submitTo(btn, 'apiSetDeadline', [t.id, date.value], date.value ? 'Deadline set to ' + formatDay(date.value) : 'Deadline removed',
      function () { showTask(t.id); });
  });
  return foldPanel('⏰ Change the deadline', [
    h('p', { class: 'sub' }, 'Leave empty to remove it. If the task is planned later than the new deadline, it moves to the deadline day.'),
    date, btn], isOverdue(t));
}

function cancelForm(t) {
  var reason = h('input', { type: 'text', maxlength: '500', placeholder: 'Why? (optional)' });
  var btn = confirmTap(h('button', { class: 'danger block' }, 'Cancel this task'), function () {
    submitTo(btn, 'apiCancelTask', [t.id, reason.value], 'Task cancelled', goBack);
  });
  return foldPanel('✖ Cancel task', [h('p', { class: 'sub' }, 'The worker is told. The task stays in the history.'), reason, btn]);
}

function lockToggle(t) {
  var box = h('input', { type: 'checkbox', checked: t.locked });
  box.addEventListener('change', function () {
    box.disabled = true;
    api('apiSetLock', t.id, box.checked).then(function () {
      toast(box.checked ? 'Day fixed: the worker can’t move it' : 'The worker can move it again');
      box.disabled = false;
    }).catch(function (e) { box.checked = !box.checked; box.disabled = false; toast(e.message, true); });
  });
  return h('label', { class: 'checks', style: 'margin-top:12px' }, box, '🔒 Fix the day (the worker can’t move this task)');
}

/* ---------- Manager: Today ---------- */

/** One number in the summary at the top of Today. */
function stat(n, label, onTap) {
  var cls = 'stat' + (n ? ' has' : '');
  var inside = [h('strong', {}, String(n)), h('span', {}, label)];
  return onTap ? h('button', { class: cls, onclick: onTap }, inside) : h('div', { class: cls }, inside);
}

function showTeamDay() {
  App.tab = 'today';
  App.back = showTeamDay;
  openScreen('Today', 'apiTeamDay', [], function (d) {
    App.today = d.today;
    App.workers = d.workers;
    var groups = {};
    var order = [];
    d.workers.forEach(function (w) { groups[w.id] = { name: w.name, who: w, tasks: [] }; order.push(w.id); });
    d.tasks.forEach(function (t) {
      if (!groups[t.assigneeId]) { groups[t.assigneeId] = { name: t.assigneeName, tasks: [] }; order.push(t.assigneeId); }
      groups[t.assigneeId].tasks.push(t);
    });
    var openCount = d.tasks.filter(function (t) { return !isDone(t.status); }).length;
    render(topBar('Today'), h('main', { class: 'board' },
      brandHeader(),
      h('div', { class: 'stats' },
        stat(openCount, 'open'),
        stat(d.review.length, 'to review', showReview),
        stat(d.tasks.filter(function (t) { return t.carryOverCount > 0 && !isDone(t.status); }).length, 'carried over')),
      d.attention.length ? h('section', { class: 'group' },
        h('h3', {}, h('span', {}, 'Needs your decision'), h('span', {}, String(d.attention.length))),
        d.attention.map(function (t) { return taskCard(t, true); })) : null,
      d.moved.length ? h('section', { class: 'group' },
        h('h3', {}, h('span', {}, 'Moved by workers today'), h('span', {}, String(d.moved.length))),
        d.moved.map(function (t) { return taskCard(t, true); })) : null,
      order.length ? order.map(function (id) {
        var g = groups[id];
        var open = g.tasks.filter(function (t) { return !isDone(t.status); }).length;
        return h('section', { class: 'group' },
          personHeading(g.name, [farmChip(g.who && g.who.farm), open + ' open', callIcon(g.who)]),
          g.tasks.length ? g.tasks.map(function (t) { return taskCard(t, false); }) : h('div', { class: 'sub' }, 'No tasks today.'));
      }) : h('div', { class: 'empty' }, 'No workers yet. Add them in Team.'),
      h('button', { class: 'link', onclick: showTeamDay }, '↻ Refresh')
    ), tabs());
  }, showTeamDay);
}

/* ---------- Manager: Review ---------- */

function showReview() {
  App.tab = 'review';
  App.back = showReview;
  openScreen('Review', 'apiTeamDay', [], function (d) {
    App.today = d.today;
    render(topBar('Review'), h('main', { class: 'board' },
      d.review.length ? d.review.map(function (t) { return taskCard(t, true); })
        : h('div', { class: 'empty' }, 'Nothing waiting for review.'),
      h('button', { class: 'link', onclick: showReview }, '↻ Refresh')
    ), tabs());
  }, showReview);
}

/* ---------- Manager: New task ---------- */

function showNewTask() {
  App.tab = 'new';
  App.back = showTeamDay;
  if (App.workers.length && Date.now() - (App.bootAt || 0) < 5 * 60 * 1000) return renderNewTask();
  loading('New task');
  var nav = navCount;
  // Refresh "today" and the worker list first: the app may have been open since yesterday.
  api('apiBootstrap').then(function (b) {
    App.bootAt = Date.now();
    App.today = b.today;
    App.workers = b.workers || [];
    App.plugins = b.plugins || [];
    if (nav === navCount) renderNewTask();
  }).catch(function (e) { if (KEY && nav === navCount) showError(e, showNewTask); });
}

function renderNewTask() {
  if (!App.workers.length) {
    render(topBar('New task'), h('main', {},
      h('div', { class: 'empty' }, 'Add a worker first.'),
      h('button', { class: 'primary block', onclick: showTeam }, 'Go to Team')), tabs());
    return;
  }
  var title = h('input', { type: 'text', maxlength: '200', placeholder: 'e.g. Clean room 204' });
  var desc = h('textarea', { rows: '3', placeholder: 'Details (optional)' });
  var assignee = h('select', {}, App.workers.map(function (w) { return h('option', { value: w.id }, w.name); }));
  var day = h('input', { type: 'date', value: App.today, min: App.today });
  var deadline = h('input', { type: 'date', min: App.today });
  var priority = h('select', {}, App.priorities.map(function (p) {
    return h('option', { value: p, selected: p === 'Normal' }, p);
  }));
  var proofBoxes = App.proofTypes.map(function (p) {
    var box = h('input', { type: 'checkbox', value: p, checked: p === 'photo' });
    return { box: box, el: h('label', {}, box, PROOF_LABELS[p]) };
  });
  var lockBox = h('input', { type: 'checkbox' });
  var repeat = h('select', {}, Object.keys(REPEAT_LABELS).map(function (k) { return h('option', { value: k }, REPEAT_LABELS[k]); }));
  var repeatNote = h('p', { class: 'sub' });
  var dayLabel = h('label', {}, 'Day');
  function syncRepeat() {
    var on = !!repeat.value;
    deadline.disabled = on;
    if (on) deadline.value = '';
    dayLabel.textContent = on ? 'Starts on' : 'Day';
    repeatNote.textContent = on ? 'A new copy is created each matching day. A copy not done by the end of its day is marked Missed (it does not pile up).' : '';
  }
  repeat.addEventListener('change', syncRepeat);
  var photos = imagePicker('Add photo', false);
  var voice = voiceRecorder();
  var btn = h('button', { class: 'primary block' }, 'Assign task');

  btn.addEventListener('click', function () {
    if (!title.value.trim()) return toast('Please enter a title.', true);
    var payload = {
      title: title.value,
      description: desc.value,
      assigneeId: assignee.value,
      day: day.value || App.today,
      deadline: deadline.value,
      priority: priority.value,
      proofRequired: proofBoxes.filter(function (x) { return x.box.checked; }).map(function (x) { return x.box.value; }),
      images: photos.files(),
      audios: voice.files(),
      locked: lockBox.checked,
      repeat: repeat.value
    };
    busy(btn, true, 'Assigning…');
    api('apiCreateTask', payload).then(function (r) {
      toast(r.templateId ? (r.id ? 'Repeating task created ✅' : 'Repeating task saved: first copy on its next day ✅') : 'Task assigned ✅');
      showTeamDay();
    }).catch(function (e) { busy(btn, false); toast(e.message, true); });
  });

  var special = App.plugins.filter(function (p) { return PLUGINS[p.id] && PLUGINS[p.id].create; });
  render(topBar('New task'), h('main', {},
    special.length ? h('div', { class: 'seg' }, special.map(function (p) {
      return h('button', { onclick: function () {
        try { PLUGINS[p.id].create(); } catch (e) { toast(p.name + ' has a problem: ' + e.message, true); }
      } }, p.icon + ' ' + p.name);
    })) : null,
    h('label', {}, 'Task'), title,
    h('div', { class: 'row' },
      h('div', {}, h('label', {}, 'Assign to'), assignee),
      h('div', {}, dayLabel, day)),
    h('div', { class: 'row', style: 'margin-top:10px; align-items:flex-start' }, h('div', {}, voice.el), h('div', {}, photos.el)),
    h('label', {}, 'Proof required'), h('div', { class: 'checks' }, proofBoxes.map(function (x) { return x.el; })),
    foldPanel('More options', [
      h('label', {}, 'Details'), desc,
      h('div', { class: 'row' },
        h('div', {}, h('label', {}, 'Priority'), priority),
        h('div', {}, h('label', {}, 'Deadline (optional)'), deadline)),
      h('label', {}, 'Repeat'), repeat, repeatNote,
      h('div', { class: 'checks' }, h('label', {}, lockBox, '🔒 Fix the day (worker can’t move it; Urgent is always fixed)'))]),
    btn
  ), tabs());
}

/* ---------- Manager: Plan (end of day, week, repeating, reports) ---------- */

var PLAN_VIEWS = [
  ['eod', 'End of day'], ['week', 'Week'], ['repeat', 'Repeating'], ['reports', 'Reports'], ['plugins', 'Plugins']
];

function showPlan(view) {
  App.tab = 'plan';
  App.planView = typeof view === 'string' ? view : (App.planView || 'eod');
  App.back = showPlan;
  var v = App.planView;
  var fn = { eod: 'apiEndOfDay', week: 'apiWeek', repeat: 'apiListRepeating', reports: 'apiReports', plugins: 'apiPlugins' }[v];
  openScreen('Plan', fn, [], function (d) {
    var body = v === 'eod' ? endOfDayView(d) : v === 'week' ? weekView(d) : v === 'repeat' ? repeatingView(d) : v === 'plugins' ? pluginsView(d) : reportsView(d);
    render(topBar('Plan'), h('main', {},
      h('div', { class: 'seg' }, PLAN_VIEWS.map(function (x) {
        return h('button', { class: x[0] === v ? 'active' : '', onclick: function () { showPlan(x[0]); } }, x[1]);
      })),
      body,
      h('button', { class: 'link', onclick: function () { showPlan(v); } }, '↻ Refresh')
    ), tabs());
  }, function () { showPlan(v); });
}

function endOfDayView(d) {
  App.today = d.today;
  var total = d.workers.reduce(function (n, w) { return n + w.unfinished.length; }, 0);
  var intro = h('p', { class: 'sub' }, total
    ? total + ' unfinished. At ' + d.cutoffHour + ':00 they move to tomorrow with the same worker, unless you decide otherwise. Repeating tasks are marked Missed instead.'
    : 'Everything for today is done or waiting for review. 🎉');
  return [intro, d.workers.filter(function (w) { return w.unfinished.length; }).map(function (w) {
    var others = d.workers.filter(function (x) { return x.id !== w.id; });
    var bulk = null;
    if (others.length) {
      var who = h('select', {}, others.map(function (x) {
        return h('option', { value: x.id }, x.name + ' (' + x.tomorrowLoad + ' tomorrow)');
      }));
      var when = h('select', {}, h('option', { value: d.today }, 'Today'), h('option', { value: d.tomorrow }, 'Tomorrow'));
      var btn = h('button', { class: 'secondary block' }, 'Give all ' + w.unfinished.length + ' to them');
      btn.addEventListener('click', function () {
        submitTo(btn, 'apiBulkReassign', [w.id, who.value, when.value], 'Tasks reassigned', function () { showPlan('eod'); });
      });
      bulk = foldPanel('👥 Give all of ' + w.name + '’s unfinished tasks to…', [who, h('label', {}, 'For'), when,
        h('p', { class: 'sub' }, 'Tasks whose deadline would be missed stay with ' + w.name + '.'), btn]);
    }
    return h('section', { class: 'group' },
      personHeading(w.name, w.unfinished.length + ' left · ' + w.tomorrowLoad + ' tomorrow'),
      w.unfinished.map(function (t) { return taskCard(t, false); }),
      bulk);
  })];
}

function weekView(d) {
  if (!d.workers.length) return h('div', { class: 'empty' }, 'No workers yet.');
  var max = 1;
  d.workers.forEach(function (w) { w.days.forEach(function (x) { if (x.count > max) max = x.count; }); });
  var head = h('tr', {}, h('th', {}, ''), d.days.map(function (day, i) {
    if (i === 0) return h('th', {}, 'Today');
    var p = day.split('-').map(Number);
    var dt = new Date(p[0], p[1] - 1, p[2]);
    return h('th', {}, ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dt.getDay()] + ' ' + p[2]);
  }));
  var detail = h('div', {});
  var rows = d.workers.map(function (w) {
    return h('tr', {}, h('th', {}, w.name), w.days.map(function (x) {
      var level = x.count === 0 ? '' : x.count >= max * 0.75 && x.count > 2 ? 'busy' : 'some';
      return h('td', {}, h('button', { class: 'cell ' + level, onclick: function () {
        detail.innerHTML = '';
        detail.appendChild(h('section', { class: 'group' },
          h('h3', {}, h('span', {}, w.name + ' · ' + formatDay(x.day)), h('span', {}, x.count + ' task(s)')),
          x.tasks.map(function (t) { return taskCard(t, false); }),
          x.repeating.map(function (title) { return h('div', { class: 'card' }, h('span', { class: 'title' }, title), h('div', { class: 'meta' }, h('span', { class: 'chip' }, '🔁 Will be created that day'))); }),
          !x.count ? h('div', { class: 'sub' }, 'Nothing planned.') : null));
      } }, String(x.count)));
    }));
  });
  return [h('p', { class: 'sub' }, 'Open tasks per worker per day (today includes anything carried over). Tap a number to see the tasks.'),
    h('div', { class: 'scroll-x' }, h('table', { class: 'week' }, h('thead', {}, head), h('tbody', {}, rows))), detail];
}

function pluginsView(list) {
  return [h('p', { class: 'sub' }, 'A plugin adds a special kind of work. Turning one off hides its tasks but keeps its records.'),
    list.length ? list.map(function (p) {
      var set = function (on) {
        submitTo(btn, 'apiSetPlugin', [p.id, on], p.name + (on ? ' is on' : ' is off'), function () { showPlan('plugins'); });
      };
      var btn = p.enabled
        ? confirmTap(h('button', { class: 'link danger-text' }, 'Turn off'), function () { set(false); })
        : h('button', { class: 'primary block', onclick: function () { set(true); } }, 'Turn on');
      return h('div', { class: 'panel' },
        h('div', { class: 'card-top' }, h('span', { class: 'title' }, p.icon + ' ' + p.name),
          h('span', { class: 'chip' + (p.enabled ? ' ok' : '') }, p.enabled ? 'On' : 'Off')),
        h('p', { class: 'sub' }, p.description + (p.enabled ? ' To use it, go to ➕ New.' : '')),
        btn);
    }) : h('div', { class: 'empty' }, 'No plugins installed.')];
}

function repeatingView(list) {
  if (!list.length) return h('div', { class: 'empty' }, 'No repeating tasks. Create one from ➕ New and choose "Repeat".');
  return list.map(function (r) {
    var btn = confirmTap(h('button', { class: 'link danger-text' }, 'Stop repeating'), function () {
      submitTo(btn, 'apiStopRepeating', [r.id], 'Stopped. Copies already created stay.', function () { showPlan('repeat'); });
    });
    return h('div', { class: 'card' },
      h('div', { class: 'card-top' }, h('span', { class: 'title' }, r.title), priorityChip(r.priority)),
      h('div', { class: 'meta' }, h('span', { class: 'chip' }, '🔁 ' + r.schedule), h('span', { class: 'chip' }, '👤 ' + r.assigneeName),
        h('span', { class: 'chip' }, 'Since ' + formatDay(r.startDay))),
      btn);
  });
}

function reportsView(d) {
  var pct = function (x) { return x === null ? '–' : x + '%'; };
  var cols = [
    ['handled', 'Tasks'], ['done', 'Approved'], ['firstPassRate', 'Right first time', pct],
    ['carryOverRate', 'Carried over', pct], ['moves', 'Moved'], ['blocked', 'Blocked'],
    ['missed', 'Missed repeats'], ['handedOver', 'Given away'], ['covered', 'Covered for others']
  ];
  return [
    h('p', { class: 'sub' }, 'Last ' + d.days + ' days, per worker.'),
    d.workers.length ? h('div', { class: 'scroll-x' }, h('table', { class: 'report' },
      h('thead', {}, h('tr', {}, h('th', {}, ''), d.workers.map(function (w) { return h('th', {}, w.name); }))),
      h('tbody', {}, cols.map(function (c) {
        return h('tr', {}, h('th', {}, c[1]), d.workers.map(function (w) {
          return h('td', {}, c[2] ? c[2](w[c[0]]) : String(w[c[0]]));
        }));
      })))) : h('div', { class: 'empty' }, 'No workers yet.'),
    h('h3', {}, 'Top reasons for being blocked'),
    d.topBlockers.length ? h('ul', {}, d.topBlockers.map(function (b) { return h('li', {}, b.reason + ' · ' + b.count); }))
      : h('p', { class: 'sub' }, 'No blocks reported.')
  ];
}

/* ---------- Manager: Team ---------- */

function copyText(text, inputEl) {
  function fallback() {
    var fold = inputEl.closest('details'); // a hidden box can't be copied from
    if (fold) fold.open = true;
    inputEl.focus();
    inputEl.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) {}
    if (ok) toast('Copied'); else toast('Select the link and copy it.', true);
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(function () { toast('Copied'); }, fallback);
  } else {
    fallback();
  }
}

/**
 * A QR code for text of up to 106 letters (version 5, level L), or null if it is too long.
 * Made here on the phone, because the link is private and must not go to a QR website.
 * -> rows of true (dark) / false
 */
function qrCode(text) {
  if (!text || text.length > 106 || /[^\x20-\x7e]/.test(text)) return null;
  var N = 37, DATA = 108, EC = 26, i, j;
  // Data: byte mode, length, letters, end, filler
  var bits = '0100' + ('0000000' + text.length.toString(2)).slice(-8);
  for (i = 0; i < text.length; i++) bits += ('0000000' + text.charCodeAt(i).toString(2)).slice(-8);
  bits += '0000'.slice(0, DATA * 8 - bits.length);
  while (bits.length % 8) bits += '0';
  var bytes = bits.match(/.{8}/g).map(function (b) { return parseInt(b, 2); });
  for (i = 0; bytes.length < DATA; i++) bytes.push(i % 2 ? 17 : 236);
  // Error correction (Reed-Solomon)
  function times(a, b) {
    var z = 0;
    for (var k = 7; k >= 0; k--) { z = (z << 1) ^ ((z >> 7) * 0x11d); z ^= ((b >> k) & 1) * a; }
    return z;
  }
  var gen = [], root = 1;
  for (i = 0; i < EC; i++) gen.push(i === EC - 1 ? 1 : 0);
  for (i = 0; i < EC; i++) {
    for (j = 0; j < EC; j++) { gen[j] = times(gen[j], root); if (j + 1 < EC) gen[j] ^= gen[j + 1]; }
    root = times(root, 2);
  }
  var rest = gen.map(function () { return 0; });
  bytes.forEach(function (b) {
    var f = b ^ rest.shift();
    rest.push(0);
    gen.forEach(function (g, k) { rest[k] ^= times(g, f); });
  });
  var stream = bytes.concat(rest).map(function (b) { return ('0000000' + b.toString(2)).slice(-8); }).join('');
  // Fixed marks
  var m = [], fixed = [];
  for (i = 0; i < N; i++) { m.push([]); fixed.push([]); for (j = 0; j < N; j++) { m[i].push(false); fixed[i].push(false); } }
  function put(r, c, dark) { if (r >= 0 && c >= 0 && r < N && c < N) { m[r][c] = !!dark; fixed[r][c] = true; } }
  for (i = 0; i < N; i++) { put(6, i, i % 2 === 0); put(i, 6, i % 2 === 0); }
  [[3, 3], [3, N - 4], [N - 4, 3]].forEach(function (p) {
    for (var y = -4; y <= 4; y++) for (var x = -4; x <= 4; x++) {
      var d = Math.max(Math.abs(x), Math.abs(y));
      put(p[0] + y, p[1] + x, d !== 2 && d !== 4);
    }
  });
  for (i = -2; i <= 2; i++) for (j = -2; j <= 2; j++) put(30 + i, 30 + j, Math.max(Math.abs(i), Math.abs(j)) !== 1);
  // Level L, pattern 0
  var format = 0x77c4;
  function f(n) { return (format >> n) & 1; }
  for (i = 0; i <= 5; i++) put(i, 8, f(i));
  put(7, 8, f(6)); put(8, 8, f(7)); put(8, 7, f(8));
  for (i = 9; i < 15; i++) put(8, 14 - i, f(i));
  for (i = 0; i < 8; i++) put(8, N - 1 - i, f(i));
  for (i = 8; i < 15; i++) put(N - 15 + i, 8, f(i));
  put(N - 8, 8, true);
  // The data, in two-wide columns from the bottom right
  var n = 0;
  for (var right = N - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (var v = 0; v < N; v++) for (j = 0; j < 2; j++) {
      var col = right - j, row = ((right + 1) & 2) === 0 ? N - 1 - v : v;
      if (fixed[row][col]) continue;
      var dark = n < stream.length && stream[n] === '1';
      n++;
      m[row][col] = (row + col) % 2 === 0 ? !dark : dark;
    }
  }
  return m;
}

/** The QR code as a picture. */
function qrPicture(m) {
  var quiet = 4, dot = 8, size = (m.length + quiet * 2) * dot;
  var c = h('canvas', { width: size, height: size, role: 'img', 'aria-label': 'QR code to install TAR',
    style: 'display:block;width:min(100%,300px);margin:12px auto;border-radius:12px' });
  var g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, size, size);
  g.fillStyle = '#000';
  m.forEach(function (line, y) {
    line.forEach(function (dark, x) { if (dark) g.fillRect((x + quiet) * dot, (y + quiet) * dot, dot, dot); });
  });
  return c;
}

/** Ways to put TAR on this person's phone: a QR code and the phone's own Share menu. */
function installPanel(u) {
  var app = u.role === 'Worker' ? 'TAR Employee' : 'TAR Manager';
  var code = qrCode(u.link);
  var place = h('div', {});
  var showBtn = code ? h('button', { class: 'secondary', type: 'button', onclick: function () {
    if (place.firstChild) { place.textContent = ''; showBtn.textContent = 'QR code'; return; }
    place.appendChild(qrPicture(code));
    place.appendChild(h('p', { class: 'sub', style: 'text-align:center' },
      'Point ' + u.name + '’s phone camera at this code and tap the link. It is private: don’t print or post it.'));
    showBtn.textContent = 'Hide code';
  } }, 'QR code') : null;
  var sendBtn = u.link && navigator.share ? h('button', { class: 'secondary', type: 'button', onclick: function () {
    navigator.share({ title: app, text: u.name + ', open this link on your phone to install ' + app + '. It is only for you:', url: u.link })
      .catch(function (e) { if (e.name !== 'AbortError') toast('Could not send it here. Use Copy link instead.', true); });
  } }, 'Send link') : null;
  return showBtn || sendBtn ? [h('div', { class: 'row', style: 'margin-top:8px' }, sendBtn, showBtn), place] : null;
}

/* ---------- Farm watch (geofence) ---------- */

var WEEK_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function ago(iso) {
  var m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (!(m >= 0)) return '';
  if (m < 1) return 'just now';
  if (m < 60) return m + ' min ago';
  var hrs = Math.floor(m / 60);
  return hrs < 24 ? hrs + ' h ago' : formatTime(iso);
}

function clock(iso) {
  var d = new Date(iso);
  return isNaN(d) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function metres(m) { return m >= 1000 ? (m / 1000).toFixed(1) + ' km' : m + ' m'; }

/** One line saying where someone is: "On the farm · 3 min ago", "Outside the farm (740 m) since 10:42". */
function farmStatus(f, withMap) {
  if (!f || !f.on) return null;
  var text, cls = 'sub';
  if (!f.setUp) { text = '📍 Farm watch: not set up on their phone yet. Ask them to open TAR in the Android app.'; cls = 'notice warn'; }
  else if (f.state === 'out') { text = '⚠️ Outside the farm' + (f.dist !== null ? ' (' + metres(f.dist) + ' away)' : '') + ' since ' + clock(f.since); cls = 'notice bad'; }
  else if (f.state === 'off') { text = '⚠️ Location turned off since ' + clock(f.since); cls = 'notice bad'; }
  else if (f.state === 'silent') { text = '⚠️ Phone stopped reporting since ' + clock(f.since); cls = 'notice bad'; }
  else if (!f.onDuty) text = '📍 Off duty now (' + f.hours + ')';
  else if (f.state === 'in') text = '📍 On the farm · checked ' + ago(f.at);
  else if (f.state === 'nofix') text = '📍 No GPS signal (maybe indoors) · checked ' + ago(f.at);
  else text = '📍 Waiting for their phone to check in';
  var map = withMap && f.map && (f.state === 'out' || f.state === 'in' || f.state === 'nofix')
    ? h('button', { class: 'link', type: 'button', onclick: function () { openLink(f.map, '_blank'); } }, 'See on map') : null;
  return h('div', { class: cls, style: 'margin-top:8px' }, text, map ? ' · ' : null, map);
}

/** A red chip for Today, only when something is wrong. */
function farmChip(f) {
  if (!f || !f.on || !f.setUp) return null;
  var t = f.state === 'out' ? '⚠️ Outside farm' : f.state === 'off' ? '⚠️ Location off' : f.state === 'silent' ? '⚠️ Phone silent' : '';
  return t ? h('span', { class: 'chip bad', style: 'margin-right:6px' }, t) : null;
}

/** Days and hours this employee works (and is watched). No days ticked = farm watch off. */
function workForm(u) {
  var f = u.farm;
  var boxes = WEEK_DAYS.map(function (name, i) {
    return h('input', { type: 'checkbox', checked: f.days.indexOf(i) !== -1, 'aria-label': name });
  });
  var start = h('input', { type: 'time', value: f.start });
  var end = h('input', { type: 'time', value: f.end });
  var save = h('button', { class: 'secondary', type: 'button' }, 'Save');
  save.addEventListener('click', function () {
    var days = boxes.map(function (b, i) { return b.checked ? i : -1; }).filter(function (i) { return i !== -1; });
    var tz = '';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
    busy(save, true);
    api('apiSetWork', u.id, { days: days, start: start.value, end: end.value, tz: tz }).then(function (res) {
      toast(days.length ? 'Work days saved. Farm watch is on for those hours.' : 'Farm watch is off for ' + u.name);
      renderTeam(res);
    }).catch(function (e) { busy(save, false); toast(e.message, true); });
  });
  return h('details', { style: 'margin-top:4px' },
    h('summary', {}, '📍 Work days and farm watch' + (f.on ? ': ' + f.hours : ': off')),
    h('p', { class: 'sub' }, 'During these days and hours, TAR on ' + u.name + '’s Android phone checks they are inside the farm area. ' +
      'If they leave it, turn off location, or their phone stops reporting, you get an alarm. Untick all days to turn it off.'),
    h('div', { class: 'row', style: 'flex-wrap:wrap;gap:6px 14px' }, WEEK_DAYS.map(function (name, i) {
      return h('label', { class: 'hk-chore', style: 'border:0;min-height:40px;gap:6px' }, boxes[i], name);
    })),
    h('div', { class: 'row', style: 'margin-top:8px;align-items:center' }, h('span', {}, 'From'), start, h('span', {}, 'to'), end, save));
}

/** The farm's middle and size. */
function farmAreaPanel(a) {
  var place = h('input', { type: 'text', maxlength: '2000', placeholder: 'Paste a Google Maps link, or: latitude, longitude' });
  var feet = h('input', { type: 'number', min: '150', max: '50000', step: '50', value: a ? String(a.feet) : '1300', style: 'max-width:130px' });
  var here = h('button', { class: 'secondary', type: 'button' }, '📍 Use my location');
  here.addEventListener('click', function () {
    if (!navigator.geolocation) return toast('This device can’t give its location.', true);
    busy(here, true, 'Finding you…');
    navigator.geolocation.getCurrentPosition(function (p) {
      busy(here, false);
      place.value = p.coords.latitude.toFixed(7) + ', ' + p.coords.longitude.toFixed(7);
      toast('Got it (accurate to ' + Math.round(p.coords.accuracy) + ' m). Now tap Save.');
    }, function (e) {
      busy(here, false);
      toast('Could not get your location: ' + (e.message || 'blocked'), true);
    }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  });
  var save = h('button', { class: 'primary', type: 'button' }, 'Save');
  save.addEventListener('click', function () {
    if (!place.value.trim()) return toast('Paste a Google Maps link to the farm, or tap Use my location.', true);
    var tz = '';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
    busy(save, true);
    api('apiFarmArea', { place: place.value, feet: Number(feet.value), tz: tz }).then(function (res) {
      toast('Farm area saved');
      renderTeam(res);
    }).catch(function (e) { busy(save, false); toast(e.message, true); });
  });
  return h('details', { class: 'panel whole' },
    h('summary', {}, h('strong', {}, '📍 Farm area'), a ? ' · ' + a.feet + ' ft (' + a.radius + ' m) around the farm' : ' · not set'),
    a ? h('p', { class: 'sub' }, 'Middle: ' + a.lat.toFixed(5) + ', ' + a.lng.toFixed(5) + ' · ',
      h('button', { class: 'link', type: 'button', onclick: function () { openLink(a.map, '_blank'); } }, 'See on map')) : null,
    h('label', {}, 'Middle of the farm'), place, h('div', { style: 'margin-top:8px' }, here),
    h('label', {}, 'How far around it (feet)'), feet,
    h('div', { style: 'margin-top:10px' }, save));
}

function showTeam() {
  App.tab = 'team';
  App.back = showTeam;
  openScreen('Team', 'apiListTeam', [], renderTeam, showTeam);
}

function renderTeam(d) {
  App.workers = d.users.filter(function (u) { return u.role === 'Worker'; });
  var name = h('input', { type: 'text', maxlength: '80', placeholder: 'Worker name, e.g. Mr. A' });
  var addBtn = h('button', { class: 'primary' }, 'Add');
  addBtn.addEventListener('click', function () {
    if (!name.value.trim()) return toast('Please enter a name.', true);
    busy(addBtn, true);
    api('apiAddWorker', name.value).then(function (res) { toast('Worker added'); renderTeam(res); })
      .catch(function (e) { busy(addBtn, false); toast(e.message, true); });
  });

  var cards = d.users.map(function (u) {
    var linkInput = h('input', { type: 'text', readonly: true, class: 'linkbox', value: u.link || '(set webAppUrl first)' });
    var copyBtn = h('button', { class: 'secondary', onclick: function () { copyText(u.link, linkInput); } }, 'Copy link');
    var telInput = h('input', { type: 'tel', maxlength: '40', placeholder: '+ country code and number', value: u.tel || '' });
    var telBtn = h('button', { class: 'secondary', type: 'button', onclick: function () {
      busy(telBtn, true);
      api('apiSetPhone', u.id, telInput.value).then(function (res) { toast('Phone number saved'); renderTeam(res); })
        .catch(function (e) { busy(telBtn, false); toast(e.message, true); });
    } }, 'Save');
    var addTel = u.tel ? null : h('button', { class: 'link', type: 'button', onclick: function () {
      telInput.closest('details').open = true;
      telInput.focus();
    } }, '📞 Add phone number');
    var resetBtn = confirmTap(h('button', { class: 'secondary' }, 'New link'), function () {
      api('apiResetLink', u.id).then(function (res) {
        if (res.newKey) { KEY = res.newKey; storeSet(KEY_STORE, KEY); toast('Your link changed. Save the new one.'); }
        else toast('New link created. The old one no longer works.');
        renderTeam(res);
      }).catch(function (e) { toast(e.message, true); });
    });
    var removeBtn = u.role === 'Worker' ? confirmTap(h('button', { class: 'danger' }, 'Remove'), function () {
      api('apiDeactivate', u.id).then(function (res) { toast('Removed'); renderTeam(res); })
        .catch(function (e) { toast(e.message, true); });
    }) : null;
    return h('div', { class: 'panel' },
      h('div', { class: 'card-top person' }, avatar(u.name), h('span', { class: 'title' }, u.name), h('span', { class: 'chip' }, u.role)),
      h('div', { class: 'row', style: 'margin-top:8px' }, copyBtn),
      installPanel(u),
      u.id === App.me.id ? null : callRow(u),
      addTel,
      u.farm ? farmStatus(u.farm, true) : null,
      u.farm ? workForm(u) : null,
      h('details', { style: 'margin-top:4px' }, h('summary', {}, 'Phone, link and notifications'),
        h('label', {}, u.role === 'Worker' ? 'Phone number (so you can call them)' : 'Your phone number (your employees will see it)'),
        h('div', { class: 'row' }, telInput, telBtn),
        h('label', {}, (u.role === 'Worker' ? 'TAR Employee' : 'TAR Manager') + ' link (private — open it on their phone, then add to home screen)'), linkInput,
        h('label', {}, 'Notifications'),
        h('div', { class: 'sub' }, u.phones
          ? '🔔 On (' + u.phones + (u.phones === 1 ? ' device)' : ' devices)')
          : '🔕 Off. Open the link above on their phone, install TAR and tap Turn on.'),
        h('label', {}, 'Backup: in the ntfy app, subscribe to this channel'),
        h('div', { class: 'sub' }, u.ntfyChannel + '  (server: ' + d.ntfyServer + ')'),
        h('div', { class: 'row', style: 'margin-top:10px' }, resetBtn, removeBtn)));
  });

  render(topBar('Team'), h('main', { class: 'board' },
    d.appUrlSet ? null : h('div', { class: 'notice warn' },
      'Links can’t be made yet: put the web app’s /exec URL into Settings → webAppUrl in the data spreadsheet.'),
    h('section', { class: 'panel whole' }, h('h3', {}, 'Add a worker'), h('div', { class: 'row' }, name, addBtn)),
    farmAreaPanel(d.farmArea),
    cards
  ), tabs());
}

'use strict';

/* PLUGIN: Cattle Attendance, in TAR Manager. */

var ATTENDANCE_LABELS = { present: 'Present', missing: 'Missing', sick: 'Sick' };

function attendanceTabs(active) {
  return h('div', { class: 'seg' },
    h('button', { class: active === 'assign' ? 'active' : '', onclick: function () { PLUGINS.attendance.create(); } }, 'Assign'),
    h('button', { class: active === 'register' ? 'active' : '', onclick: function () { attendanceRegister(); } }, 'Register'));
}

/** Every cow's attendance on one day. */
function attendanceRegister(day) {
  App.back = showNewTask;
  loading('Attendance register');
  var nav = navCount;
  api('apiPlugin', 'attendance', 'register', { day: day || '' }).then(function (d) {
    if (nav !== navCount) return;
    var pick = h('input', { type: 'date', value: d.day, max: d.today });
    pick.addEventListener('change', function () { if (pick.value) attendanceRegister(pick.value); });

    var rank = { Morning: 0, Evening: 1 };
    var rounds = [];
    var cows = {};
    var add = function (x, status) {
      if (rounds.indexOf(x.round) === -1) rounds.push(x.round);
      cows[x.cow] = cows[x.cow] || {};
      if (!cows[x.cow][x.round] || status) cows[x.cow][x.round] = status;
    };
    d.unchecked.forEach(function (x) { add(x, ''); });
    d.marks.forEach(function (x) { add(x, x.status); });
    rounds.sort(function (a, b) {
      var ra = rank.hasOwnProperty(a) ? rank[a] : 2, rb = rank.hasOwnProperty(b) ? rank[b] : 2;
      return ra - rb || (a < b ? -1 : 1);
    });
    var numbers = Object.keys(cows).map(Number).sort(function (a, b) { return a - b; });
    var which = function (status) {
      return numbers.filter(function (c) { return rounds.some(function (r) { return cows[c][r] === status; }); });
    };
    var lines = [['Missing', which('missing')], ['Sick', which('sick')], ['Not checked yet', which('')]]
      .filter(function (x) { return x[1].length; });

    render(topBar('Attendance register', showNewTask), h('main', {},
      attendanceTabs('register'),
      h('label', {}, 'Day'), pick,
      !numbers.length ? h('div', { class: 'empty' }, 'No attendance on this day.') : [
        lines.length ? lines.map(function (x) {
          return h('div', { class: 'notice warn' }, h('strong', {}, x[0] + ': '), 'cow ' + x[1].join(', '));
        }) : h('div', { class: 'notice ok' }, 'All ' + numbers.length + ' cows are present.'),
        h('div', { class: 'scroll-x' }, h('table', { class: 'report' },
          h('thead', {}, h('tr', {}, h('th', {}, 'Cow'), rounds.map(function (r) { return h('th', {}, r || 'Attendance'); }))),
          h('tbody', {}, numbers.map(function (c) {
            return h('tr', {}, h('th', {}, String(c)), rounds.map(function (r) {
              var s = cows[c][r];
              return h('td', { class: s ? 'att-' + s : '' }, s === undefined ? '' : s ? ATTENDANCE_LABELS[s] : '–');
            }));
          }))))],
      d.notes.length ? [h('h3', {}, 'Notes'), d.notes.map(function (n) {
        return h('div', { class: 'panel' },
          h('div', { class: 'sub' }, n.employee + ' · ' + formatTime(n.at)),
          n.text ? h('p', { class: 'desc' }, n.text) : null,
          n.voiceIds.map(mediaAudio));
      })] : null,
      h('button', { class: 'link', onclick: function () { attendanceRegister(d.day); } }, '↻ Refresh')
    ), tabs());
  }).catch(function (e) { if (KEY && nav === navCount) showError(e, function () { attendanceRegister(day); }); });
}

PLUGINS.attendance = {
  progress: function (t) {
    var data = t.plugin.data;
    return data.cows.length ? Object.keys(data.marks || {}).length / data.cows.length : 0;
  },

  /** New → 🐂 Cattle Attendance */
  create: function () {
    App.back = showNewTask;
    var saved = {};
    try { saved = JSON.parse(storeGet('tar.attendance') || storeGet('tar.milkcow') || '{}'); } catch (e) {}
    var from = h('input', { type: 'number', min: '1', inputmode: 'numeric', value: saved.from || '1' });
    var to = h('input', { type: 'number', min: '1', inputmode: 'numeric', value: saved.to || '', placeholder: 'e.g. 22' });
    var people = App.workers.map(function (w) {
      var box = h('input', { type: 'checkbox', checked: true });
      return { w: w, box: box, el: h('label', {}, box, w.name) };
    });
    var rounds = { 'Once a day': [''], 'Morning and evening': ['Morning', 'Evening'], 'Morning': ['Morning'], 'Evening': ['Evening'] };
    var round = h('select', {}, optionsOf(Object.keys(rounds)));
    var day = h('input', { type: 'date', value: App.today, min: App.today });
    var repeat = h('select', {}, Object.keys(REPEAT_LABELS).map(function (k) { return h('option', { value: k }, REPEAT_LABELS[k]); }));
    var note = h('textarea', { rows: '2', placeholder: 'Instructions (optional)' });
    var split = h('div', { class: 'panel' });
    var btn = h('button', { class: 'primary block' }, 'Assign attendance');

    function chosen() { return people.filter(function (p) { return p.box.checked; }); }
    function paint() {
      var a = Number(from.value), b = Number(to.value), who = chosen();
      split.innerHTML = '';
      split.appendChild(h('strong', {}, 'Who checks which cows'));
      if (!(a >= 1 && b >= a) || !who.length || who.length > b - a + 1) {
        split.appendChild(h('p', { class: 'sub' }, 'Enter the cow numbers and choose the employees.'));
        return;
      }
      var total = b - a + 1, start = a;
      who.forEach(function (p, i) {
        var size = Math.floor(total / who.length) + (i < total % who.length ? 1 : 0);
        split.appendChild(h('div', {}, p.w.name + ': cows ' + start + (size > 1 ? '–' + (start + size - 1) : '') + ' (' + size + ')'));
        start += size;
      });
    }
    [from, to].forEach(function (x) { x.addEventListener('input', paint); });
    people.forEach(function (p) { p.box.addEventListener('change', paint); });
    paint();

    btn.addEventListener('click', function () {
      if (!to.value) return toast('Please enter the last cow number.', true);
      if (!chosen().length) return toast('Please choose at least one employee.', true);
      submitTo(btn, 'apiPlugin', ['attendance', 'create', {
        from: Number(from.value), to: Number(to.value), workerIds: chosen().map(function (p) { return p.w.id; }),
        day: day.value || App.today, labels: rounds[round.value], repeat: repeat.value, note: note.value
      }], 'Attendance assigned ✅', function () {
        storeSet('tar.attendance', JSON.stringify({ from: from.value, to: to.value }));
        showTeamDay();
      });
    });

    render(topBar('Cattle Attendance', showNewTask), h('main', {},
      attendanceTabs('assign'),
      h('div', { class: 'row' },
        h('div', {}, h('label', {}, 'First cow number'), from),
        h('div', {}, h('label', {}, 'Last cow number'), to)),
      h('label', {}, 'Employees'), h('div', { class: 'checks' }, people.map(function (p) { return p.el; })),
      split,
      h('label', {}, 'When'), round,
      h('div', { class: 'row' },
        h('div', {}, h('label', {}, 'Day'), day),
        h('div', {}, h('label', {}, 'Repeat'), repeat)),
      foldPanel('Instructions (optional)', [note]),
      btn), tabs());
  },

  /** On the task screen */
  task: function (t) {
    var data = t.plugin.data;
    var marks = data.marks || {};
    return h('section', { class: 'panel' },
      h('h3', {}, '🐂 ' + Object.keys(marks).length + ' of ' + data.cows.length + ' cows checked'),
      h('div', { class: 'att-grid' }, data.cows.map(function (c) {
        return h('div', { class: 'att ' + (marks[c] || '') }, String(c), marks[c] ? h('small', {}, ATTENDANCE_LABELS[marks[c]]) : null);
      })));
  }
};

'use strict';

/* PLUGIN: Housekeeping, in TAR Manager. */

// The basic chores. The manager adds the rest (kept on the server).
var HOUSEKEEPING_CHORES = ['Sweep', 'Mop', 'Dust', 'Empty bins'];

function housekeepingDone(data, i) { return ((data.ticks || {})[i] || []).length === data.chores.length; }

/** One room per line; "Room 101-103" means Room 101, Room 102, Room 103. */
function housekeepingRooms(text) {
  var out = [];
  String(text || '').split(/\n|,/).forEach(function (line) {
    line = line.trim();
    if (!line) return;
    var m = /^(.*?)(\d+)\s*(?:-|–|to)\s*(\d+)$/.exec(line);
    if (m && +m[3] >= +m[2] && m[3] - m[2] < 200) {
      for (var n = +m[2]; n <= +m[3]; n++) out.push(m[1] + n);
    } else out.push(line);
  });
  var seen = {};
  return out.filter(function (x) { var k = ' ' + x.toLowerCase(); if (seen[k]) return false; return (seen[k] = true); });
}

function housekeepingTabs(active) {
  return h('div', { class: 'seg' },
    h('button', { class: active === 'assign' ? 'active' : '', onclick: function () { PLUGINS.housekeeping.create(); } }, 'Assign rooms'),
    h('button', { class: active === 'log' ? 'active' : '', onclick: function () { housekeepingLog(); } }, 'Cleaning log'));
}

/** What was cleaned on one day, with photos, and the problems reported. */
function housekeepingLog(day) {
  App.back = showNewTask;
  loading('Cleaning log');
  var nav = navCount;
  api('apiPlugin', 'housekeeping', 'log', { day: day || '' }).then(function (d) {
    if (nav !== navCount) return;
    var pick = h('input', { type: 'date', value: d.day, max: d.today });
    pick.addEventListener('change', function () { if (pick.value) housekeepingLog(pick.value); });
    var entry = function (x, title) {
      return h('div', { class: 'panel' },
        h('strong', {}, title), h('div', { class: 'sub' }, x.employee + ' · ' + formatTime(x.at)),
        x.note ? h('p', { class: 'desc' }, x.note) : null,
        x.imageIds.map(mediaImage), x.voiceIds.map(mediaAudio));
    };
    render(topBar('Cleaning log', showNewTask), h('main', {},
      housekeepingTabs('log'),
      h('label', {}, 'Day'), pick,
      d.problems.length ? [h('h3', {}, 'Problems reported'), d.problems.map(function (x) { return entry(x, '🔔 ' + x.room); })] : null,
      h('h3', {}, 'Rooms cleaned'),
      d.rooms.length ? d.rooms.map(function (x) { return entry(x, (x.finished ? '✓ ' : '') + x.room + (x.finished ? '' : ' · so far: ' + x.chores)); })
        : h('div', { class: 'empty' }, 'No rooms cleaned on this day.'),
      h('button', { class: 'link', onclick: function () { housekeepingLog(d.day); } }, '↻ Refresh')
    ), tabs());
  }).catch(function (e) { if (KEY && nav === navCount) showError(e, function () { housekeepingLog(day); }); });
}

PLUGINS.housekeeping = {
  progress: function (t) {
    var d = t.plugin.data;
    return d.areas.length ? d.areas.filter(function (_, i) { return housekeepingDone(d, i); }).length / d.areas.length : 0;
  },

  /** New → 🧹 Housekeeping */
  create: function () {
    App.back = showNewTask;
    var saved = {};
    try { saved = JSON.parse(storeGet('tar.housekeeping') || '{}'); } catch (e) {}
    var rooms = h('textarea', { rows: '3', value: saved.rooms || '', placeholder: 'One per line, e.g.\nRoom 101-105\nKitchen' });
    var boxes = [];
    var ticked = saved.chores || HOUSEKEEPING_CHORES.slice(0, 3);
    var chores = h('div', {});
    function addChore(name, on, own) {
      var box = h('input', { type: 'checkbox', checked: on });
      var item = { name: name, box: box };
      boxes.push(item);
      var row = h('div', { class: 'hk-row' }, h('label', {}, box, name));
      if (own) {
        var gone = confirmTap(h('button', { class: 'link danger-text', type: 'button' }, 'Remove'), function () {
          api('apiPlugin', 'housekeeping', 'chores', { remove: name }).then(function () {
            boxes.splice(boxes.indexOf(item), 1);
            row.remove();
          }).catch(function (e) { toast(e.message, true); });
        });
        row.appendChild(gone);
      }
      chores.appendChild(row);
    }
    function find(name) { return boxes.filter(function (b) { return b.name.toLowerCase() === name.toLowerCase(); })[0]; }
    HOUSEKEEPING_CHORES.forEach(function (c) { addChore(c, ticked.indexOf(c) !== -1); });
    var waiting = h('p', { class: 'sub' }, 'Loading your own chores…');
    function loadOwn() {
      api('apiPlugin', 'housekeeping', 'chores', {}).then(function (list) {
        waiting.remove();
        list.forEach(function (c) { if (!find(c)) addChore(c, ticked.indexOf(c) !== -1, true); });
      }).catch(function (e) { waiting.textContent = 'Could not load your own chores: ' + e.message; });
    }
    loadOwn();

    var extra = h('input', { type: 'text', maxlength: '60', placeholder: 'Add a chore, e.g. Clean windows' });
    var addBtn = h('button', { class: 'secondary', type: 'button', onclick: function () { addTyped(); } }, 'Add');
    /** Adds the typed chore, ticked, and remembers it for next time. */
    function takeExtra() {
      var name = extra.value.trim();
      if (!name) return Promise.resolve();
      var same = find(name);
      if (same) { same.box.checked = true; extra.value = ''; return Promise.resolve(); }
      busy(addBtn, true);
      return api('apiPlugin', 'housekeeping', 'chores', { add: name }).then(function () {
        busy(addBtn, false);
        extra.value = '';
        if (!find(name)) addChore(name, true, true);
      }, function (e) { busy(addBtn, false); throw e; });
    }
    function addTyped() { return takeExtra().catch(function (e) { toast(e.message, true); }); }

    var people = App.workers.map(function (w) {
      var box = h('input', { type: 'checkbox', checked: true });
      return { w: w, box: box, el: h('label', {}, box, w.name) };
    });
    var photo = h('input', { type: 'checkbox', checked: saved.photo !== false });
    var day = h('input', { type: 'date', value: App.today, min: App.today });
    var repeat = h('select', {}, Object.keys(REPEAT_LABELS).map(function (k) { return h('option', { value: k }, REPEAT_LABELS[k]); }));
    var note = h('textarea', { rows: '2', placeholder: 'Instructions (optional)' });
    var split = h('div', { class: 'panel' });
    var btn = h('button', { class: 'primary block' }, 'Assign the rooms');

    function chosen() { return people.filter(function (p) { return p.box.checked; }); }
    function paint() {
      var list = housekeepingRooms(rooms.value), who = chosen();
      split.innerHTML = '';
      split.appendChild(h('strong', {}, 'Who cleans what'));
      if (!list.length || !who.length || who.length > list.length) {
        split.appendChild(h('p', { class: 'sub' }, who.length > list.length && list.length
          ? 'There are more employees than rooms. Untick some employees.' : 'Enter the rooms and choose the employees.'));
        return;
      }
      var start = 0;
      who.forEach(function (p, i) {
        var size = Math.floor(list.length / who.length) + (i < list.length % who.length ? 1 : 0);
        split.appendChild(h('div', {}, p.w.name + ': ' + list.slice(start, start + size).join(', ')));
        start += size;
      });
    }
    rooms.addEventListener('input', paint);
    people.forEach(function (p) { p.box.addEventListener('change', paint); });
    paint();

    btn.addEventListener('click', function () {
      // A chore typed but not added yet still counts.
      if (!extra.value.trim()) return assign();
      busy(btn, true);
      takeExtra().then(function () { busy(btn, false); assign(); },
        function (e) { busy(btn, false); toast(e.message, true); });
    });
    function assign() {
      var list = housekeepingRooms(rooms.value);
      var todo = boxes.filter(function (b) { return b.box.checked; }).map(function (b) { return b.name; });
      if (!list.length) return toast('Please enter at least one room.', true);
      if (!todo.length) return toast('Please choose at least one chore.', true);
      if (!chosen().length) return toast('Please choose at least one employee.', true);
      submitTo(btn, 'apiPlugin', ['housekeeping', 'create', {
        areas: list, chores: todo, photo: photo.checked, workerIds: chosen().map(function (p) { return p.w.id; }),
        day: day.value || App.today, repeat: repeat.value, note: note.value
      }], 'Rooms assigned ✅', function () {
        storeSet('tar.housekeeping', JSON.stringify({ rooms: rooms.value, chores: todo, photo: photo.checked }));
        showTeamDay();
      });
    }

    render(topBar('Housekeeping', showNewTask), h('main', {},
      housekeepingTabs('assign'),
      h('label', {}, 'Rooms and areas (one per line)'), rooms,
      h('label', {}, 'Chores in every room'), chores, waiting,
      h('div', { class: 'row', style: 'margin-top:8px' }, extra, addBtn),
      h('div', { class: 'checks' }, h('label', {}, photo, 'Photo needed for each room')),
      h('label', {}, 'Employees'), h('div', { class: 'checks' }, people.map(function (p) { return p.el; })),
      split,
      h('div', { class: 'row' },
        h('div', {}, h('label', {}, 'Day'), day),
        h('div', {}, h('label', {}, 'Repeat'), repeat)),
      foldPanel('Instructions (optional)', [note]),
      btn), tabs());
  },

  /** On the task screen */
  task: function (t) {
    var d = t.plugin.data;
    var doneCount = d.areas.filter(function (_, i) { return housekeepingDone(d, i); }).length;
    return h('section', { class: 'panel' },
      h('h3', {}, '🧹 ' + doneCount + ' of ' + d.areas.length + ' rooms done'),
      d.areas.map(function (room, i) {
        var ticks = (d.ticks || {})[i] || [];
        return h('div', { style: 'padding:6px 0' },
          h('strong', {}, (housekeepingDone(d, i) ? '✓ ' : '○ ') + room), ' ',
          h('span', { class: 'sub' }, housekeepingDone(d, i) ? 'done' : 'left: ' + d.chores.filter(function (_, n) { return ticks.indexOf(n) === -1; }).join(', ')));
      }));
  }
};

'use strict';

/* PLUGIN: Milk Cow, in TAR Manager. */

function milkCowTabs(active) {
  return h('div', { class: 'seg' },
    h('button', { class: active === 'assign' ? 'active' : '', onclick: function () { PLUGINS.milkcow.create(); } }, '🐄 Assign cows'),
    h('button', { class: active === 'account' ? 'active' : '', onclick: function () { milkCowAccount(); } }, '📒 Milk account'));
}

/** How much each cow gave on one day: morning, evening, total, and any notes. */
function milkCowAccount(day) {
  App.back = showNewTask;
  loading('Milk account');
  var nav = navCount;
  api('apiPlugin', 'milkcow', 'account', { day: day || '' }).then(function (d) {
    if (nav !== navCount) return;
    var pick = h('input', { type: 'date', value: d.day, max: d.today });
    pick.addEventListener('change', function () { if (pick.value) milkCowAccount(pick.value); });

    var rank = { Morning: 0, Evening: 1 };
    var columns = [];
    var cows = {};
    d.milked.forEach(function (r) {
      if (columns.indexOf(r.milking) === -1) columns.push(r.milking);
      cows[r.cow] = cows[r.cow] || {};
      var cell = cows[r.cow][r.milking] = cows[r.cow][r.milking] || { litres: null };
      if (r.litres !== null) cell.litres = (cell.litres || 0) + r.litres;
    });
    columns.sort(function (a, b) {
      var ra = rank.hasOwnProperty(a) ? rank[a] : 2, rb = rank.hasOwnProperty(b) ? rank[b] : 2;
      return ra - rb || (a < b ? -1 : 1);
    });
    var numbers = Object.keys(cows).map(Number).sort(function (a, b) { return a - b; });
    var round = function (n) { return Math.round(n * 100) / 100; };
    var sum = function (list, col) {
      return round(list.reduce(function (n, c) { var x = cows[c][col]; return n + (x && x.litres || 0); }, 0));
    };
    var rowTotal = function (c) { return round(columns.reduce(function (n, col) { return n + sum([c], col); }, 0)); };
    var total = round(numbers.reduce(function (n, c) { return n + rowTotal(c); }, 0));

    render(topBar('📒 Milk account', showNewTask), h('main', {},
      milkCowTabs('account'),
      h('label', {}, 'Day'), pick,
      !numbers.length ? h('div', { class: 'empty' }, 'No cows milked on this day.') : [
        h('p', { class: 'sub' }, numbers.length + ' cow(s) milked · ' + total + ' litres in total. ✓ = milked, amount not entered.'),
        h('div', { class: 'scroll-x' }, h('table', { class: 'report' },
          h('thead', {}, h('tr', {}, h('th', {}, 'Cow'), columns.map(function (c) { return h('th', {}, c || 'Milk'); }), h('th', {}, 'Total'))),
          h('tbody', {}, numbers.map(function (c) {
            return h('tr', {}, h('th', {}, String(c)), columns.map(function (col) {
              var x = cows[c][col];
              return h('td', {}, !x ? '–' : x.litres === null ? '✓' : round(x.litres) + ' L');
            }), h('td', {}, h('strong', {}, rowTotal(c) + ' L')));
          }), h('tr', {}, h('th', {}, 'All'), columns.map(function (col) { return h('td', {}, h('strong', {}, sum(numbers, col) + ' L')); }),
            h('td', {}, h('strong', {}, total + ' L'))))))],
      h('h3', {}, 'Notes'),
      d.notes.length ? d.notes.map(function (n) {
        return h('div', { class: 'panel' },
          h('div', { class: 'sub' }, (n.alert ? '🔔 ' : '') + 'Cow ' + n.cows + ' · ' + n.employee + ' · ' + formatTime(n.at)),
          n.text ? h('p', { class: 'desc' }, n.text) : null,
          n.voiceIds.map(mediaAudio));
      }) : h('p', { class: 'sub' }, 'No notes on this day.'),
      h('button', { class: 'link', onclick: function () { milkCowAccount(d.day); } }, '↻ Refresh')
    ), tabs());
  }).catch(function (e) { if (KEY && nav === navCount) showError(e, function () { milkCowAccount(day); }); });
}

PLUGINS.milkcow = {
  /** How full the bar on the task card is */
  progress: function (t) {
    var data = t.plugin.data;
    return data.cows.length ? (data.done || []).length / data.cows.length : 0;
  },

  /** New → 🐄 Milk Cow */
  create: function () {
    App.back = showNewTask;
    var saved = {};
    try { saved = JSON.parse(storeGet('tar.milkcow') || '{}'); } catch (e) {}
    var from = h('input', { type: 'number', min: '1', inputmode: 'numeric', value: saved.from || '1' });
    var to = h('input', { type: 'number', min: '1', inputmode: 'numeric', value: saved.to || '', placeholder: 'e.g. 22' });
    var people = App.workers.map(function (w) {
      var box = h('input', { type: 'checkbox', checked: true });
      return { w: w, box: box, el: h('label', {}, box, w.name) };
    });
    var day = h('input', { type: 'date', value: App.today, min: App.today });
    var milkings = { 'Morning and evening': ['Morning', 'Evening'], 'Morning': ['Morning'], 'Evening': ['Evening'], 'Once a day': [''] };
    var label = h('select', {}, optionsOf(Object.keys(milkings)));
    var repeat = h('select', {}, Object.keys(REPEAT_LABELS).map(function (k) { return h('option', { value: k }, REPEAT_LABELS[k]); }));
    var note = h('textarea', { rows: '2', placeholder: 'Instructions (optional)' });
    var split = h('div', { class: 'panel' });
    var btn = h('button', { class: 'primary block' }, 'Assign the cows');

    function chosen() { return people.filter(function (p) { return p.box.checked; }); }
    function paint() {
      var a = Number(from.value), b = Number(to.value), who = chosen();
      split.innerHTML = '';
      split.appendChild(h('strong', {}, 'Who gets which cows'));
      if (!(a >= 1 && b >= a) || !who.length || who.length > b - a + 1) {
        split.appendChild(h('p', { class: 'sub' }, 'Enter the cow numbers and choose the employees.'));
        return;
      }
      var total = b - a + 1, start = a;
      who.forEach(function (p, i) {
        var size = Math.floor(total / who.length) + (i < total % who.length ? 1 : 0);
        split.appendChild(h('div', {}, '👤 ' + p.w.name + ': cows ' + start + (size > 1 ? '–' + (start + size - 1) : '') + ' (' + size + ')'));
        start += size;
      });
    }
    [from, to].forEach(function (x) { x.addEventListener('input', paint); });
    people.forEach(function (p) { p.box.addEventListener('change', paint); });
    paint();

    btn.addEventListener('click', function () {
      if (!to.value) return toast('Please enter the last cow number.', true);
      if (!chosen().length) return toast('Please choose at least one employee.', true);
      submitTo(btn, 'apiPlugin', ['milkcow', 'create', {
        from: Number(from.value), to: Number(to.value), workerIds: chosen().map(function (p) { return p.w.id; }),
        day: day.value || App.today, labels: milkings[label.value], repeat: repeat.value, note: note.value
      }], 'Cows assigned ✅', function () {
        storeSet('tar.milkcow', JSON.stringify({ from: from.value, to: to.value }));
        showTeamDay();
      });
    });

    render(topBar('🐄 Milk Cow', showNewTask), h('main', {},
      milkCowTabs('assign'),
      h('div', { class: 'row' },
        h('div', {}, h('label', {}, 'First cow number'), from),
        h('div', {}, h('label', {}, 'Last cow number'), to)),
      h('label', {}, 'Employees'), h('div', { class: 'checks' }, people.map(function (p) { return p.el; })),
      split,
      h('label', {}, 'Which milking'), label,
      h('div', { class: 'row' },
        h('div', {}, h('label', {}, 'Day'), day),
        h('div', {}, h('label', {}, 'Repeat'), repeat)),
      foldPanel('Instructions (optional)', [note]),
      btn), tabs());
  },

  /** On the task screen */
  task: function (t, d) {
    var data = t.plugin.data;
    var done = data.done || [];
    var left = data.cows.filter(function (c) { return done.indexOf(c) === -1; });
    var others = (d.workers || []).filter(function (w) { return w.id !== t.assigneeId; });
    var canGive = OPEN.indexOf(t.status) !== -1 && left.length > 0 && others.length > 0 && t.day <= App.today;
    var picked = [];
    var btn = h('button', { class: 'primary block' });
    var buttons = {};
    function paint() {
      left.forEach(function (c) { buttons[c].className = 'cow' + (picked.indexOf(c) !== -1 ? ' picked' : ''); });
      btn.textContent = picked.length ? 'Give ' + picked.length + (picked.length === 1 ? ' cow' : ' cows') + ' to them' : 'Tap the cows to give';
    }
    var grid = h('div', { class: 'cows' }, data.cows.map(function (c) {
      if (done.indexOf(c) !== -1) return h('div', { class: 'cow done' }, '✓ ' + c);
      return (buttons[c] = h('button', { class: 'cow', disabled: !canGive, onclick: function () {
        var i = picked.indexOf(c);
        if (i === -1) picked.push(c); else picked.splice(i, 1);
        paint();
      } }, String(c)));
    }));
    var who = h('select', {}, others.map(function (w) { return h('option', { value: w.id }, w.name); }));
    btn.addEventListener('click', function () {
      if (!picked.length) return toast('Please tap the cows to give.', true);
      submitTo(btn, 'apiPlugin', ['milkcow', 'give', { taskId: t.id, cows: picked, toId: who.value }],
        'Cows handed over', function () { showTask(t.id); });
    });
    paint();
    return h('section', { class: 'panel' },
      h('h3', {}, '🐄 ' + done.length + ' of ' + data.cows.length + ' cows milked'),
      grid,
      canGive ? [h('p', { class: 'sub' }, 'To give unmilked cows to someone else, tap them and choose who.'), who, btn] : null);
  }
};

'use strict';

/* PLUGIN: Payroll, in TAR Manager. New → 💰 Payroll */

var PAYROLL_METHODS = ['RTGS', 'NEFT', 'IMPS', 'UPI', 'Cash', 'Cheque'];

/** 15000 -> "₹15,000" (Indian grouping) */
function rupees(n) {
  return '₹' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
}

/** "2026-12" -> "December 2026" */
function monthName(m) {
  var p = m.split('-').map(Number);
  return new Date(Date.UTC(p[0], p[1] - 1, 1)).toLocaleDateString([], { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function payrollMonths(months) {
  if (!months.length) return null;
  return h('div', { class: 'pay-months' }, months.slice(0, 12).map(function (m) {
    return h('span', { class: 'chip' }, monthName(m.month) + ': ' + rupees(m.total));
  }));
}

/** One payment, as a card. canCancel: the manager may mark it as a mistake. */
function payrollCard(p, canCancel, after) {
  var cancel = null;
  if (canCancel && !p.cancelled) {
    var why = h('input', { type: 'text', maxlength: '200', placeholder: 'What was wrong? e.g. wrong amount, wrong person' });
    var btn = confirmTap(h('button', { class: 'danger', type: 'button' }, 'Cancel this record'), function () {
      if (!why.value.trim()) return toast('Please say what was wrong.', true);
      busy(btn, true);
      api('apiPlugin', 'payroll', 'cancel', { id: p.id, reason: why.value }).then(function (d) {
        toast('Payment record cancelled. ' + p.employee + ' was told.');
        after(d);
      }).catch(function (e) { busy(btn, false); toast(e.message, true); });
    });
    cancel = h('details', {}, h('summary', {}, 'Recorded by mistake?'),
      h('p', { class: 'sub' }, 'The record is kept but marked as cancelled, and ' + p.employee + ' is told. Then record the right payment.'), why,
      h('div', { style: 'margin-top:8px' }, btn));
  }
  return h('div', { class: 'panel pay-card' + (p.cancelled ? ' cancelled' : '') },
    h('div', { class: 'card-top' }, h('span', { class: 'pay-amount' }, rupees(p.amount)), h('span', { class: 'title' }, p.employee),
      p.cancelled ? h('span', { class: 'chip bad' }, 'Cancelled') : null),
    h('div', { class: 'sub' }, formatDay(p.day) + ' · ' + p.method + (p.note ? ' · ' + p.note : '')),
    h('div', { class: 'sub pay-utr' }, 'Transaction ID: ' + p.utr),
    p.cancelled ? h('div', { class: 'sub' }, 'Cancelled: ' + p.cancelReason) : null,
    cancel);
}

PLUGINS.payroll = {
  create: function (filter) {
    App.back = showNewTask;
    var workers = App.workers.filter(function (w) { return w.role === 'Worker'; });
    filter = typeof filter === 'string' ? filter : '';

    var who = h('select', {}, h('option', { value: '' }, 'Choose the employee…'),
      workers.map(function (w) { return h('option', { value: w.id }, w.name); }));
    var amount = h('input', { type: 'text', inputmode: 'decimal', maxlength: '14', placeholder: 'e.g. 15000' });
    var utr = h('input', { type: 'text', maxlength: '40', autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false',
      placeholder: 'e.g. ICICR52026121200012345', class: 'pay-utr' });
    var method = h('select', {}, PAYROLL_METHODS.map(function (m) { return h('option', { value: m }, m); }));
    var day = h('input', { type: 'date', value: App.today, max: App.today });
    var note = h('input', { type: 'text', maxlength: '200', placeholder: 'e.g. December salary, advance (optional)' });
    var save = h('button', { class: 'primary block', type: 'button' }, '💰 Record payment');
    var list = h('div', {});

    function paint(d) {
      while (list.firstChild) list.removeChild(list.firstChild);
      var shown = d.payments.filter(function (p) { return !filter || p.employeeId === filter; });
      var pick = h('select', {}, h('option', { value: '' }, 'Everyone'),
        workers.map(function (w) { return h('option', { value: w.id, selected: w.id === filter }, w.name); }));
      pick.addEventListener('change', function () { filter = pick.value; paint(d); });
      var months = {};
      shown.forEach(function (p) { if (!p.cancelled) months[p.day.slice(0, 7)] = (months[p.day.slice(0, 7)] || 0) + p.amount; });
      list.appendChild(h('h3', {}, 'Payments made'));
      list.appendChild(pick);
      if (shown.length) list.appendChild(h('div', { style: 'margin:8px 0' },
        pdfButton(filter ? '📄 Download PDF' : '📄 Download PDF (everyone)', 'apiPlugin', ['payroll', 'pdf', { employeeId: filter }])));
      var m = payrollMonths(Object.keys(months).sort().reverse().map(function (k) { return { month: k, total: months[k] }; }));
      if (m) list.appendChild(m);
      if (!shown.length) list.appendChild(h('div', { class: 'empty' }, 'No payments recorded yet.'));
      shown.forEach(function (p) { list.appendChild(payrollCard(p, true, paint)); });
    }

    save.addEventListener('click', function () {
      if (!who.value) return toast('Please choose the employee.', true);
      if (!amount.value.trim()) return toast('Please enter the amount.', true);
      if (!utr.value.trim()) return toast('Please enter the transaction ID from the bank.', true);
      busy(save, true, 'Saving…');
      api('apiPlugin', 'payroll', 'pay', {
        employeeId: who.value, amount: amount.value, utr: utr.value, method: method.value, day: day.value, note: note.value
      }).then(function (r) {
        busy(save, false);
        toast(rupees(r.saved.amount) + ' to ' + r.saved.employee + ' recorded ✅ They have been told.');
        amount.value = ''; utr.value = ''; note.value = '';
        paint(r.list);
      }).catch(function (e) { busy(save, false); toast(e.message, true); });
    });

    render(topBar('💰 Payroll', showNewTask), h('main', {},
      h('section', { class: 'panel' },
        h('h3', {}, 'Record a payment'),
        h('p', { class: 'sub' }, 'Pay in your bank first (e.g. ICICI RTGS), then record it here. The employee gets a message and can see it in their app.'),
        h('label', {}, 'Paid to'), who,
        h('div', { class: 'row' },
          h('div', {}, h('label', {}, 'Amount (₹)'), amount),
          h('div', {}, h('label', {}, 'How'), method)),
        h('label', {}, 'Transaction ID (UTR) from the bank'), utr,
        h('div', { class: 'row' },
          h('div', {}, h('label', {}, 'Date paid'), day),
          h('div', {}, h('label', {}, 'For'), note)),
        h('div', { style: 'margin-top:12px' }, save)),
      list
    ), tabs());

    api('apiPlugin', 'payroll', 'list', {}).then(paint).catch(function (e) {
      list.appendChild(h('div', { class: 'notice warn' }, 'Could not load the payments: ' + e.message));
    });
  }
};