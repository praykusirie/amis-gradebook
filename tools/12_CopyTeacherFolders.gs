/**
 * ============================================================
 * COPY TEACHER FOLDERS  ->  TERM 2
 * ============================================================
 * Copies every subfolder (with all files and nested folders) from the
 * source folder into the TERM 2 folder. Originals are never changed.
 *
 * Skips: GRADEBOOK, MISS. MARTHA, MISS. GLADYES (already in TERM 2 under
 * the names MISS. MARTHA and MISS. GLAYDESS).
 *
 * Safe to re-run: folders that already exist in the destination are
 * reused, and files already copied (same name) are not copied again.
 * If Google's time limit stops it, just run copyTeacherFolders() again.
 *
 * Run as the account that can open the source folders
 * (prayjonas@arushameru.sc.tz).
 * ============================================================
 */

var COPY_SRC_ID_  = '1sxRH56giTdO8YhDhDAZdzYzoG5NHosSP';
var COPY_DEST_ID_ = '1n9IBMK2frd5udnVQi-p55pNMrKy61viU';
var COPY_SKIP_    = ['GRADEBOOK', 'MISS. MARTHA', 'MISS. GLADYES'];
var COPY_BUDGET_MS_ = 5 * 60 * 1000;   // stop cleanly before Google's 6 min limit

// Run this first: lists what would be copied and changes nothing.
function previewCopyTeacherFolders() {
  var src = DriveApp.getFolderById(COPY_SRC_ID_);
  var it = src.getFolders(), n = 0, skipped = [];
  while (it.hasNext()) {
    var f = it.next();
    if (COPY_SKIP_.indexOf(f.getName()) !== -1) { skipped.push(f.getName()); continue; }
    n++;
    Logger.log('WOULD COPY: ' + f.getName() + '  (' + countFiles_(f) + ' files)');
  }
  Logger.log('Folders to copy: ' + n + '. Skipped: ' + skipped.join(', '));
}

function copyTeacherFolders() {
  var start = Date.now();
  var src = DriveApp.getFolderById(COPY_SRC_ID_);
  var dest = DriveApp.getFolderById(COPY_DEST_ID_);
  var stats = { folders: 0, files: 0, skipped: 0, failed: [], timedOut: false };

  var it = src.getFolders();
  var tops = [];
  while (it.hasNext()) tops.push(it.next());
  tops.sort(function (a, b) { return a.getName() < b.getName() ? -1 : 1; });

  for (var i = 0; i < tops.length; i++) {
    var f = tops[i];
    if (COPY_SKIP_.indexOf(f.getName()) !== -1) continue;
    if (Date.now() - start > COPY_BUDGET_MS_) { stats.timedOut = true; break; }
    copyFolderInto_(f, dest, start, stats);
    if (stats.timedOut) break;
  }

  Logger.log('Folders created: ' + stats.folders + ' | Files copied: ' + stats.files +
             ' | Already there: ' + stats.skipped + ' | Failed: ' + stats.failed.length);
  if (stats.failed.length) Logger.log('FAILED:\n' + stats.failed.join('\n'));
  if (stats.timedOut) Logger.log('TIME LIMIT REACHED. Run copyTeacherFolders() again to continue.');
  else Logger.log('DONE. Everything copied.');
}

function copyFolderInto_(srcFolder, destParent, start, stats) {
  var name = srcFolder.getName();
  var target;
  var existing = destParent.getFoldersByName(name);
  if (existing.hasNext()) target = existing.next();
  else { target = destParent.createFolder(name); stats.folders++; }

  // count what is already in the target, by file name
  var have = {};
  var fi = target.getFiles();
  while (fi.hasNext()) { var n = fi.next().getName(); have[n] = (have[n] || 0) + 1; }

  var files = srcFolder.getFiles();
  while (files.hasNext()) {
    if (Date.now() - start > COPY_BUDGET_MS_) { stats.timedOut = true; return; }
    var file = files.next();
    var fname = file.getName();
    if (have[fname] > 0) { have[fname]--; stats.skipped++; continue; }
    try {
      file.makeCopy(fname, target);
      stats.files++;
    } catch (e) {
      stats.failed.push(name + ' / ' + fname + ' : ' + e.message);
    }
  }

  var subs = srcFolder.getFolders();
  while (subs.hasNext()) {
    if (Date.now() - start > COPY_BUDGET_MS_) { stats.timedOut = true; return; }
    copyFolderInto_(subs.next(), target, start, stats);
    if (stats.timedOut) return;
  }
}

function countFiles_(folder) {
  var c = 0, fi = folder.getFiles();
  while (fi.hasNext()) { fi.next(); c++; }
  var sf = folder.getFolders();
  while (sf.hasNext()) c += countFiles_(sf.next());
  return c;
}
