// The monthly backup, saved to Google Drive by itself (Zip 217). Its own Google project, apart from the outside check. Free.
// Set up once, easiest on a computer (docs/DEPLOY.md, "The monthly backup to Google Drive"):
//   1. script.google.com > New project. Delete what is there and paste this whole file.
//   2. Pick "start" next to Run, press Run, and Allow. The log shows a key, once.
//   3. Put that key in Cloudflare as the secret BACKUP_SECRET. After the next deploy, run "start" again: it saves this month.
// From then on it looks once a day and saves one file a month in the Drive folder "Pickleball backups". It never deletes or replaces a file.
// Stop it: run "stop". See the key again: run "showKey". A new key: run "newKey", then put it in Cloudflare and deploy.
// The files have phone numbers: keep the folder private. Never share this project or its log: the key opens the whole backup.

var SITE = 'https://pickleball.juncaj.net';
var FOLDER = 'Pickleball backups';
var ZONE = 'America/Detroit';

/** Run by hand. Safe to run again: never a second timer, and never a second file for a month already saved. */
function start() {
  if (!kept_().getProperty('key')) newKey();
  stop();
  ScriptApp.newTrigger('daily').timeBased().everyDays(1).atHour(4).inTimezone(ZONE).create();
  // Tell the site again even when it was told before (after a restore it may have forgotten).
  kept_().deleteProperty('told');
  try {
    daily();
    console.log('Done. This month is saved in your Drive, in the folder "' + FOLDER + '".');
  } catch (e) {
    console.log('Not saved yet. ' + e.message + ' It also tries again by itself every day.');
  }
}

function stop() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    ScriptApp.deleteTrigger(t);
  });
}

/** Two random IDs from Google, 64 letters and numbers. */
function newKey() {
  kept_().setProperty('key', (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''));
  showKey();
}

function showKey() {
  console.log('Your key, for Cloudflare only (BACKUP_SECRET). Do not send it to anyone:\n' + kept_().getProperty('key'));
}

/** Once a day, between 4:00 and 5:00 AM Eastern. Most days there is nothing to do. What fails here is tried again the next day. */
function daily() {
  var kept = kept_();
  var day = Utilities.formatDate(new Date(), ZONE, 'yyyy-MM-dd');
  var month = day.slice(0, 7);
  if (kept.getProperty('told') === month) return;
  var folder = folder_();
  if (!has_(folder, 'pickleball-backup-' + month)) {
    var text = ask_('/api/cron/backup', { method: 'get' });
    if (!real_(text)) throw new Error('What the site sent is not a backup file, so nothing was saved.');
    folder.createFile(Utilities.newBlob(text, 'application/json', 'pickleball-backup-' + day + '.json'));
  }
  ask_('/api/cron/backup-saved', { method: 'post', contentType: 'application/json', payload: JSON.stringify({ month: month }) });
  kept.setProperty('told', month);
}

/** One call to the site, the key in a header. Never puts the key or the answer in an error. */
function ask_(path, options) {
  options.headers = { 'X-Backup-Secret': kept_().getProperty('key') };
  options.muteHttpExceptions = true;
  options.followRedirects = false;
  var status = 0;
  var text = '';
  try {
    var res = UrlFetchApp.fetch(SITE + path, options);
    status = res.getResponseCode();
    text = res.getContentText('UTF-8');
  } catch (e) {
    // No answer at all: status stays 0.
  }
  if (status === 401) throw new Error('The site does not know this key yet. Put it in Cloudflare as BACKUP_SECRET, ask Claude to deploy, then run start again.');
  if (status === 429) throw new Error('Too many tries. Wait an hour.');
  if (status !== 200) throw new Error('The site did not answer as it should (' + status + ').');
  return text;
}

function real_(text) {
  try {
    var v = JSON.parse(text);
    return v.format === 'pickleball-backup' && v.version >= 1 && ['groups', 'players', 'sessions'].every(function (t) {
      return v.tables[t].length > 0;
    });
  } catch (e) {
    return false;
  }
}

/** Is this month's file in the folder (not in the trash)? Drive itself is asked, so a hiccup never makes a second file. */
function has_(folder, start) {
  var files = folder.getFiles();
  while (files.hasNext()) {
    var f = files.next();
    if (f.getName().indexOf(start) === 0 && !f.isTrashed()) return true;
  }
  return false;
}

/** The folder used before (wherever Alex moved it), else one with this name in My Drive, else a new one. Never one in the trash. */
function folder_() {
  var kept = kept_();
  var found = null;
  try {
    found = DriveApp.getFolderById(kept.getProperty('folder'));
  } catch (e) {
    // None yet, or deleted for good.
  }
  if (!found || found.isTrashed()) {
    found = null;
    var same = DriveApp.getRootFolder().getFoldersByName(FOLDER);
    while (!found && same.hasNext()) {
      var f = same.next();
      if (!f.isTrashed()) found = f;
    }
    found = found || DriveApp.createFolder(FOLDER);
    kept.setProperty('folder', found.getId());
  }
  return found;
}

function kept_() {
  return PropertiesService.getScriptProperties();
}
