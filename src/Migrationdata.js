/**
 * ============================================================
 *  migration_4b.gs — add the real Year 4B class (tab "Roaster_4B")
 * ============================================================
 *  WHAT IT DOES
 *  Takes the Year 4B list (pasted into M4B_ROSTER below, copied from the tab
 *  "Roaster_4B" of GRADE BOOK TERM 1-2026-2027) and adds those
 *  children to the Students tab as Year 4B. Before adding anyone it checks the
 *  WHOLE Students tab (every class, active or inactive) so nobody is added twice.
 *
 *  HOW EACH CHILD IS DECIDED
 *    ADD            not found in the system: will be added with a new AMISSTD number
 *    SKIP_EXISTS    same name already in the system (any class): NOT added, NOT moved
 *    HOLD_REVIEW    a very similar name exists (spelling, extra name, same birthday):
 *                   NOT added until you look. If it really is a different child, put
 *                   the StudentID in FORCE_ADD_IDS below and run again.
 *    SKIP_LISTED    you put the StudentID in SKIP_IDS
 *    BLOCKED        no first/last name in the row
 *  A child listed twice in the tab (same name) is merged into one row.
 *  Sharing a parent e-mail is NOT treated as "already exists" (brothers and
 *  sisters share e-mails). It is only shown as a note.
 *
 *  HOW TO RUN (Apps Script editor > pick the function > Run > read the log)
 *    1. preview4B()               changes NOTHING. Writes a tab "Migration_4B_Review".
 *    2. import4B()                adds the ADD rows. Saves a backup tab first.
 *    3. undoImport4B()            takes the last import back (only if no marks exist).
 *
 *  CLEAN-UP OF THE 23 WRONG "YEAR 4B" RECORDS (AMISSTD00310-00332). RUN THIS FIRST.
 *    previewOldYear4B()           lists them and says what will happen to each. Changes nothing.
 *    deleteOldYear4B()            DELETES them from the Students tab (backup tab saved first).
 *                                 A record that already has marks or reports is never deleted.
 *    restoreOldYear4B()           puts the deleted rows back from the backup tab.
 *    deactivateOldYear4B()        softer alternative: sets them Inactive instead of deleting.
 *
 *  Admin accounts only. Nothing is deleted anywhere.
 * ============================================================
 */

var M4B_CFG = {
  // 'EMBEDDED' = use the list pasted into M4B_ROSTER at the bottom of the CONFIG section (recommended:
  //              nothing depends on the other spreadsheet, and what you see is what gets imported).
  // 'SHEET'    = read the tab below live from the other spreadsheet instead.
  SOURCE_MODE: 'EMBEDDED',
  SOURCE_SPREADSHEET_ID: '1Vhwk5A6NIYCmyy5keBRGBY_tNHGTP9iZq5x6VnTiFUs',   // GRADE BOOK TERM 1-2026-2027
  SOURCE_TAB: 'Roaster_4B',
  CLASS_NAME: 'Year 4B',
  STATUS: 'Active',
  REVIEW_TAB: 'Migration_4B_Review',

  // StudentID values (first column of Roaster_4B) you have checked and want added
  // even though the check found a similar name. Example: ['8021']
  FORCE_ADD_IDS: [],
  // StudentID values you do NOT want added. Example: ['8033']
  SKIP_IDS: [],

  // The wrong "Year 4B" records created by the earlier import (last year's 4B, now in Year 5)
  OLD_4B_FIRST_NUMBER: 310,
  OLD_4B_LAST_NUMBER: 332,
  // AdmissionNo values in that range you want to KEEP as Year 4B. Example: ['AMISSTD00325']
  OLD_4B_KEEP: [],
  // false (safe): only records whose SAME child is also active in another class are set Inactive.
  //               A record with no twin is listed for you to decide and is left alone.
  // true:         also set Inactive the ones with no twin (only after you checked them).
  OLD_4B_DEACTIVATE_NO_TWIN: false
};


/**
 * THE YEAR 4B LIST (pasted from Roaster_4B). Columns:
 * [ source ID, FirstName, LastName, DOB (day/month/year), Nationality, Gender, ParentEmail ]
 * Fix a mistake here (a date, an e-mail) before running import4B(). Empty means unknown.
 */
var M4B_ROSTER = [
  ["8002", "TANGANEEV", "KAUR", "13/03/2018", "TANZANIAN", "FEMALE", "charanveer779@gmail.com"],
  ["8003", "STUTI", "PATEL", "", "", "FEMALE", "silkypatel2980@gmail.com"],
  ["8004", "MIA", "JIMENEZ", "5/6/2018", "SPANISH", "FEMALE", "Sandra.arquero.jimenez@gmail.com"],
  ["8005", "PRECIOUS", "CALVIN", "14/12 /2017", "TANZANIAN", "FEMALE", "calvinkilu13@gmail.com"],
  ["8006", "NERON", "PENDAELI", "16/2/2017", "TANZANIAN", "MALE", "linassenkondo93@gmail.com"],
  ["8007", "NATALIE", "MUSHI", "19/9/2018", "TANZANIAN", "FEMALE", "norbertjustine@gmail.com"],
  ["8008", "LIGHTNESS", "TIMBUKA", "2/5/2018", "TANZANIAN", "FEMALE", "timbukadc@gmail.com"],
  ["8009", "KHYANSH", "MALDE", "22/12/2017", "TANZANIAN", "MALE", "bijalhetul@gmail.com"],
  ["8010", "JAYDEN", "ROCKY", "21/11/2017", "TANZANIAN", "MALE", "happynessjoseph2@gmail.com"],
  ["8011", "IAN", "DISMAS", "26/3/2018", "TANZANIAN", "MALE", "dvkileo@gmail.com"],
  ["8012", "GIANNA", "ROBERT", "3/11/2017", "TANZANIAN", "FEMALE", "kazivoda@gmail.com"],
  ["8013", "ELIAN", "NDUNG'U", "1/1/2019", "TANZANIAN", "MALE", "veronicammosha@gmail.com"],
  ["8014", "ASMA", "ABDI", "3/9/2018", "TANZANIAN", "FEMALE", "Nasraabdy9@gmail.com"],
  ["8015", "ADRIEL", "MARTIN", "09/08/2017", "TANZANIAN", "MALE", "hmsele@yahoo.com"],
  ["8016", "AIDAN", "ADAM", "30/04/2018", "TANZANIAN", "MALE", "Kmsan66@yahoo.co.in"],
  ["8017", "BERNICE", "LYIMO", "08/10/2018", "TANZANIAN", "FEMALE", "akiango.ak@gmail.com"],
  ["8018", "DHVEN", "NIKHIL", "31/08/2017", "TANZANIAN", "MALE", ""],
  ["8019", "FARAJA", "FRANCIS", "08/06/2018", "TANZANIAN", "FEMALE", ""],
  ["8020", "HAMMAD", "ABDULRAZACK", "", "TANZANIAN", "MALE", "shamymshanga@yahoo.com"],
  ["8021", "HASSAN", "AHMED", "", "TANZANIAN", "MALE", "massyhassan17@gmail.com"],
  ["8022", "KEITA", "NGEREJA", "07/04/2018", "CANADIAN", "MALE", "kristijkenyon@gmail.com"],
  ["8023", "MARKO", "SANDEV", "07/07/2017", "TANZANIAN", "MALE", "zanemoshisandev@gmail.com"],
  ["8024", "MOHAMAD", "IBRAHIM", "03/10/2017", "TANZANIAN", "MALE", "Massyhassan17@gmail.com"],
  ["8025", "NUMAIR", "QURESH", "17/05/2017", "TANZANIAN", "MALE", "office@nimaliafrica.com"],
  ["8026", "PAULA", "MICHAEL", "30/08/2018", "TANZANIAN", "FEMALE", ""],
  ["8027", "STUTI", "PATEL", "", "TANZANIAN", "FEMALE", "silkypatel2980@gmail.com"],
  ["8028", "JADA", "SULTAN", "07/11/", "TANZANIAN", "FEMALE", "Fardossastanley@icloud"],
  ["8029", "BETSALEEL", "NGANGU", "", "CONGOLESE", "MALE", ""],
  ["8030", "AIZEL", "PARAG", "3/11/2017", "TANZANIAN", "FEMALE", "Paragsakaria@hotmail.com"],
  ["8031", "HANNAN", "HAIDAR", "15/10/2019", "TANZANIAN", "FEMALE", "hawahaji45@gmail.com"],
  ["8032", "TALIA", "ZULFIKAAIR", "14/10/2017", "TANZANIAN", "FEMALE", ""],
  ["8033", "EMMY", "JOSHUA", "", "", "FEMALE", ""]
];


// ═══════════════════════════════════════════════════════════
//  PUBLIC ENTRY POINTS
// ═══════════════════════════════════════════════════════════

function preview4B() {
  m4bRequireAdmin_();
  var plan = m4bBuildPlan_();
  m4bWriteReviewTab_(plan, null);
  m4bLogPlan_(plan);
  Logger.log('PREVIEW ONLY. Nothing was added. Open the tab "' + M4B_CFG.REVIEW_TAB + '" in the backend sheet to read it.');
  Logger.log('If it looks right, run import4B().');
}

function import4B() {
  var actor = m4bRequireAdmin_();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('The gradebook is busy. Try again in a minute.');
  try {
    var plan = m4bBuildPlan_();
    m4bLogPlan_(plan);
    if (plan.blockers.length) {
      m4bWriteReviewTab_(plan, null);
      throw new Error('Stopped, nothing was added: ' + plan.blockers.join(' | '));
    }
    var toAdd = plan.rows.filter(function (r) { return r.action === 'ADD'; });
    if (!toAdd.length) {
      m4bWriteReviewTab_(plan, null);
      Logger.log('Nothing to add. Everyone in ' + M4B_CFG.SOURCE_TAB + ' is already in the system or is on hold.');
      return;
    }

    var ss = getBackendSheet_();
    var sh = ss.getSheetByName('Students');
    var H = m4bStudentHeaders_(sh);

    // 1. backup first
    var backupName = m4bBackup_(ss, sh);

    // 2. new admission numbers (never lower than the counter or the highest number in use)
    var cfg = ss.getSheetByName('Config');
    var cfgData = cfg.getDataRange().getValues();
    var counterRow = -1, counter = 0;
    for (var i = 1; i < cfgData.length; i++) {
      if (String(cfgData[i][0]).trim() === 'AdmissionCounter') { counterRow = i + 1; counter = parseInt(cfgData[i][1], 10) || 0; break; }
    }
    if (counterRow === -1) throw new Error('AdmissionCounter not found in the Config tab.');
    var maxUsed = m4bMaxAdmissionNumber_(sh, H);
    var next = Math.max(counter, maxUsed) + 1;

    // 3. build the rows by column NAME
    var width = sh.getLastColumn();
    var newRows = [], added = [];
    toAdd.forEach(function (r) {
      var adm = 'AMISSTD' + ('00000' + next).slice(-5);
      next++;
      var row = [];
      for (var c = 0; c < width; c++) row.push('');
      row[H.AdmissionNo] = adm;
      row[H.FirstName] = r.first;
      row[H.LastName] = r.last;
      row[H.DOB] = r.dobText;
      row[H.Gender] = r.gender;
      row[H.Nationality] = r.nationality;
      row[H.ParentEmail] = r.email;
      if (H.ParentPhone !== undefined) row[H.ParentPhone] = '';
      row[H.CurrentClass] = M4B_CFG.CLASS_NAME;
      row[H.Track] = plan.track;
      row[H.Status] = M4B_CFG.STATUS;
      newRows.push(row);
      r.newAdmissionNo = adm;
      added.push(adm);
    });

    // 4. write (DOB as plain text first, so Sheets never turns 5/4/2019 into a US date)
    var start = sh.getLastRow() + 1;
    sh.getRange(start, H.DOB + 1, newRows.length, 1).setNumberFormat('@');
    sh.getRange(start, 1, newRows.length, width).setValues(newRows);
    cfg.getRange(counterRow, 2).setValue(next - 1);
    try { _configCache = null; } catch (e) {}
    try { _classDataCache = null; } catch (e) {}
    SpreadsheetApp.flush();

    // 5. check what was written
    var check = sh.getRange(start, H.AdmissionNo + 1, newRows.length, 1).getValues()
      .map(function (x) { return String(x[0]).trim(); });
    var okAll = added.every(function (a, k) { return check[k] === a; });

    PropertiesService.getScriptProperties().setProperty('M4B_LAST_IMPORT',
      JSON.stringify({ at: new Date().toISOString(), by: actor, backup: backupName, admissionNos: added }));
    try { logAudit_(actor, 'MIGRATE_4B', 'Added ' + added.length + ' to ' + M4B_CFG.CLASS_NAME + ': ' + added[0] + ' to ' + added[added.length - 1] + ' (backup ' + backupName + ')'); } catch (e) {}
    try { invalidateAdminDashboardCache_(); } catch (e) {}

    m4bWriteReviewTab_(plan, added);
    Logger.log('DONE. Added ' + added.length + ' children to ' + M4B_CFG.CLASS_NAME + ': ' + added[0] + ' to ' + added[added.length - 1] + '.');
    Logger.log('Written-back check: ' + (okAll ? 'OK' : 'MISMATCH, look at the Students tab'));
    Logger.log('AdmissionCounter is now ' + (next - 1) + '. Backup tab: ' + backupName + '.');
    Logger.log('To take this import back, run undoImport4B().');
  } finally {
    lock.releaseLock();
  }
}

function undoImport4B() {
  var actor = m4bRequireAdmin_();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('The gradebook is busy. Try again in a minute.');
  try {
    var raw = PropertiesService.getScriptProperties().getProperty('M4B_LAST_IMPORT');
    if (!raw) throw new Error('There is no saved import to undo.');
    var info = JSON.parse(raw);
    var set = {};
    info.admissionNos.forEach(function (a) { set[a] = true; });

    var withMarks = m4bAdmissionsWithRecords_(set);
    var stuck = Object.keys(withMarks);
    if (stuck.length) throw new Error('Not undone: these children already have marks or reports: ' + stuck.join(', '));

    var ss = getBackendSheet_();
    var sh = ss.getSheetByName('Students');
    var H = m4bStudentHeaders_(sh);
    m4bBackup_(ss, sh);
    var last = sh.getLastRow();
    var vals = last > 1 ? sh.getRange(2, 1, last - 1, sh.getLastColumn()).getValues() : [];
    var removed = 0;
    for (var i = vals.length - 1; i >= 0; i--) {
      var adm = String(vals[i][H.AdmissionNo]).trim();
      if (set[adm] && String(vals[i][H.CurrentClass]).trim() === M4B_CFG.CLASS_NAME) {
        sh.deleteRow(i + 2);
        removed++;
      }
    }
    PropertiesService.getScriptProperties().deleteProperty('M4B_LAST_IMPORT');
    try { _classDataCache = null; } catch (e) {}
    try { logAudit_(actor, 'UNDO_MIGRATE_4B', 'Removed ' + removed + ' rows (' + info.admissionNos[0] + ' to ' + info.admissionNos[info.admissionNos.length - 1] + ')'); } catch (e) {}
    try { invalidateAdminDashboardCache_(); } catch (e) {}
    Logger.log('Removed ' + removed + ' rows. The AdmissionCounter was left as it is, so those numbers will not be used again.');
  } finally {
    lock.releaseLock();
  }
}


// ═══════════════════════════════════════════════════════════
//  CLEAN-UP OF THE 23 WRONG "YEAR 4B" RECORDS
// ═══════════════════════════════════════════════════════════

function previewOldYear4B() {
  m4bRequireAdmin_();
  var t = m4bOldYear4BTargets_();
  Logger.log('Records in ' + M4B_CFG.CLASS_NAME + ' numbered ' + M4B_CFG.OLD_4B_FIRST_NUMBER + '-' + M4B_CFG.OLD_4B_LAST_NUMBER + ': ' + t.rows.length);
  t.rows.forEach(function (r) {
    Logger.log('  ' + r.adm + '  ' + r.first + ' ' + r.last + '  [' + r.status + ']  ' +
      (r.keep ? 'KEEP (you listed it in OLD_4B_KEEP)' : r.hasRecords ? 'HAS MARKS/REPORTS: will NOT be deleted' : 'no marks: WILL BE DELETED') +
      (r.twin ? '  | same child is also in ' + r.twin.cls + ' as ' + r.twin.adm : (r.keep || r.hasRecords) ? '' : '  | no same-name record in another class (deleted anyway as you asked; restoreOldYear4B() can bring it back)'));
  });
  Logger.log('PREVIEW ONLY. Nothing changed. To delete the ones marked WILL BE DELETED run deleteOldYear4B(). To only hide them run deactivateOldYear4B().');
}

function deleteOldYear4B() {
  var actor = m4bRequireAdmin_();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('The gradebook is busy. Try again in a minute.');
  try {
    var t = m4bOldYear4BTargets_();
    var todo = t.rows.filter(function (r) { return !r.keep && !r.hasRecords; });
    var left = t.rows.filter(function (r) { return todo.indexOf(r) === -1; });
    if (!todo.length) { Logger.log('Nothing to delete.'); return; }
    var ss = getBackendSheet_();
    var sh = ss.getSheetByName('Students');
    var H = m4bStudentHeaders_(sh);
    var backupName = m4bBackup_(ss, sh);
    var before = sh.getLastRow();

    // bottom to top, and check the admission number on the row right before deleting it
    var wanted = {};
    todo.forEach(function (r) { wanted[r.adm] = true; });
    var rows = todo.map(function (r) { return r.sheetRow; }).sort(function (a, b) { return b - a; });
    var deleted = [];
    rows.forEach(function (rowNo) {
      var adm = String(sh.getRange(rowNo, H.AdmissionNo + 1).getValue()).trim();
      var cls = String(sh.getRange(rowNo, H.CurrentClass + 1).getValue()).trim();
      if (!wanted[adm] || cls !== M4B_CFG.CLASS_NAME) return;          // the sheet moved: never delete the wrong row
      sh.deleteRow(rowNo);
      deleted.push(adm);
    });
    SpreadsheetApp.flush();
    try { _classDataCache = null; } catch (e) {}

    var stillThere = m4bMaxCheck_(sh, H, wanted);
    deleted.sort();
    PropertiesService.getScriptProperties().setProperty('M4B_LAST_DELETE',
      JSON.stringify({ at: new Date().toISOString(), by: actor, backup: backupName, admissionNos: deleted }));
    try { logAudit_(actor, 'DELETE_OLD_4B', 'Deleted ' + deleted.length + ' wrong Year 4B records ' + deleted[0] + ' to ' + deleted[deleted.length - 1] + ' (backup ' + backupName + ')'); } catch (e) {}
    try { invalidateAdminDashboardCache_(); } catch (e) {}
    Logger.log('DELETED ' + deleted.length + ' records from the Students tab (' + before + ' rows before, ' + sh.getLastRow() + ' now).');
    Logger.log('Check: ' + (stillThere.length ? 'PROBLEM, still present: ' + stillThere.join(', ') : 'none of them is left in Students. OK'));
    Logger.log('Backup tab: ' + backupName + '. To put them back run restoreOldYear4B().');
    if (left.length) {
      Logger.log('NOT DELETED (' + left.length + '): ' + left.map(function (r) {
        return r.adm + ' ' + r.first + ' ' + r.last + (r.hasRecords ? ' [has marks/reports]' : ' [in OLD_4B_KEEP]');
      }).join('; '));
    }
    Logger.log('The AdmissionCounter was not changed, so these numbers are never given to anyone else.');
  } finally {
    lock.releaseLock();
  }
}

function m4bMaxCheck_(sh, H, wanted) {
  var last = sh.getLastRow();
  var out = [];
  if (last < 2) return out;
  sh.getRange(2, 1, last - 1, sh.getLastColumn()).getValues().forEach(function (row) {
    var a = String(row[H.AdmissionNo]).trim();
    if (wanted[a] && String(row[H.CurrentClass]).trim() === M4B_CFG.CLASS_NAME) out.push(a);
  });
  return out;
}

function restoreOldYear4B() {
  var actor = m4bRequireAdmin_();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('The gradebook is busy. Try again in a minute.');
  try {
    var raw = PropertiesService.getScriptProperties().getProperty('M4B_LAST_DELETE');
    if (!raw) throw new Error('There is no saved delete to restore.');
    var info = JSON.parse(raw);
    var ss = getBackendSheet_();
    var sh = ss.getSheetByName('Students');
    var H = m4bStudentHeaders_(sh);
    var bk = ss.getSheetByName(info.backup);
    if (!bk) throw new Error('Backup tab "' + info.backup + '" no longer exists.');
    var present = {};
    var last = sh.getLastRow();
    if (last > 1) sh.getRange(2, H.AdmissionNo + 1, last - 1, 1).getValues().forEach(function (x) { present[String(x[0]).trim()] = true; });
    var want = {};
    info.admissionNos.forEach(function (a) { want[a] = true; });
    var width = sh.getLastColumn();
    var back = [];
    var bl = bk.getLastRow();
    (bl > 1 ? bk.getRange(2, 1, bl - 1, Math.min(width, bk.getLastColumn())).getValues() : []).forEach(function (row) {
      var a = String(row[H.AdmissionNo]).trim();
      if (want[a] && !present[a]) { while (row.length < width) row.push(''); back.push(row); }
    });
    if (!back.length) { Logger.log('Nothing to restore.'); return; }
    var start = sh.getLastRow() + 1;
    sh.getRange(start, H.DOB + 1, back.length, 1).setNumberFormat('@');
    sh.getRange(start, 1, back.length, width).setValues(back);
    SpreadsheetApp.flush();
    try { _classDataCache = null; } catch (e) {}
    PropertiesService.getScriptProperties().deleteProperty('M4B_LAST_DELETE');
    try { logAudit_(actor, 'RESTORE_OLD_4B', 'Restored ' + back.length + ' records from ' + info.backup); } catch (e) {}
    try { invalidateAdminDashboardCache_(); } catch (e) {}
    Logger.log('Restored ' + back.length + ' records from ' + info.backup + ' (they are at the bottom of the Students tab).');
  } finally {
    lock.releaseLock();
  }
}

function deactivateOldYear4B() {
  var actor = m4bRequireAdmin_();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('The gradebook is busy. Try again in a minute.');
  try {
    var t = m4bOldYear4BTargets_();
    var todo = t.rows.filter(function (r) { return !r.keep && !r.hasRecords && r.status !== 'Inactive' && (r.twin || M4B_CFG.OLD_4B_DEACTIVATE_NO_TWIN); });
    var left = t.rows.filter(function (r) { return todo.indexOf(r) === -1 && r.status !== 'Inactive'; });
    if (!todo.length) { Logger.log('Nothing to change.'); return; }
    var ss = getBackendSheet_();
    var sh = ss.getSheetByName('Students');
    var H = m4bStudentHeaders_(sh);
    var backupName = m4bBackup_(ss, sh);
    todo.forEach(function (r) { sh.getRange(r.sheetRow, H.Status + 1).setValue('Inactive'); });
    SpreadsheetApp.flush();
    try { _classDataCache = null; } catch (e) {}
    try { logAudit_(actor, 'DEACTIVATE_OLD_4B', 'Set ' + todo.length + ' wrong Year 4B records Inactive (backup ' + backupName + ')'); } catch (e) {}
    try { invalidateAdminDashboardCache_(); } catch (e) {}
    Logger.log('Set ' + todo.length + ' records to Inactive. Backup tab: ' + backupName + '. Nothing was deleted.');
    Logger.log('To bring one back, change its Status in the Students tab to Active.');
    if (left.length) {
      Logger.log('LEFT AS THEY ARE (' + left.length + '): ' + left.map(function (r) {
        return r.adm + ' ' + r.first + ' ' + r.last + (r.hasRecords ? ' [has marks/reports]' : r.keep ? ' [in OLD_4B_KEEP]' : ' [no twin in another class]');
      }).join('; '));
    }
  } finally {
    lock.releaseLock();
  }
}

function m4bOldYear4BTargets_() {
  var ss = getBackendSheet_();
  var sh = ss.getSheetByName('Students');
  var H = m4bStudentHeaders_(sh);
  var last = sh.getLastRow();
  var vals = last > 1 ? sh.getRange(2, 1, last - 1, sh.getLastColumn()).getValues() : [];
  var keep = {};
  M4B_CFG.OLD_4B_KEEP.forEach(function (a) { keep[a] = true; });

  var byKey = {};
  vals.forEach(function (row, i) {
    var key = m4bNameKey_(row[H.FirstName], row[H.LastName]);
    (byKey[key] = byKey[key] || []).push({ adm: String(row[H.AdmissionNo]).trim(), cls: String(row[H.CurrentClass]).trim(), status: String(row[H.Status]).trim() });
  });

  var picked = [], set = {};
  vals.forEach(function (row, i) {
    var adm = String(row[H.AdmissionNo]).trim();
    var n = parseInt(adm.replace(/\D/g, ''), 10);
    if (String(row[H.CurrentClass]).trim() !== M4B_CFG.CLASS_NAME) return;
    if (!(n >= M4B_CFG.OLD_4B_FIRST_NUMBER && n <= M4B_CFG.OLD_4B_LAST_NUMBER)) return;
    set[adm] = true;
    var key = m4bNameKey_(row[H.FirstName], row[H.LastName]);
    var twin = (byKey[key] || []).filter(function (x) { return x.adm !== adm && x.cls !== M4B_CFG.CLASS_NAME && x.status !== 'Inactive'; })[0] || null;
    picked.push({ adm: adm, first: String(row[H.FirstName]).trim(), last: String(row[H.LastName]).trim(), status: String(row[H.Status]).trim(),
                  sheetRow: i + 2, twin: twin, keep: !!keep[adm], hasRecords: false });
  });
  var withRecords = m4bAdmissionsWithRecords_(set);
  picked.forEach(function (r) { r.hasRecords = !!withRecords[r.adm]; });
  return { rows: picked };
}


// ═══════════════════════════════════════════════════════════
//  THE PLAN (reads, checks, decides. Writes nothing)
// ═══════════════════════════════════════════════════════════

function m4bBuildPlan_() {
  var blockers = [];

  // ── the class must exist ──────────────────────────────────
  var classInfo = null;
  try { classInfo = lookupClass_(M4B_CFG.CLASS_NAME); } catch (e) {}
  if (!classInfo) blockers.push('The class "' + M4B_CFG.CLASS_NAME + '" is not in the Classes tab.');
  var track = classInfo ? classInfo.track : 'Numeric';

  // ── read the roster tab ───────────────────────────────────
  var values, shown;
  if (M4B_CFG.SOURCE_MODE === 'SHEET') {
    var src = SpreadsheetApp.openById(M4B_CFG.SOURCE_SPREADSHEET_ID);
    var tab = src.getSheetByName(M4B_CFG.SOURCE_TAB);
    if (!tab) throw new Error('Tab "' + M4B_CFG.SOURCE_TAB + '" not found in the source spreadsheet.');
    values = tab.getDataRange().getValues();
    shown = tab.getDataRange().getDisplayValues();
  } else {
    values = [['StudentID', 'FirstName', 'LastName', 'DOB', 'Nationality', 'Gender', 'ParentEmail', M4B_CFG.CLASS_NAME]]
      .concat(M4B_ROSTER.map(function (r) { return [r[0], r[1], r[2], r[3], r[4], r[5], r[6], '']; }));
    shown = values;
  }
  if (values.length < 2) throw new Error('The Year 4B list has no students.');

  var head = values[0].map(function (h) { return String(h).toLowerCase().replace(/[^a-z]/g, ''); });
  function col(names) {
    for (var k = 0; k < names.length; k++) { var ix = head.indexOf(names[k]); if (ix !== -1) return ix; }
    return -1;
  }
  var C = {
    id: col(['studentid', 'id']), first: col(['firstname', 'first']), last: col(['lastname', 'last', 'surname']),
    dob: col(['dob', 'dateofbirth']), nat: col(['nationality']), gender: col(['gender', 'sex']), email: col(['parentemail', 'email'])
  };
  ['first', 'last'].forEach(function (k) { if (C[k] === -1) blockers.push('Column for ' + k + ' name not found in ' + M4B_CFG.SOURCE_TAB + '.'); });

  // the last header names the class, e.g. "Year 4B": make sure this really is the 4B tab
  var lastHeader = '';
  for (var h = values[0].length - 1; h >= 0; h--) { if (String(values[0][h]).trim()) { lastHeader = String(values[0][h]).trim(); break; } }
  if (lastHeader && lastHeader !== M4B_CFG.CLASS_NAME) {
    blockers.push('The last header in ' + M4B_CFG.SOURCE_TAB + ' says "' + lastHeader + '", not "' + M4B_CFG.CLASS_NAME + '".');
  }

  var records = [];
  for (var r = 1; r < values.length; r++) {
    var first = C.first === -1 ? '' : m4bClean_(shown[r][C.first]);
    var last = C.last === -1 ? '' : m4bClean_(shown[r][C.last]);
    var srcId = C.id === -1 ? '' : String(shown[r][C.id]).trim();
    if (!first && !last && !srcId) continue;                       // empty row
    var notes = [];

    var rawDob = C.dob === -1 ? '' : values[r][C.dob];
    var dob = m4bParseDob_(rawDob, shown[r][C.dob]);
    if (dob.problem) notes.push(dob.problem);
    if (dob.iso) {
      var y = parseInt(dob.iso.slice(0, 4), 10);
      if (y >= 2019 || y <= 2015) notes.push('age looks unusual for Year 4 (born ' + y + '): please check');
    }

    var gender = C.gender === -1 ? '' : String(shown[r][C.gender]).trim().toUpperCase();
    if (gender && gender !== 'MALE' && gender !== 'FEMALE') { notes.push('gender "' + gender + '" not understood, left blank'); gender = ''; }
    if (!gender) notes.push('no gender');

    var email = C.email === -1 ? '' : String(shown[r][C.email]).replace(/\s+/g, '');
    if (!email) notes.push('no parent e-mail');
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) notes.push('parent e-mail looks wrong: ' + email);

    var nat = C.nat === -1 ? '' : m4bClean_(shown[r][C.nat]).toUpperCase();

    records.push({
      srcRow: r + 1, srcId: srcId, first: first, last: last, dobIso: dob.iso, dobText: dob.text,
      nationality: nat, gender: gender, email: email, notes: notes, mergedIds: []
    });
  }

  // ── the same child listed twice in the tab: merge into one ──
  var merged = [], seen = {};
  records.forEach(function (rec) {
    if (!rec.first || !rec.last) { merged.push(rec); return; }
    var key = m4bNameKey_(rec.first, rec.last);
    if (seen[key]) {
      var keepRec = seen[key];
      keepRec.mergedIds.push(rec.srcId);
      ['dobIso', 'dobText', 'nationality', 'gender', 'email'].forEach(function (f) { if (!keepRec[f] && rec[f]) keepRec[f] = rec[f]; });
      keepRec.notes = keepRec.notes.filter(function (n) { return !/^no (gender|parent e-mail)/.test(n) && !/date of birth/.test(n); })
        .concat(rec.notes.filter(function (n) { return keepRec.notes.indexOf(n) === -1 && !/^no (gender|parent e-mail)/.test(n) && !/date of birth/.test(n); }));
      if (!keepRec.dobText) keepRec.notes.push('no date of birth');
      if (!keepRec.gender) keepRec.notes.push('no gender');
      if (!keepRec.email) keepRec.notes.push('no parent e-mail');
      return;
    }
    seen[key] = rec;
    merged.push(rec);
  });
  merged.forEach(function (rec) {
    if (rec.mergedIds.length) rec.notes.unshift('listed ' + (rec.mergedIds.length + 1) + ' times in the tab (IDs ' + [rec.srcId].concat(rec.mergedIds).join(', ') + '), merged into one');
    if (!rec.dobText && rec.notes.indexOf('no date of birth') === -1 && !rec.notes.some(function (n) { return /date of birth/.test(n); })) rec.notes.push('no date of birth');
  });

  // ── the check against everything already in the system ──────
  var ss = getBackendSheet_();
  var sh = ss.getSheetByName('Students');
  var H = m4bStudentHeaders_(sh);
  var lastRow = sh.getLastRow();
  var live = (lastRow > 1 ? sh.getRange(2, 1, lastRow - 1, sh.getLastColumn()).getValues() : [])
    .filter(function (row) { return String(row[H.AdmissionNo]).trim(); })
    .map(function (row) {
      var first = String(row[H.FirstName]).trim(), last = String(row[H.LastName]).trim();
      return {
        adm: String(row[H.AdmissionNo]).trim(), first: first, last: last,
        cls: String(row[H.CurrentClass]).trim(), status: String(row[H.Status]).trim() || 'Active',
        email: String(row[H.ParentEmail]).trim().toLowerCase(),
        dobIso: m4bParseDob_(row[H.DOB], row[H.DOB]).iso,
        key: m4bNameKey_(first, last), tokens: m4bTokens_(first + ' ' + last)
      };
    });
  var liveByKey = {};
  live.forEach(function (s) { (liveByKey[s.key] = liveByKey[s.key] || []).push(s); });

  var skipIds = {}, forceIds = {};
  M4B_CFG.SKIP_IDS.forEach(function (x) { skipIds[String(x)] = true; });
  M4B_CFG.FORCE_ADD_IDS.forEach(function (x) { forceIds[String(x)] = true; });

  merged.forEach(function (rec) {
    rec.match = null; rec.matchKind = '';
    if (!rec.first || !rec.last) {
      rec.action = 'BLOCKED'; rec.reason = 'first or last name is empty';
      blockers.push('Row ' + rec.srcRow + ' (ID ' + rec.srcId + '): ' + rec.reason);
      return;
    }
    var key = m4bNameKey_(rec.first, rec.last);
    var tokens = m4bTokens_(rec.first + ' ' + rec.last);

    var exact = liveByKey[key];
    if (exact && exact.length) { rec.match = exact[0]; rec.matchKind = 'same name'; }
    else {
      var best = null, why = '';
      live.forEach(function (s) {
        if (best) return;
        var common = tokens.filter(function (t) { return s.tokens.indexOf(t) !== -1; }).length;
        var subset = common >= 2 && (common === tokens.length || common === s.tokens.length);
        var close = key.length >= 10 && s.key.length >= 10 && m4bEdit_(key, s.key) <= 2;
        var sameDob = rec.dobIso && s.dobIso && rec.dobIso === s.dobIso && common >= 1;
        if (subset) { best = s; why = 'name almost the same (extra or missing name)'; }
        else if (close) { best = s; why = 'spelling almost the same'; }
        else if (sameDob) { best = s; why = 'same date of birth and a shared name'; }
      });
      if (best) { rec.match = best; rec.matchKind = why; }
    }

    // brothers/sisters: same parent e-mail is only a note
    if (rec.email) {
      var sibs = live.filter(function (s) { return s.email && s.email === rec.email.toLowerCase() && (!rec.match || s.adm !== rec.match.adm); }).slice(0, 3);
      if (sibs.length) rec.notes.push('shares parent e-mail with ' + sibs.map(function (s) { return s.first + ' ' + s.last + ' (' + s.cls + ')'; }).join(', ') + ': fine if brothers/sisters');
    }

    if (skipIds[rec.srcId]) { rec.action = 'SKIP_LISTED'; rec.reason = 'you listed this ID in SKIP_IDS'; }
    else if (rec.match && rec.matchKind === 'same name') {
      rec.action = 'SKIP_EXISTS';
      rec.reason = 'already in the system as ' + rec.match.adm + ' (' + rec.match.cls + ', ' + rec.match.status + ')';
    } else if (rec.match && !forceIds[rec.srcId]) {
      rec.action = 'HOLD_REVIEW';
      rec.reason = 'possible match: ' + rec.matchKind + ' -> ' + rec.match.adm + ' ' + rec.match.first + ' ' + rec.match.last + ' (' + rec.match.cls + ', ' + rec.match.status + ')';
    } else {
      rec.action = 'ADD'; rec.reason = rec.match ? 'possible match ignored because you listed the ID in FORCE_ADD_IDS' : 'not in the system';
    }
  });

  return { rows: merged, blockers: blockers, track: track, sourceRows: records.length };
}


// ═══════════════════════════════════════════════════════════
//  REPORTING
// ═══════════════════════════════════════════════════════════

function m4bLogPlan_(plan) {
  var n = { ADD: 0, SKIP_EXISTS: 0, HOLD_REVIEW: 0, SKIP_LISTED: 0, BLOCKED: 0 };
  plan.rows.forEach(function (r) { n[r.action] = (n[r.action] || 0) + 1; });
  Logger.log('Rows read from ' + M4B_CFG.SOURCE_TAB + ': ' + plan.sourceRows + '  ->  ' + plan.rows.length + ' different children');
  Logger.log('  ADD ' + n.ADD + '   already in system ' + n.SKIP_EXISTS + '   on hold for review ' + n.HOLD_REVIEW +
             '   skipped by you ' + n.SKIP_LISTED + '   blocked ' + n.BLOCKED);
  plan.rows.forEach(function (r) {
    if (r.action !== 'ADD' || r.notes.length) {
      Logger.log('  [' + r.action + '] ID ' + r.srcId + ' ' + r.first + ' ' + r.last + ' : ' + (r.action === 'ADD' ? '' : r.reason + (r.notes.length ? ' | ' : '')) + r.notes.join('; '));
    }
  });
  plan.blockers.forEach(function (b) { Logger.log('  BLOCKER: ' + b); });
}

function m4bWriteReviewTab_(plan, addedNumbers) {
  var ss = getBackendSheet_();
  var sh = ss.getSheetByName(M4B_CFG.REVIEW_TAB) || ss.insertSheet(M4B_CFG.REVIEW_TAB);
  sh.clear();
  var head = ['Action', 'SourceRow', 'SourceID', 'FirstName', 'LastName', 'DOB', 'Gender', 'Nationality', 'ParentEmail',
              'Why', 'Notes', 'MatchedAdmissionNo', 'MatchedClass', 'NewAdmissionNo'];
  var out = [head];
  plan.rows.forEach(function (r) {
    out.push([r.action, r.srcRow, r.srcId, r.first, r.last, r.dobText, r.gender, r.nationality, r.email, r.reason,
              r.notes.join('; '), r.match ? r.match.adm : '', r.match ? r.match.cls : '', r.newAdmissionNo || '']);
  });
  sh.getRange(1, 1, out.length, head.length).setNumberFormat('@');
  sh.getRange(1, 1, out.length, head.length).setValues(out);
  try { sh.getRange(1, 1, 1, head.length).setFontWeight('bold'); sh.setFrozenRows(1); } catch (e) {}
}


// ═══════════════════════════════════════════════════════════
//  HELPERS
// ═══════════════════════════════════════════════════════════

function m4bRequireAdmin_() {
  var email = '';
  try { email = Session.getActiveUser().getEmail(); } catch (e) {}
  if (!email) { try { email = Session.getEffectiveUser().getEmail(); } catch (e) {} }
  var staff = lookupStaff_(email);
  if (!staff || !staff.active || !staff.isAdmin) throw new Error('This tool is for administrators only.');
  return email;
}

function m4bStudentHeaders_(sh) {
  var hd = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (x) { return String(x).trim(); });
  var H = {};
  ['AdmissionNo', 'FirstName', 'LastName', 'DOB', 'Gender', 'Nationality', 'ParentEmail', 'ParentPhone', 'CurrentClass', 'Track', 'Status']
    .forEach(function (name) { var ix = hd.indexOf(name); if (ix !== -1) H[name] = ix; });
  ['AdmissionNo', 'FirstName', 'LastName', 'DOB', 'Gender', 'Nationality', 'ParentEmail', 'CurrentClass', 'Track', 'Status'].forEach(function (name) {
    if (H[name] === undefined) throw new Error('Students tab is missing the column "' + name + '".');
  });
  return H;
}

function m4bMaxAdmissionNumber_(sh, H) {
  var last = sh.getLastRow();
  if (last < 2) return 0;
  var max = 0;
  sh.getRange(2, H.AdmissionNo + 1, last - 1, 1).getValues().forEach(function (x) {
    var n = parseInt(String(x[0]).replace(/\D/g, ''), 10);
    if (n > max) max = n;
  });
  return max;
}

function m4bBackup_(ss, sh) {
  var tz = Session.getScriptTimeZone();
  var name = 'Students_backup_' + Utilities.formatDate(new Date(), tz, 'yyyyMMdd_HHmmss');
  var copy = sh.copyTo(ss);
  copy.setName(name);
  return name;
}

/** Which of these admission numbers already have marks, ratings or reports? Returns {adm:true}. */
function m4bAdmissionsWithRecords_(set) {
  var found = {};
  ['Scores_Numeric', 'Scores_CPA', 'Scores_Skill', 'Reports_Queue'].forEach(function (tab) {
    var sh = getBackendSheet_().getSheetByName(tab);
    if (!sh || sh.getLastRow() < 2) return;
    sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().forEach(function (x) {
      var a = String(x[0]).trim();
      if (set[a]) found[a] = true;
    });
  });
  return found;
}

function m4bClean_(v) {
  return String(v === null || v === undefined ? '' : v).replace(/\s+/g, ' ').trim();
}

function m4bTokens_(s) {
  return String(s).toUpperCase().replace(/['’`]/g, '').replace(/[^A-Z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
}

/** Same child, whatever the order or spacing of the names. */
function m4bNameKey_(first, last) {
  return m4bTokens_(String(first) + ' ' + String(last)).sort().join(' ');
}

function m4bEdit_(a, b) {
  if (a === b) return 0;
  var prev = [], cur = [], i, j;
  for (j = 0; j <= b.length; j++) prev[j] = j;
  for (i = 1; i <= a.length; i++) {
    cur = [i];
    for (j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/**
 * Any cell (Date, "13/03/2018", "14/12 /2017", "0711/", "") -> { iso, text, problem }
 * Day first, like the rest of the gradebook. text is d/m/yyyy (what the Students tab uses).
 */
function m4bParseDob_(value, shownValue) {
  var out = { iso: '', text: '', problem: '' };
  function fromParts(d, m, y) {
    d = parseInt(d, 10); m = parseInt(m, 10); y = parseInt(y, 10);
    if (y < 100) y += (y > 30 ? 1900 : 2000);
    var thisYear = new Date().getFullYear();
    if (!(y >= 1990 && y <= thisYear) || !(m >= 1 && m <= 12) || !(d >= 1 && d <= 31)) return false;
    var t = new Date(y, m - 1, d);
    if (t.getFullYear() !== y || t.getMonth() !== m - 1 || t.getDate() !== d) return false;
    out.iso = y + '-' + ('0' + m).slice(-2) + '-' + ('0' + d).slice(-2);
    out.text = d + '/' + m + '/' + y;
    return true;
  }
  if (value === null || value === undefined || value === '') { return out; }
  if (Object.prototype.toString.call(value) === '[object Date]') {
    if (!isNaN(value.getTime()) && fromParts(value.getDate(), value.getMonth() + 1, value.getFullYear())) return out;
    out.problem = 'date of birth is not a real date, left blank';
    return out;
  }
  var s = String(shownValue === undefined || shownValue === null || shownValue === '' ? value : shownValue).trim();
  if (!s) return out;
  var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m && fromParts(m[3], m[2], m[1])) return out;
  m = s.match(/^(\d{1,2})\s*[\/\.\-]\s*(\d{1,2})\s*[\/\.\-]\s*(\d{4})\s*$/);
  if (m && fromParts(m[1], m[2], m[3])) return out;
  out.problem = 'date of birth "' + s + '" is not a real date, left blank';
  return out;
}