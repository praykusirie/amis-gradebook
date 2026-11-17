/**
 * ============================================================
 * setup_reset.gs — UPDATE ONLY THE CLASSES THAT CHANGED
 * ============================================================
 * Replaces the students of the classes listed in CLASSES_TO_REPLACE with the
 * data in migrationdata.gs. Every other class (Year 3A, 3B, 5A, 6A) is NOT touched.
 * A class that has no students at all yet (Year 4B in your live sheet) is added.
 *
 * Order of work:
 *   1. Validates MIGRATION_STUDENTS. Nothing changes if validation fails.
 *   2. Finds the old rows of the classes being replaced.
 *   3. Stops if a student who has marks/reports is NOT in the new lists, or if
 *      their number now belongs to a different child. Override: updateChangedClassesForce().
 *      Students who simply change class keep their number; their marks are re-filed
 *      under the new class (step 6b).
 *   4. Saves a backup tab: Students_backup_YYYYMMDD_HHmmss.
 *   5. Deletes only the old rows of the replaced classes.
 *   6. Appends the new rows of those classes (values placed by column HEADER name).
 *   7. Raises Config > AdmissionCounter to at least the highest AMISSTD number.
 *
 * HOW TO RUN: Apps Script editor > choose updateChangedClasses > Run > read the log.
 * ============================================================
 */

var CLASSES_TO_REPLACE = [
  'Nursery', 'Junior', 'Senior A', 'Senior B',
  'Year 1A', 'Year 1B', 'Year 2A', 'Year 2B',
  'Year 3C', 'Year 4A', 'Year 5B', 'Year 6B'
];

function updateChangedClasses()      { _updateChangedClasses_(false); }
function updateChangedClassesForce() { _updateChangedClasses_(true);  }

function _updateChangedClasses_(force) {
  var ss = getBackendSheet_();
  var sh = ss.getSheetByName('Students');
  if (!sh) throw new Error('Students tab not found.');

  var replaceSet = {};
  CLASSES_TO_REPLACE.forEach(function (c) { replaceSet[c] = true; });

  // ── 0. Classes that have NO students yet (e.g. Year 4B) are added too ─
  // They are not "replaced" (nothing to delete) — their students are simply appended.
  var addedMissing = [];
  (function () {
    var hd = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim(); });
    var ci = hd.indexOf('CurrentClass');
    if (ci === -1) return;
    var have = {};
    if (sh.getLastRow() > 1) {
      sh.getRange(2, ci + 1, sh.getLastRow() - 1, 1).getValues().forEach(function (r) { have[String(r[0]).trim()] = true; });
    }
    MIGRATION_STUDENTS.forEach(function (m) {
      var c = String(m[7]).trim();
      if (!replaceSet[c] && !have[c]) { replaceSet[c] = true; addedMissing.push(c); }
    });
  })();
  if (addedMissing.length) {
    var uniq = addedMissing.filter(function (c, k) { return addedMissing.indexOf(c) === k; });
    Logger.log('Classes with no students yet, will be added: ' + uniq.join(', '));
  }

  // ── 1. Validate migration data ─────────────────────────────
  var clsData = ss.getSheetByName('Classes').getDataRange().getValues();
  var trackByClass = {};
  for (var i = 1; i < clsData.length; i++) {
    trackByClass[String(clsData[i][0]).trim()] = String(clsData[i][1]).trim();
  }

  var newRowsSrc = MIGRATION_STUDENTS.filter(function (s) { return replaceSet[s[7]]; });
  var seen = {}, maxNum = 0, problems = [];
  MIGRATION_STUDENTS.forEach(function (s, n) {
    var label = 'Entry ' + (n + 1) + ' (' + s[0] + ' ' + s[1] + ' ' + s[2] + ')';
    if (s.length !== 8) problems.push(label + ': expected 8 values, found ' + s.length);
    if (!/^AMISSTD\d{5}$/.test(s[0])) problems.push(label + ': bad admission number');
    if (seen[s[0]]) problems.push(label + ': duplicate admission number');
    seen[s[0]] = true;
    if (!trackByClass[String(s[7]).trim()]) problems.push(label + ': class "' + s[7] + '" not in Classes tab');
    var num = parseInt(String(s[0]).replace('AMISSTD', ''), 10);
    if (num > maxNum) maxNum = num;
  });
  if (problems.length) {
    throw new Error('Migration data has ' + problems.length + ' problem(s). Nothing was changed.\n' +
      problems.slice(0, 20).join('\n'));
  }

  // ── 2. Locate old rows of the classes being replaced ───────
  var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim(); });
  var idx = {};
  headers.forEach(function (h, k) { idx[h] = k; });
  ['AdmissionNo', 'FirstName', 'LastName', 'DOB', 'Gender', 'Nationality',
   'ParentEmail', 'CurrentClass', 'Track', 'Status'].forEach(function (h) {
    if (idx[h] === undefined) throw new Error('Students tab is missing column "' + h + '". Nothing was changed.');
  });

  var lastRow = sh.getLastRow();
  var all = lastRow > 1 ? sh.getRange(2, 1, lastRow - 1, headers.length).getValues() : [];
  var removeRows = [];        // sheet row numbers
  var removedIds = {};
  var keptIds = {};
  all.forEach(function (r, k) {
    var id = String(r[idx.AdmissionNo]).trim();
    if (!id) return;
    if (replaceSet[String(r[idx.CurrentClass]).trim()]) { removeRows.push(k + 2); removedIds[id] = true; }
    else keptIds[id] = true;
  });

  // The new rows must not collide with rows we are keeping
  var clashes = newRowsSrc.filter(function (s) { return keptIds[s[0]]; }).map(function (s) { return s[0]; });
  if (clashes.length) {
    throw new Error('These admission numbers already belong to untouched classes: ' +
      clashes.join(', ') + '. Nothing was changed.');
  }

  // ── 3. Marks/reports that would end up on the wrong child or class ─
  // An admission number is "at risk" when (a) it disappears, (b) it now belongs to a
  // DIFFERENT child (same number, different name), or (c) the child moves to another class
  // while marks are still filed under the old class.
  var normName = function (a, b) { return String(a || '').toUpperCase().replace(/[^A-Z]/g, '') + String(b || '').toUpperCase().replace(/[^A-Z]/g, ''); };
  var newById = {};
  newRowsSrc.forEach(function (s) { newById[s[0]] = { name: normName(s[1], s[2]), cls: s[7] }; });
  var oldById = {};
  all.forEach(function (r) {
    var id = String(r[idx.AdmissionNo]).trim();
    if (id) oldById[id] = { name: normName(r[idx.FirstName], r[idx.LastName]), cls: String(r[idx.CurrentClass]).trim() };
  });
  var vanishSet = {};
  Object.keys(removedIds).forEach(function (id) {
    var n = newById[id];
    if (!n || n.name !== oldById[id].name) vanishSet[id] = 'gone-or-reassigned';
  });

  var linkedHits = [];
  ['Scores_Numeric', 'Scores_CPA', 'Scores_Skill', 'Reports_Queue'].forEach(function (name) {
    var t = ss.getSheetByName(name);
    if (!t || t.getLastRow() < 2) return;
    var data = t.getRange(2, 1, t.getLastRow() - 1, 1).getValues();
    var n = data.filter(function (r) { return vanishSet[String(r[0]).trim()]; }).length;
    if (n) linkedHits.push(name + ': ' + n + ' rows');
  });
  if (linkedHits.length && !force) {
    throw new Error('STOPPED — marks/reports exist for students who are NOT in the new lists or whose number now belongs to someone else (' + linkedHits.join(', ') +
      '). Nothing was changed. Decide what to do with those students first, or run updateChangedClassesForce() to import anyway (their marks are kept, but stay unattached).');
  }

  // ── 4. Backup ──────────────────────────────────────────────
  var stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd_HHmmss');
  if (lastRow > 1) {
    sh.copyTo(ss).setName('Students_backup_' + stamp);
    Logger.log('Backup saved: Students_backup_' + stamp);
  }

  // ── 5. Delete ONLY the old rows of replaced classes (bottom-up, in runs) ──
  removeRows.sort(function (a, b) { return b - a; });
  var p = 0;
  while (p < removeRows.length) {
    var end = removeRows[p], start = end, q = p + 1;
    while (q < removeRows.length && removeRows[q] === start - 1) { start = removeRows[q]; q++; }
    sh.deleteRows(start, end - start + 1);
    p = q;
  }

  // ── 6. Append the new rows ─────────────────────────────────
  var rows = newRowsSrc.map(function (s) {
    var r = new Array(headers.length);
    for (var k = 0; k < r.length; k++) r[k] = '';
    r[idx.AdmissionNo]  = s[0];
    r[idx.FirstName]    = String(s[1]).trim();
    r[idx.LastName]     = String(s[2]).trim();
    r[idx.DOB]          = s[3];
    r[idx.Gender]       = s[4];
    r[idx.Nationality]  = s[5];
    r[idx.ParentEmail]  = String(s[6]).trim();
    r[idx.CurrentClass] = s[7];
    r[idx.Track]        = trackByClass[String(s[7]).trim()];
    r[idx.Status]       = 'Active';
    return r;
  });
  var startRow = sh.getLastRow() + 1;
  sh.getRange(startRow, idx.DOB + 1, rows.length, 1).setNumberFormat('@'); // keep DOB as text
  sh.getRange(startRow, 1, rows.length, headers.length).setValues(rows);

  // ── 6b. Re-file marks of children who changed class ─────────
  // Marks follow the child (admission number). If a child moved class, the ClassName on their
  // marks is updated to the new class so teachers of the new class see them.
  var relabelled = 0;
  ['Scores_Numeric', 'Scores_CPA', 'Scores_Skill'].forEach(function (name) {
    var t = ss.getSheetByName(name);
    if (!t || t.getLastRow() < 2) return;
    var rng = t.getRange(2, 1, t.getLastRow() - 1, 2);
    var vals = rng.getValues(), changed = false;
    vals.forEach(function (r) {
      var id = String(r[0]).trim();
      if (newById[id] && String(r[1]).trim() !== newById[id].cls) { r[1] = newById[id].cls; relabelled++; changed = true; }
    });
    if (changed) rng.setValues(vals);
  });

  // ── 7. Admission counter (only ever raised) ────────────────
  var cfg = ss.getSheetByName('Config');
  var cfgData = cfg.getDataRange().getValues();
  var counterRow = -1, current = 0;
  for (var c = 1; c < cfgData.length; c++) {
    if (String(cfgData[c][0]).trim() === 'AdmissionCounter') {
      counterRow = c + 1; current = parseInt(cfgData[c][1], 10) || 0; break;
    }
  }
  if (counterRow === -1) throw new Error('AdmissionCounter not found in Config (students were written).');
  var newCounter = Math.max(current, maxNum);
  cfg.getRange(counterRow, 2).setValue(newCounter);
  try { _configCache = null; } catch (e) {}

  try { logAudit_(ADMIN_EMAIL, 'UPDATE_CHANGED_CLASSES',
    'Replaced ' + removeRows.length + ' rows with ' + rows.length + ' in: ' + CLASSES_TO_REPLACE.join(', ') +
    '. Counter=' + newCounter + (force ? ' [FORCED]' : '')); } catch (e) {}
  try { invalidateAdminDashboardCache_(); } catch (e) {}

  Logger.log('Marks re-filed to the child\'s new class: ' + relabelled + ' rows.');
  Logger.log('DONE. Removed ' + removeRows.length + ' old rows, added ' + rows.length + ' new rows.');
  Logger.log('Untouched classes kept as they were. AdmissionCounter = ' + newCounter +
    ' (next new student = AMISSTD' + ('00000' + (newCounter + 1)).slice(-5) + ')');
}