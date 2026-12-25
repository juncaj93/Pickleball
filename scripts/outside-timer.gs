// The outside check on a Google timer (Zip 195). GitHub starts its hourly runs hours late; Google runs this every 10 minutes, free, and it does not
// sit on Cloudflare, where the site is. Set up once (docs/DEPLOY.md, "The outside check"):
//   1. script.google.com > New project. Delete what is there and paste this whole file.
//   2. Put the bot token and the chat ID between the quotes below. They stay in your own private Google project, never in GitHub.
//   3. Pick "start" next to Run, press Run, and Allow. Telegram says "The outside check is on."
// Stop it: pick "stop" and press Run. It reads the site only, and no player data is kept or sent.
var BOT_TOKEN = '';
var CHAT_ID = '';

var SITE = 'https://pickleball.juncaj.net';

/** Run once by hand. */
function start() {
  stop();
  say('✅ The outside check is on. It looks at the pickleball site every 10 minutes.\n' + SITE);
  PropertiesService.getScriptProperties().deleteProperty('told');
  ScriptApp.newTrigger('check').timeBased().everyMinutes(10).create();
}

function stop() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    ScriptApp.deleteTrigger(t);
  });
}

/** Every 10 minutes. One message when something is wrong, one when all is fine again, nothing in between. */
function check() {
  var kept = PropertiesService.getScriptProperties();
  var told = kept.getProperty('told') === 'yes';
  var problems = look();
  // Three tries, a minute apart, before the first message: a short hiccup is not news.
  for (var i = 0; i < 2 && problems.length && !told; i++) {
    Utilities.sleep(60000);
    problems = look();
  }
  if (!problems.length === !told) return;
  var when = Utilities.formatDate(new Date(), 'America/Detroit', 'EEE, MMM d, h:mm a') + ' Eastern.';
  // A message Telegram did not take throws, so nothing is remembered and the next run tries again.
  if (problems.length) say('🔴 The pickleball site has a problem.\n- ' + problems.join('\n- ') + '\nSeen ' + when + '\n' + SITE);
  else say('✅ The pickleball site is fine again.\nChecked ' + when + '\n' + SITE);
  kept.setProperty('told', problems.length ? 'yes' : 'no');
}

/** The same three questions as scripts/live-check.mjs: the page and its script, the data, the 5 minute clock. */
function look() {
  var problems = [];
  var page = get('/');
  var src = page.status === 200 ? /<script[^>]+type="module"[^>]+src="([^"]+)"/.exec(page.text) : null;
  if (!src) problems.push(page.status === 0 ? 'The site did not answer.' : 'The page did not load (' + page.status + ').');
  else {
    var js = get(src[1]);
    if (js.status !== 200 || /^\s*<!doctype/i.test(js.text) || js.text.length < 1000) problems.push('The page loads but its script does not.');
  }
  var facts = json(get('/api/up'));
  if (!facts || facts.data !== 'ok') problems.push('The data does not answer.');
  else if (!json(get('/api/group'))) problems.push('The game list does not answer.');
  if (facts && facts.clock === 'late') problems.push('The 5 minute clock stopped ' + facts.clockMinutes + ' minutes ago.');
  else if (facts && facts.clock !== 'ok') problems.push('Could not tell if the 5 minute clock runs.');
  return problems;
}

function get(path) {
  try {
    var res = UrlFetchApp.fetch(SITE + path, { muteHttpExceptions: true, headers: { 'Cache-Control': 'no-cache' } });
    return { status: res.getResponseCode(), text: res.getContentText() };
  } catch (e) {
    return { status: 0, text: '' };
  }
}

function json(answer) {
  if (answer.status !== 200) return null;
  try {
    var v = JSON.parse(answer.text);
    return v && typeof v === 'object' ? v : null;
  } catch (e) {
    return null;
  }
}

function say(text) {
  if (!BOT_TOKEN || !CHAT_ID) throw new Error('Put the bot token and the chat ID between the quotes at the top first.');
  var code = 0;
  try {
    code = UrlFetchApp.fetch('https://api.telegram.org/bot' + BOT_TOKEN + '/sendMessage', {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({ chat_id: CHAT_ID, text: text, link_preview_options: { is_disabled: true } }),
      muteHttpExceptions: true,
    }).getResponseCode();
  } catch (e) {
    // Never the error itself: it can carry the address, and the address carries the token.
  }
  if (code !== 200) throw new Error('Telegram did not take the message (' + code + '). Look at the bot token and the chat ID.');
}
