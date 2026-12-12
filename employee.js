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
  syncLang();
  openScreen('My Day', 'apiMyDay', [], function (d) {
    App.today = d.today;
    var open = d.tasks.filter(function (t) { return !isDone(t.status); });
    var done = d.tasks.filter(function (t) { return isDone(t.status); });
    render(topBar('My Day'), h('main', { class: 'board' },
      brandHeader(),
      farmPanel(d.farm),
      callRow(d.call),
      d.tasks.length ? h('div', { class: 'hero' },
        h('strong', {}, open.length ? open.length + ' to do today' : 'All done for today'),
        h('span', {}, done.length + ' of ' + d.tasks.length + ' finished'),
        progressBar(done.length / d.tasks.length)) : null,
      h('div', { class: 'row whole', style: 'justify-content:space-between' },
        open.length > 1 ? h('button', { class: 'link', style: 'flex:0', onclick: function () { showReorder(open); } }, '↕ Change order') : h('span', {}),
        langButton()),
      open.length ? open.map(function (t) { return taskCard(t, false); })
        : h('div', { class: 'empty' }, d.tasks.length ? 'Nothing left to do. Well done!' : 'Nothing to do right now.'),
      done.length ? [h('h3', { class: 'whole' }, 'Sent / done'), done.map(function (t) { return taskCard(t, false); })] : null,
      pluginHomes(),
      h('button', { class: 'link', onclick: showMyDay }, '↻ Refresh')
    ));
  }, showMyDay);
}

/** Buttons that plugins put on My Day (PLUGINS.<id>.home). A broken plugin is left out; My Day still works. */
function pluginHomes() {
  return App.plugins.map(function (p) {
    var plug = PLUGINS[p.id];
    if (!plug || !plug.home) return null;
    try { return plug.home(); } catch (e) { return null; }
  });
}

/* ---------- Farm watch (geofence): set up in the Android app ---------- */

var FARM_PROBLEMS = {
  'not-set': 'Farm watch is not set up on this phone yet.',
  'need-permission': 'TAR needs permission to use this phone’s location.',
  'need-always': 'For location, TAR needs "Allow all the time", so it can check while the phone is in your pocket.',
  'location-off': 'Location (GPS) is turned off on this phone. Please turn it on.',
  'battery': 'This phone may stop TAR to save battery. Please allow TAR to run in the background.'
};

function farmPanel(f) {
  if (!f) return null;
  var app = window.TARApp && typeof window.TARApp.farmStatus === 'function' ? window.TARApp : null;
  if (!app) {
    return h('div', { class: 'notice warn whole' },
      '📍 Your manager uses farm watch during your work hours (' + f.hours + '). It needs the TAR Android app on your phone. ',
      h('button', { class: 'link', type: 'button', onclick: function () { openLink(new URL('TAR.apk', location.href).href, '_blank'); } }, 'Get the TAR app'));
  }
  var status = f.setUp ? String(app.farmStatus()) : 'not-set';
  if (status === 'ok') {
    return h('div', { class: 'sub whole' }, '📍 Farm watch is on: ' + f.hours + '. TAR checks you are on the farm during these hours.');
  }
  var btn = h('button', { class: 'primary', type: 'button' }, status === 'not-set' ? 'Set up farm watch' : 'Fix it');
  btn.addEventListener('click', function () {
    if (status !== 'not-set') { app.farmFix(); return; }
    busy(btn, true);
    api('apiFarmSetup').then(function (r) {
      busy(btn, false);
      if (!r.config || !r.config.on) { toast('Farm watch is off for you.'); return showMyDay(); }
      var meta = document.querySelector('meta[name="tar-server"]');
      app.farmSetup(JSON.stringify({ server: meta ? meta.content : '', token: r.token, config: r.config }));
    }).catch(function (e) { busy(btn, false); toast(e.message, true); });
  });
  return h('section', { class: 'panel whole' },
    h('h3', {}, '📍 Farm watch'),
    h('p', {}, 'Your manager has turned on farm watch for your work hours: ' + f.hours + '.'),
    h('p', { class: 'sub' }, 'During these hours TAR checks that you are inside the farm area and tells your manager if you leave it. ' +
      'It does not check outside your work hours.'),
    h('div', { class: 'notice warn' }, FARM_PROBLEMS[status] || FARM_PROBLEMS['not-set']),
    btn);
}

// The Android app says something changed (a permission was given): draw My Day again.
window.addEventListener('tarapp', function () { if (App.back === showMyDay && document.querySelector('.hero, .empty')) showMyDay(); });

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

/* =========================================================
 * English / हिंदी for TAR Employee.
 * The screens are written in English; when हिंदी is chosen, every text that appears
 * (buttons, labels, messages, the bars at the top) is swapped for its Hindi version as it is shown.
 * What people type (task titles, notes, names) is left as it is.
 * The choice is kept on this phone and on the server (so notifications come in Hindi too).
 * ========================================================= */

var LANG_STORE = 'tar.lang';
function hindiOn() { return storeGet(LANG_STORE) === 'hi'; }

var HI = {
  // My Day
  'My Day': 'मेरा दिन', 'All done for today': 'आज का सब काम पूरा', 'Change order': 'क्रम बदलें',
  'Nothing left to do. Well done!': 'कुछ बाकी नहीं। शाबाश!', 'Nothing to do right now.': 'अभी कोई काम नहीं।',
  'Sent / done': 'भेजे गए / पूरे', 'Refresh': 'ताज़ा करें', 'Save order': 'क्रम सेव करें', 'Order saved': 'क्रम सेव हो गया',
  'Put your tasks in the order you will do them. Urgent tasks always stay on top.':
    'अपने काम उसी क्रम में लगाएँ जिसमें आप उन्हें करेंगे। ज़रूरी काम हमेशा ऊपर रहते हैं।',
  'Up': 'ऊपर', 'Down': 'नीचे', 'Saving…': 'सेव हो रहा है…', 'Sending…': 'भेजा जा रहा है…', 'Please wait…': 'कृपया रुकें…',
  // Task screen
  'Task': 'काम', 'Back': 'वापस', 'Loading': 'लोड हो रहा है', 'History': 'इतिहास', 'Proof sent': 'भेजा गया सबूत',
  'Got it': 'ठीक है', 'Start': 'शुरू करें', 'Resume': 'फिर शुरू करें', 'Try again': 'फिर कोशिश करें',
  'Send proof': 'सबूत भेजें', 'Take photo': 'फ़ोटो लें', 'Record voice': 'आवाज़ रिकॉर्ड करें', 'or upload an audio file': 'या ऑडियो फ़ाइल डालें',
  'Write a note (required)': 'नोट लिखें (ज़रूरी)', 'Write a note (optional)': 'नोट लिखें (चाहें तो)',
  'Please add a photo.': 'कृपया फ़ोटो जोड़ें।', 'Please write a note.': 'कृपया नोट लिखें।',
  'Please add a voice note.': 'कृपया आवाज़ वाला नोट जोड़ें।', 'Please add some proof.': 'कृपया कोई सबूत जोड़ें।',
  'Proof sent ✅': 'सबूत भेज दिया ✅', 'Photo': 'फ़ोटो', 'Written note': 'लिखा हुआ नोट', 'Voice note': 'आवाज़ वाला नोट',
  'Remove': 'हटाएँ', 'Tap again to confirm': 'पक्का करने के लिए फिर दबाएँ',
  'I’m blocked': 'मैं अटका हूँ', 'What is stopping you?': 'आपको क्या रोक रहा है?', 'Note': 'नोट', 'Choose a reason…': 'कारण चुनें…',
  'Add a short note (optional)': 'छोटा नोट लिखें (चाहें तो)', 'Tell my manager': 'मेरे मैनेजर को बताएँ',
  'Please choose a reason.': 'कृपया कारण चुनें।', 'Your manager has been told': 'आपके मैनेजर को बता दिया गया',
  'Move to another day': 'दूसरे दिन पर रखें', 'New day': 'नया दिन', 'Why?': 'क्यों?', 'Move task': 'काम खिसकाएँ',
  'Please choose a day.': 'कृपया दिन चुनें।',
  'Can’t take this task?': 'यह काम नहीं ले सकते?', 'Why can’t you take this task?': 'आप यह काम क्यों नहीं ले सकते?',
  'Decline task': 'काम मना करें', 'Please give a reason.': 'कृपया कारण बताएँ।', 'Sent back to your manager': 'आपके मैनेजर को वापस भेज दिया',
  'Your manager has fixed the day for this task.': 'आपके मैनेजर ने इस काम का दिन तय कर दिया है।',
  'This task was cancelled.': 'यह काम रद्द कर दिया गया।',
  'Recording is not available here. Please upload an audio file instead.': 'यहाँ रिकॉर्डिंग नहीं हो सकती। कृपया ऑडियो फ़ाइल डालें।',
  'The recording was empty. Please try again, or upload an audio file.': 'रिकॉर्डिंग खाली थी। फिर कोशिश करें, या ऑडियो फ़ाइल डालें।',
  'The recording is too large (max 10 MB).': 'रिकॉर्डिंग बहुत बड़ी है (ज़्यादा से ज़्यादा 10 MB)।',
  'That audio file is too large (max 10 MB).': 'यह ऑडियो फ़ाइल बहुत बड़ी है (ज़्यादा से ज़्यादा 10 MB)।',
  'Could not read the recording. Please try again.': 'रिकॉर्डिंग पढ़ी नहीं जा सकी। फिर कोशिश करें।',
  'Could not load this voice note.': 'यह आवाज़ वाला नोट नहीं खुला।', 'Could not load photo': 'फ़ोटो नहीं खुली',
  'Could not read that photo.': 'यह फ़ोटो पढ़ी नहीं जा सकी।', 'Could not read the file.': 'फ़ाइल पढ़ी नहीं जा सकी।',
  'Your link is not valid.': 'आपका लिंक सही नहीं है।',
  'Please open TAR using the personal link your manager gave you.': 'कृपया TAR उस निजी लिंक से खोलें जो आपके मैनेजर ने दिया है।',
  'Tip: after opening it, add it to your home screen.': 'सुझाव: खोलने के बाद इसे होम स्क्रीन पर जोड़ लें।',
  'This notification is too old to open TAR. Please open TAR from your home-screen link.':
    'यह सूचना TAR खोलने के लिए बहुत पुरानी है। कृपया TAR होम स्क्रीन से खोलें।',
  // Chips and statuses
  'Assigned': 'सौंपा गया', 'Acknowledged': 'देख लिया', 'In Progress': 'चल रहा है', 'Waiting for review': 'जाँच बाकी',
  'Approved': 'मंज़ूर', 'Rework needed': 'दोबारा करना है', 'Blocked': 'अटका हुआ', 'Declined': 'मना किया',
  'Cancelled': 'रद्द', 'Missed': 'छूट गया', 'Urgent': 'ज़रूरी', 'High': 'ज़्यादा ज़रूरी', 'Low': 'कम ज़रूरी',
  'Repeats': 'दोहराता है', 'Fixed day': 'दिन तय', 'Needs attention': 'ध्यान चाहिए', 'Overdue': 'देर हो गई',
  'Today': 'आज', 'Tomorrow': 'कल', 'Yesterday': 'बीता कल',
  'Every day': 'हर दिन', 'Mon–Fri': 'सोम–शुक्र', 'Every week (same weekday)': 'हर हफ़्ते (उसी दिन)',
  // History
  'Created': 'बनाया', 'Started': 'शुरू किया', 'Proof submitted': 'सबूत भेजा', 'Sent back for rework': 'दोबारा करने को लौटाया',
  'Carried over': 'अगले दिन गया', 'Moved': 'खिसकाया', 'Move undone by manager': 'मैनेजर ने वापस रखा', 'Reassigned': 'दूसरे को दिया',
  'Day fixed': 'दिन तय किया', 'Day unfixed': 'दिन खुला किया', 'Progress': 'प्रगति', 'Handed over': 'सौंप दिया',
  'Missed (repeating task not done that day)': 'छूट गया (उस दिन नहीं हुआ)', 'Deadline changed': 'आख़िरी तारीख़ बदली',
  // Reasons (from the manager's settings)
  'No vehicle': 'गाड़ी नहीं है', 'Missing materials': 'सामान नहीं है', 'No access': 'अंदर नहीं जा सकते',
  'Customer not home': 'ग्राहक घर पर नहीं', 'Waiting on someone': 'किसी का इंतज़ार', 'Other': 'अन्य', 'No time': 'समय नहीं',
  // Housekeeping
  'Sweep': 'झाड़ू', 'Mop': 'पोछा', 'Dust': 'धूल साफ़ करना', 'Empty bins': 'कूड़ेदान खाली करना',
  'Note (optional)': 'नोट (चाहें तो)', 'Tick what you have done': 'जो किया उस पर निशान लगाएँ',
  'Please tick what you have done.': 'कृपया जो किया उस पर निशान लगाएँ।', 'A photo is needed.': 'फ़ोटो ज़रूरी है।',
  'All rooms done. Sent for review ✅': 'सब कमरे हो गए। जाँच के लिए भेजा ✅', 'Saved ✅': 'सेव हो गया ✅',
  'Which room?': 'कौन सा कमरा?', 'e.g. tap leaking, bulb broken, no soap left': 'जैसे: नल टपक रहा है, बल्ब टूटा है, साबुन ख़त्म',
  'Please choose a room.': 'कृपया कमरा चुनें।', 'Please write, record or photograph the problem.': 'कृपया परेशानी लिखें, बोलें या फ़ोटो लें।',
  'Something broken or missing?': 'कुछ टूटा है या कम है?',
  // Cattle attendance
  'Present': 'मौजूद', 'Missing': 'गायब', 'Sick': 'बीमार', 'Send attendance': 'हाज़िरी भेजें',
  'Send for review again': 'फिर से जाँच के लिए भेजें', 'Tap the cows': 'गायों पर दबाएँ',
  'Note (optional), e.g. cow 5 is limping': 'नोट (चाहें तो), जैसे: गाय 5 लंगड़ा रही है',
  'Please tap the cows first.': 'कृपया पहले गायों पर दबाएँ।', 'Attendance sent ✅': 'हाज़िरी भेज दी ✅',
  '1. Choose.   2. Tap the cows.': '1. चुनें।   2. गायों पर दबाएँ।',
  // Milk cow
  'Tap the cows you milked': 'जिन गायों का दूध निकाला उन पर दबाएँ', 'Or type: cow 3 gave 8 litres': 'या लिखें: cow 3 gave 8 litres',
  'litres': 'लीटर', 'Please tap the cows you milked.': 'कृपया जिन गायों का दूध निकाला उन पर दबाएँ।',
  'Please also tap the cows you milked.': 'कृपया जिन गायों का दूध निकाला उन पर भी दबाएँ।',
  'All your cows are milked 🎉': 'आपकी सब गायों का दूध निकल गया 🎉', 'Which cow?': 'कौन सी गाय?',
  'e.g. not eating, limping, less milk than usual': 'जैसे: खा नहीं रही, लंगड़ा रही है, दूध कम दिया',
  'Please choose a cow.': 'कृपया गाय चुनें।', 'Please write or record what you want to say.': 'कृपया जो कहना है वह लिखें या बोलें।',
  'Something wrong with a cow?': 'किसी गाय को कोई परेशानी?', 'Tapped the wrong cow?': 'ग़लत गाय पर दबा दिया?',
  'Choose the cow that is not milked yet.': 'वह गाय चुनें जिसका दूध अभी नहीं निकला।', 'Sent ✅': 'भेज दिया ✅',
  // Bars at the top, first-run screen, link screen
  'Turn on': 'चालू करें', 'Install': 'इंस्टॉल करें', 'Not now': 'अभी नहीं', 'Open TAR': 'TAR खोलें',
  'Get told about new tasks': 'नए काम की सूचना पाएँ', 'Notifications are on 🔔': 'सूचनाएँ चालू हैं 🔔',
  '1. Install': '1. इंस्टॉल करें', '2. Notifications': '2. सूचनाएँ', 'So you know when there is a new task.': 'ताकि नया काम आने पर आपको पता चले।',
  'Paste your TAR link here': 'अपना TAR लिंक यहाँ डालें', 'Your TAR link': 'आपका TAR लिंक',
  'That is not a complete TAR link. Please copy it again.': 'यह पूरा TAR लिंक नहीं है। कृपया फिर से कॉपी करें।',
  'No connection. Check your internet and try again.': 'इंटरनेट नहीं है। इंटरनेट देखें और फिर कोशिश करें।',
  'The server did not answer. Please try again.': 'सर्वर से जवाब नहीं आया। फिर कोशिश करें।',
  'Something went wrong.': 'कुछ गड़बड़ हो गई।',
  'Notifications are blocked. Allow them for TAR in this phone’s settings.': 'सूचनाएँ बंद हैं। फ़ोन की सेटिंग में TAR के लिए इन्हें चालू करें।',
  'To get notifications: tap Share, then "Add to Home Screen", and open TAR from its new icon':
    'सूचनाओं के लिए: Share दबाएँ, फिर "Add to Home Screen", और TAR को उसके नए आइकन से खोलें',
  'Notifications need iOS 16.4 or newer. Please update this iPhone.': 'सूचनाओं के लिए iOS 16.4 या नया चाहिए। कृपया iPhone अपडेट करें।',
  'The test notification could not be sent. TAR will try again next time you open it.': 'जाँच सूचना नहीं भेजी जा सकी। अगली बार खोलने पर TAR फिर कोशिश करेगा।',
  'TAR is not ready yet. Please close it, open it again and try once more.': 'TAR अभी तैयार नहीं है। बंद करके फिर खोलें और दोबारा कोशिश करें।',
  'Notifications could not be turned on.': 'सूचनाएँ चालू नहीं हो सकीं।',
  'Notifications are blocked. Allow them for TAR in this device’s settings.': 'सूचनाएँ बंद हैं। फ़ोन की सेटिंग में TAR के लिए इन्हें चालू करें।',
  'Notifications don’t work in this browser. Please open your TAR link in Chrome.': 'इस ब्राउज़र में सूचनाएँ नहीं आतीं। कृपया अपना TAR लिंक Chrome में खोलें।',
  'They don’t work in this browser. Please open your link in Chrome.': 'इस ब्राउज़र में ये नहीं आतीं। कृपया अपना लिंक Chrome में खोलें।',
  'Tap ⋮ at the top of Chrome, then "Add to Home screen" or "Install app".': 'Chrome में ऊपर ⋮ दबाएँ, फिर "Add to Home screen" या "Install app"।',
  'Open TAR from its new icon, then tap "Turn on" at the top.': 'TAR को उसके नए आइकन से खोलें, फिर ऊपर "चालू करें" दबाएँ।',
  'Your link is not valid any more. Please ask your manager for a new one and paste it here.':
    'आपका लिंक अब काम नहीं करता। कृपया मैनेजर से नया लिंक लें और यहाँ डालें।',
  'Please open TAR with the personal link your manager gave you, or paste it here.':
    'कृपया TAR उस निजी लिंक से खोलें जो आपके मैनेजर ने दिया है, या उसे यहाँ डालें।',
  // Farm watch
  'Farm watch': 'फ़ार्म निगरानी', 'Set up farm watch': 'फ़ार्म निगरानी चालू करें', 'Fix it': 'ठीक करें', 'Get the TAR app': 'TAR ऐप लें',
  'Farm watch is not set up on this phone yet.': 'इस फ़ोन पर फ़ार्म निगरानी अभी चालू नहीं है।',
  'TAR needs permission to use this phone’s location.': 'TAR को इस फ़ोन की लोकेशन की अनुमति चाहिए।',
  'For location, TAR needs "Allow all the time", so it can check while the phone is in your pocket.':
    'लोकेशन के लिए "Allow all the time" (हर समय अनुमति) चुनें, ताकि फ़ोन जेब में होने पर भी TAR देख सके।',
  'Location (GPS) is turned off on this phone. Please turn it on.': 'इस फ़ोन की लोकेशन (GPS) बंद है। कृपया इसे चालू करें।',
  'This phone may stop TAR to save battery. Please allow TAR to run in the background.': 'बैटरी बचाने के लिए फ़ोन TAR को बंद कर सकता है। कृपया TAR को बैकग्राउंड में चलने दें।',
  'During these hours TAR checks that you are inside the farm area and tells your manager if you leave it. It does not check outside your work hours.':
    'इन घंटों में TAR देखता है कि आप फ़ार्म के अंदर हैं, और बाहर जाने पर आपके मैनेजर को बताता है। काम के घंटों के बाहर यह नहीं देखता।',
  'Farm watch is off for you.': 'आपके लिए फ़ार्म निगरानी बंद है।',
  // Payroll
  '📄 Download PDF': '📄 PDF डाउनलोड करें', 'Making the PDF…': 'PDF बन रहा है…', 'Please update the TAR app to download files.': 'फ़ाइल डाउनलोड करने के लिए कृपया TAR ऐप अपडेट करें।',
  'My payments': 'मेरे भुगतान', 'Money your manager has paid you, newest first.': 'आपके मैनेजर ने आपको जो पैसे दिए, नए पहले।',
  'No payments recorded yet.': 'अभी कोई भुगतान दर्ज नहीं है।',
  // Messages from the server
  'Please choose a valid day.': 'कृपया सही दिन चुनें।', 'You cannot move a task into the past.': 'काम को बीते दिन पर नहीं रख सकते।',
  'The task is already on that day.': 'काम पहले से उसी दिन पर है।', 'This task is not assigned to you.': 'यह काम आपको नहीं दिया गया है।',
  'This task is already marked as blocked.': 'यह काम पहले से अटका हुआ है।', 'Task not found.': 'काम नहीं मिला।',
  'You cannot open this task.': 'आप यह काम नहीं खोल सकते।', 'Too many files (max 10).': 'बहुत सारी फ़ाइलें (ज़्यादा से ज़्यादा 10)।',
  'File is too large (max 15 MB).': 'फ़ाइल बहुत बड़ी है (ज़्यादा से ज़्यादा 15 MB)।',
  'A photo is required.': 'फ़ोटो ज़रूरी है।', 'A voice note is required.': 'आवाज़ वाला नोट ज़रूरी है।', 'A written note is required.': 'लिखा हुआ नोट ज़रूरी है।',
  'Please add a photo, a note or a voice message.': 'कृपया फ़ोटो, नोट या आवाज़ वाला संदेश जोड़ें।',
  'This is a repeating task: it can’t be moved to another day.': 'यह रोज़ दोहराने वाला काम है: इसे दूसरे दिन पर नहीं रख सकते।',
  'Please check the cow numbers.': 'कृपया गायों के नंबर देखें।', 'Please choose a cow from your list.': 'कृपया अपनी सूची से गाय चुनें।',
  'Please choose cows that are not milked yet.': 'कृपया वे गायें चुनें जिनका दूध अभी नहीं निकला।',
  'Please mark at least one cow.': 'कृपया कम से कम एक गाय चुनें।', 'Please choose a room from your list.': 'कृपया अपनी सूची से कमरा चुनें।',
  'Some cows are not milked yet.': 'कुछ गायों का दूध अभी नहीं निकला।', 'This plugin is turned off.': 'यह सुविधा बंद है।',
  'This task belongs to a plugin that is turned off.': 'यह काम एक बंद सुविधा का है।'
};

/** Texts with numbers or names in them. Parts in brackets are translated again. */
var HI_RULES = [
  [/^(\d+) to do today$/, function (m) { return 'आज ' + m[1] + ' काम बाकी'; }],
  [/^(\d+) of (\d+) finished$/, function (m) { return m[2] + ' में से ' + m[1] + ' पूरे'; }],
  [/^(\d+) of (\d+)$/, function (m) { return m[2] + ' में से ' + m[1]; }],
  [/^(\d+) of (\d+) rooms? done$/, function (m) { return m[2] + ' में से ' + m[1] + ' कमरे पूरे'; }],
  [/^(\d+) of (\d+) cows checked$/, function (m) { return m[2] + ' में से ' + m[1] + ' गायें देखीं'; }],
  [/^(\d+) of (\d+) cows milked$/, function (m) { return m[2] + ' में से ' + m[1] + ' गायों का दूध निकला'; }],
  [/^Carried over ×(\d+)$/, function (m) { return 'अगले दिन गया ×' + m[1]; }],
  [/^Moved ×(\d+)$/, function (m) { return 'खिसकाया ×' + m[1]; }],
  [/^From Yesterday$/, function () { return 'बीते कल से'; }],
  [/^From (.+)$/, function (m) { return hiPart(m[1]) + ' से'; }],
  [/^Due (.+)$/, function (m) { return hiPart(m[1]) + ' तक करना है'; }],
  [/^was due (.+)$/, function (m) { return hiPart(m[1]) + ' तक करना था'; }],
  [/^Moved to (.+)$/, function (m) { return hiPart(m[1]) + ' पर रख दिया'; }],
  [/^Moved from (.+)$/, function (m) { return hiPart(m[1]) + ' से खिसकाया'; }],
  [/^Proof needed: (.+)$/, function (m) { return 'सबूत चाहिए: ' + hiList(m[1]); }],
  [/^Required: (.+)$/, function (m) { return 'ज़रूरी: ' + hiList(m[1]); }],
  [/^Rework needed: ([\s\S]+)$/, function (m) { return 'दोबारा करना है: ' + m[1]; }],
  [/^Approved: ([\s\S]+) ✅$/, function (m) { return 'मंज़ूर: ' + m[1] + ' ✅'; }],
  [/^Approved ✅$/, function () { return 'मंज़ूर ✅'; }],
  [/^Blocked: ([\s\S]+)$/, function (m) { return 'अटका हुआ: ' + hiPart(m[1]); }],
  [/^Reassigned from (.+)\. Earlier notes and proof are below\.$/, function (m) {
    return m[1] + ' से आपको दिया गया। पहले के नोट और सबूत नीचे हैं।';
  }],
  [/^Repeating task: (.+?)( \(stopped\))?(\. If it isn’t done today it is marked Missed; tomorrow has its own copy\.)?$/, function (m) {
    return 'दोहराने वाला काम: ' + hiPart(m[1]) + (m[2] ? ' (बंद)' : '') +
      (m[3] ? '। आज नहीं हुआ तो "छूट गया" लिखा जाएगा; कल के लिए अलग काम बनेगा।' : '');
  }],
  [/^Missed: this repeating task was not done on (.+)\.$/, function (m) { return 'छूट गया: यह काम ' + hiPart(m[1]) + ' को नहीं हुआ।'; }],
  [/^You can choose a day up to (.+?)(?: \(deadline (.+)\))?\. Your manager will be told\.$/, function (m) {
    return 'आप ' + hiPart(m[1]) + ' तक का दिन चुन सकते हैं' + (m[2] ? ' (आख़िरी तारीख़ ' + hiPart(m[2]) + ')' : '') + '। आपके मैनेजर को बताया जाएगा।';
  }],
  [/^Your manager has turned on farm watch for your work hours: (.+)\.$/, function (m) { return 'आपके मैनेजर ने आपके काम के घंटों के लिए फ़ार्म निगरानी चालू की है: ' + hiDays(m[1]) + '।'; }],
  [/^Farm watch is on: (.+)\. TAR checks you are on the farm during these hours\.$/, function (m) { return 'फ़ार्म निगरानी चालू है: ' + hiDays(m[1]) + '। इन घंटों में TAR देखता है कि आप फ़ार्म पर हैं।'; }],
  [/^Your manager uses farm watch during your work hours \((.+)\)\. It needs the TAR Android app on your phone\.$/, function (m) {
    return 'आपके मैनेजर काम के घंटों (' + hiDays(m[1]) + ') में फ़ार्म निगरानी करते हैं। इसके लिए फ़ोन पर TAR Android ऐप चाहिए।';
  }],
  [/^Downloaded: (.+)$/, function (m) { return 'डाउनलोड हो गया: ' + m[1]; }],
  [/^Transaction ID: (\w+)$/, function (m) { return 'ट्रांज़ैक्शन ID: ' + m[1]; }],
  [/^Corrected by your manager: ([\s\S]+)$/, function (m) { return 'मैनेजर ने सुधार किया: ' + m[1]; }],
  [/^Call (.+)$/, function (m) { return m[1] + ' को कॉल करें'; }],
  [/^Stop \((\d+)s\)$/, function (m) { return 'रोकें (' + m[1] + ' सेकंड)'; }],
  [/^Save (\d+) of (\d+)$/, function (m) { return m[2] + ' में से ' + m[1] + ' सेव करें'; }],
  [/^Save (\d+) cows?$/, function (m) { return m[1] + ' गायें सेव करें'; }],
  [/^(\d+) left$/, function (m) { return m[1] + ' बाकी'; }],
  [/^The other (\d+) are present$/, function (m) { return 'बाकी ' + m[1] + ' मौजूद हैं'; }],
  [/^Please add a photo of (.+)\.$/, function (m) { return 'कृपया ' + m[1] + ' की फ़ोटो जोड़ें।'; }],
  [/^(.+) is done$/, function (m) { return m[1] + ' पूरा हुआ'; }],
  [/^Cow (\d+)$/, function (m) { return 'गाय ' + m[1]; }],
  [/^Cow (\d+) is not milked$/, function (m) { return 'गाय ' + m[1] + ' का दूध नहीं निकला'; }],
  [/^Cow (\d+) is already marked as milked\.$/, function (m) { return 'गाय ' + m[1] + ' का दूध पहले से निकला हुआ है।'; }],
  [/^Please check the litres for cow (\d+)\.$/, function (m) { return 'कृपया गाय ' + m[1] + ' के लीटर देखें।'; }],
  [/^Litres from cow (\d+)$/, function (m) { return 'गाय ' + m[1] + ' से लीटर'; }],
  [/^Milked: (.+)$/, function (m) { return 'दूध निकाला: ' + m[1]; }],
  [/^This task is (?:already )?(\w[\w ]*)\.$/, function (m) { return 'यह काम ' + hiPart(m[1].replace(/\b\w/g, function (c) { return c.toUpperCase(); })) + ' है।'; }],
  [/^The deadline is (.+)\.$/, function (m) { return 'आख़िरी तारीख़ ' + m[1] + ' है।'; }],
  [/^Hello (.+)\. Two quick steps and you are ready\.$/, function (m) { return 'नमस्ते ' + m[1] + '। बस दो आसान कदम।'; }],
  [/^Hello\. Two quick steps and you are ready\.$/, function () { return 'नमस्ते। बस दो आसान कदम।'; }],
  [/^Install TAR Employee on this device$/, function () { return 'TAR Employee को इस फ़ोन पर इंस्टॉल करें'; }],
  [/^Puts TAR on this (phone|device) like any other app\.$/, function () { return 'TAR को बाकी ऐप की तरह फ़ोन पर रख देता है।'; }],
  [/^Something went wrong: ([\s\S]+)$/, function (m) { return 'कुछ गड़बड़ हो गई: ' + hiPart(m[1]); }],
  [/^Could not refresh: ([\s\S]+)$/, function (m) { return 'ताज़ा नहीं हो सका: ' + hiPart(m[1]); }]
];

function hiPart(s) { return hiCore(s) || s; }
function hiDays(s) {
  var d = { Sun: 'रवि', Mon: 'सोम', Tue: 'मंगल', Wed: 'बुध', Thu: 'गुरु', Fri: 'शुक्र', Sat: 'शनि', 'Every day': 'हर दिन' };
  return s.replace(/Every day|Sun|Mon|Tue|Wed|Thu|Fri|Sat/g, function (x) { return d[x]; });
}
function hiList(s) { return s.split(', ').map(hiPart).join(', '); }

/** The Hindi for one piece of text, or '' if there is none. */
function hiCore(s) {
  if (Object.prototype.hasOwnProperty.call(HI, s)) return HI[s];
  for (var i = 0; i < HI_RULES.length; i++) {
    var m = HI_RULES[i][0].exec(s);
    if (m) return HI_RULES[i][1](m);
  }
  if (s.indexOf(' · ') !== -1) {
    var parts = s.split(' · ');
    var out = parts.map(hiPart);
    return out.join(' · ') === s ? '' : out.join(' · ');
  }
  // Emoji and marks around the words: "📞 Call Ravi", "Proof sent ✅", "1. Title" stays as it is.
  var e = /^([^A-Za-z0-9]*)([A-Za-z0-9][\s\S]*?)(\s*[^A-Za-z0-9.!?)…’]*)$/.exec(s);
  if (e && (e[1] || e[3]) && e[2] !== s) {
    var core = hiCore(e[2]);
    if (core) return e[1] + core + e[3];
  }
  return '';
}

function hiText(s) {
  if (!s || !/[A-Za-z]/.test(s)) return '';
  var lead = /^\s*/.exec(s)[0], tail = /\s*$/.exec(s)[0];
  var t = hiCore(s.trim());
  return t ? lead + t + tail : '';
}

var HI_ATTRS = ['placeholder', 'aria-label', 'alt', 'title'];

function hindiNode(n) {
  if (n.nodeType === 3) {
    var p = n.parentNode;
    if (p && /^(SCRIPT|STYLE|TEXTAREA)$/.test(p.nodeName)) return;
    var t = hiText(n.data);
    if (t) n.data = t;
  } else if (n.nodeType === 1) {
    HI_ATTRS.forEach(function (a) {
      var v = n.getAttribute(a);
      var t = v && hiText(v);
      if (t) n.setAttribute(a, t);
    });
    var walker = document.createTreeWalker(n, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    var x;
    while ((x = walker.nextNode())) hindiNode1(x);
  }
}
function hindiNode1(x) {
  if (x.nodeType === 3) {
    if (x.parentNode && /^(SCRIPT|STYLE|TEXTAREA)$/.test(x.parentNode.nodeName)) return;
    var t = hiText(x.data);
    if (t) x.data = t;
  } else {
    HI_ATTRS.forEach(function (a) {
      var v = x.getAttribute(a);
      var t = v && hiText(v);
      if (t) x.setAttribute(a, t);
    });
  }
}

var hindiWatch = null;
function applyLang() {
  var on = hindiOn();
  document.documentElement.lang = on ? 'hi' : 'en';
  if (on && !hindiWatch && window.MutationObserver) {
    hindiWatch = new MutationObserver(function (list) {
      list.forEach(function (m) {
        if (m.type === 'characterData') hindiNode(m.target);
        else if (m.type === 'attributes') hindiNode1(m.target);
        else Array.prototype.forEach.call(m.addedNodes, hindiNode);
      });
    });
    hindiWatch.observe(document.documentElement, {
      subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: HI_ATTRS
    });
  }
  if (!on && hindiWatch) { hindiWatch.disconnect(); hindiWatch = null; }
  if (on) hindiNode(document.body);
}

/** The English / हिंदी button. */
function langButton() {
  var hi = hindiOn();
  return h('button', { class: 'link', style: 'flex:0;white-space:nowrap', lang: hi ? 'en' : 'hi', onclick: function () {
    var next = hi ? 'en' : 'hi';
    storeSet(LANG_STORE, next);
    if (App.me) App.me.lang = next;
    api('apiSetLang', next).catch(function () {}); // so notifications come in the same language
    applyLang();
    goHome();
  } }, hi ? '🌐 English' : '🌐 हिंदी');
}

/** A new phone takes the language chosen before; a choice made on this phone is sent to the server. */
var langSynced = false;
function syncLang() {
  if (langSynced || !App.me) return;
  langSynced = true;
  var here = storeGet(LANG_STORE);
  if (!here && App.me.lang === 'hi') { storeSet(LANG_STORE, 'hi'); applyLang(); }
  else if (here && here !== (App.me.lang || 'en')) api('apiSetLang', here).catch(function () { langSynced = false; });
}

applyLang();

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

'use strict';

/* PLUGIN: Payroll, in TAR Employee. My Day → 💰 My payments */

function payRupees(n) {
  return '₹' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
}

function payMonth(m) {
  var p = m.split('-').map(Number);
  return new Date(Date.UTC(p[0], p[1] - 1, 1)).toLocaleDateString(hindiOn() ? 'hi-IN' : [], { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function showMyPayments() {
  App.back = showMyDay;
  openScreen('My payments', 'apiPlugin', ['payroll', 'mine', {}], function (d) {
    render(topBar('My payments', showMyDay), h('main', {},
      h('p', { class: 'sub' }, 'Money your manager has paid you, newest first.'),
      d.payments.length ? h('div', { style: 'margin:4px 0 8px' }, pdfButton('📄 Download PDF', 'apiPlugin', ['payroll', 'myPdf', {}])) : null,
      d.months.length ? h('div', { class: 'pay-months' }, d.months.slice(0, 12).map(function (m) {
        return h('span', { class: 'chip ok' }, payMonth(m.month) + ': ' + payRupees(m.total));
      })) : null,
      d.payments.length ? d.payments.map(function (p) {
        return h('div', { class: 'panel pay-card' + (p.cancelled ? ' cancelled' : '') },
          h('div', { class: 'card-top' }, h('span', { class: 'pay-amount' }, payRupees(p.amount)),
            p.cancelled ? h('span', { class: 'chip bad' }, 'Cancelled') : null),
          h('div', { class: 'sub' }, formatDay(p.day) + ' · ' + p.method + (p.note ? ' · ' + p.note : '')),
          h('div', { class: 'sub pay-utr' }, 'Transaction ID: ' + p.utr),
          p.cancelled ? h('div', { class: 'sub' }, 'Corrected by your manager: ' + p.cancelReason) : null);
      }) : h('div', { class: 'empty' }, 'No payments recorded yet.'),
      h('button', { class: 'link', onclick: showMyPayments }, '↻ Refresh')
    ));
  }, showMyPayments);
}

PLUGINS.payroll = {
  /** A button on My Day. */
  home: function () {
    return h('button', { class: 'secondary block whole', type: 'button', onclick: showMyPayments }, '💰 My payments');
  }
};