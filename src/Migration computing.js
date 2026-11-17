/**
 * ============================================================
 *  migration_computing.gs — Computing MONTHLY marks, Years 4A to 6B
 * ============================================================
 *  WHAT IT DOES
 *  Puts the Computing marks that Pray collected (typed lists, matched to the
 *  official class lists) into the Scores_Numeric tab as:
 *      Subject = Computing, Assessment = Monthly, Year/Term = the current ones in Config.
 *  Marks for Year 4A and Year 4B are saved under Mr Honest Rutayega, the rest under Pray.
 *  Nothing is overwritten: a child who already has a Computing Monthly mark is skipped
 *  and shown in the review tab.
 *
 *  HOW TO RUN (Apps Script editor > pick the function > Run > read the log)
 *    1. restoreLenana4A()          puts Lenana Vukashin Sumari back in Year 4A (she was removed by a
 *                                  roster update on 29 Sep; her Mathematics and Global Perspectives
 *                                  marks are still in Scores_Numeric and re-attach by her number).
 *    2. previewComputing()         changes NOTHING. Writes the tab "Migration_Computing_Review".
 *    3. importComputing()          backs up Scores_Numeric, then adds the marks.
 *    4. undoImportComputing()      takes the last import back (marks you changed since are kept).
 *  Running importComputing() twice is safe: children already imported are skipped.
 *
 *  HELD: one child (Emmy Joshua, Year 4B) has no mark yet because two different marks were
 *  typed (22 and 12). Put the right number in the last column of her row below, then run
 *  importComputing() again: it adds only her.
 *
 *  Admin accounts only. Nothing is deleted except by undoImportComputing().
 * ============================================================
 */

var MC_CFG = {
  SUBJECT: 'Computing',
  ASSESSMENT: 'Monthly',
  REVIEW_TAB: 'Migration_Computing_Review',
  // who the marks are saved under (EnteredBy), per class
  ENTERED_BY: {
    'Year 4A': 'honest.rutayega@arushameru.sc.tz',
    'Year 4B': 'honest.rutayega@arushameru.sc.tz',
    'Year 5A': 'prayjonas@arushameru.sc.tz',
    'Year 5B': 'prayjonas@arushameru.sc.tz',
    'Year 6A': 'prayjonas@arushameru.sc.tz',
    'Year 6B': 'prayjonas@arushameru.sc.tz'
  },
  // false = a child who already has a Computing Monthly mark is left alone
  OVERWRITE_EXISTING: false
};

/**
 * [ class, admission number, official name (used as a safety check), mark (%) ]
 * Fix a mark here before running importComputing(). null = not entered yet.
 */
var MC_MARKS = [
  // Year 4A
  ["Year 4A", "AMISSTD00280", "AADITYASINH SHAILESH SARVAIYA", 65],
  ["Year 4A", "AMISSTD00281", "JENSENGOLD WILLIAM", 52],
  ["Year 4A", "AMISSTD00282", "BURHANUDDIN KAPASI", 20],
  ["Year 4A", "AMISSTD00283", "DEBORAHPERAHTA NOEL", 30],
  ["Year 4A", "AMISSTD00285", "JORDAN JAMAL", 42],
  ["Year 4A", "AMISSTD00286", "LOVENESS JULIUS", 78],
  ["Year 4A", "AMISSTD00288", "JOSHUA ROBERT", 48],
  ["Year 4A", "AMISSTD00289", "NELVIN EMANUEL", 57],
  ["Year 4A", "AMISSTD00290", "MALKIELA KPAOSSOU", 75],
  ["Year 4A", "AMISSTD00292", "SHANE KIRIGITI", 40],
  ["Year 4A", "AMISSTD00293", "SYBILLE NELSON", 62],
  ["Year 4A", "AMISSTD00294", "THERESA BRANDMAIR", 62],
  ["Year 4A", "AMISSTD00295", "ZANE MUTWIRII", 62],
  ["Year 4A", "AMISSTD00296", "ELON BENSON", 62],
  ["Year 4A", "AMISSTD00297", "ALEXIS FRANK", 55],
  ["Year 4A", "AMISSTD00298", "ARMAAN RATHORE", 57],
  ["Year 4A", "AMISSTD00299", "BENET SWAI", 42],
  ["Year 4A", "AMISSTD00300", "HASSAN FREZMOHAMED", 60],
  ["Year 4A", "AMISSTD00301", "IMNAS IGNAS", 75],
  ["Year 4A", "AMISSTD00302", "AVANTHIKA MAHESHWARAN", 78],
  ["Year 4A", "AMISSTD00303", "BRYSON OBADIA", 20],
  ["Year 4A", "AMISSTD00304", "CEYLIN TUMSIFU", 42],
  ["Year 4A", "AMISSTD00305", "GISELA DENIS", 30],
  ["Year 4A", "AMISSTD00306", "AIDEN DEOCRESS", 45],
  ["Year 4A", "AMISSTD00307", "MICHELLE KWEKA KWEKA", 30],
  ["Year 4A", "AMISSTD00308", "AUSTINE KAVISHE", 70],
  ["Year 4A", "AMISSTD00309", "AKSHITA VANKAT", 40],
  ["Year 4A", "AMISSTD00437", "LENANA VUKASHIN SUMARI", 50],
  // Year 4B
  ["Year 4B", "AMISSTD00490", "TANGANEEV KAUR", 75],
  ["Year 4B", "AMISSTD00491", "STUTI PATEL", 48],
  ["Year 4B", "AMISSTD00492", "MIA JIMENEZ", 48],
  ["Year 4B", "AMISSTD00493", "PRECIOUS CALVIN", 57],
  ["Year 4B", "AMISSTD00494", "NERON PENDAELI", 20],
  ["Year 4B", "AMISSTD00495", "NATALIE MUSHI", 52],
  ["Year 4B", "AMISSTD00496", "LIGHTNESS TIMBUKA", 75],
  ["Year 4B", "AMISSTD00497", "KHYANSH MALDE", 38],
  ["Year 4B", "AMISSTD00498", "JAYDEN ROCKY", 65],
  ["Year 4B", "AMISSTD00499", "IAN DISMAS", 52],
  ["Year 4B", "AMISSTD00501", "ELIAN NDUNG'U", 40],
  ["Year 4B", "AMISSTD00502", "ASMA ABDI", 38],
  ["Year 4B", "AMISSTD00503", "ADRIEL MARTIN", 50],
  ["Year 4B", "AMISSTD00504", "AIDAN ADAM", 55],
  ["Year 4B", "AMISSTD00505", "BERNICE LYIMO", 48],
  ["Year 4B", "AMISSTD00506", "DHVEN NIKHIL", 65],
  ["Year 4B", "AMISSTD00507", "FARAJA FRANCIS", 20],
  ["Year 4B", "AMISSTD00508", "HAMMAD ABDULRAZACK", 38],
  ["Year 4B", "AMISSTD00509", "HASSAN AHMED", 48],
  ["Year 4B", "AMISSTD00510", "KEITA NGEREJA", 57],
  ["Year 4B", "AMISSTD00511", "MARKO SANDEV", 48],
  ["Year 4B", "AMISSTD00512", "MOHAMAD IBRAHIM", 42],
  ["Year 4B", "AMISSTD00513", "NUMAIR QURESH", 52],
  ["Year 4B", "AMISSTD00514", "PAULA MICHAEL", 68],
  ["Year 4B", "AMISSTD00515", "JADA SULTAN", 22],
  ["Year 4B", "AMISSTD00516", "BETSALEEL NGANGU", 92],
  ["Year 4B", "AMISSTD00517", "AIZEL PARAG", 48],
  ["Year 4B", "AMISSTD00518", "HANNAN HAIDAR", 20],
  ["Year 4B", "AMISSTD00520", "EMMY JOSHUA", null],
  // Year 5A
  ["Year 5A", "AMISSTD00333", "KRISS IBRAHIM SILVERY", 52],
  ["Year 5A", "AMISSTD00334", "ANMOL MOHAMED HUSSEIN", 88],
  ["Year 5A", "AMISSTD00335", "CAREN ABDUL JUMA", 48],
  ["Year 5A", "AMISSTD00336", "GIOVANNI ANTHONY MAIGE", 78],
  ["Year 5A", "AMISSTD00337", "HADRIEL MTEKI HERI", 50],
  ["Year 5A", "AMISSTD00338", "INAAYA HAMAD JOSEPH", 55],
  ["Year 5A", "AMISSTD00339", "MADIBA LENGOKO LEITURA", 57],
  ["Year 5A", "AMISSTD00340", "WEENA GOR LOU ROMARIC", 40],
  ["Year 5A", "AMISSTD00341", "LOUIS LAANYUNI LAIZER", 72],
  ["Year 5A", "AMISSTD00342", "LYNNEROSE AUGUSTINE MATEMU", 70],
  ["Year 5A", "AMISSTD00343", "SUDEIZ STEPHEN DIMOSO", 65],
  ["Year 5A", "AMISSTD00344", "DONELL FLORIAN MUTABAZI", 68],
  ["Year 5A", "AMISSTD00345", "ELSPETH TIMOTHY WIKEDZI", 52],
  ["Year 5A", "AMISSTD00346", "ETHAN LAMECK TITTOS", 35],
  ["Year 5A", "AMISSTD00347", "HAMRAJ SINGH BAMRAH", 70],
  ["Year 5A", "AMISSTD00348", "HAWA RASHID LEMU", 32],
  ["Year 5A", "AMISSTD00349", "HRIDAAN HANISH MARU", 78],
  ["Year 5A", "AMISSTD00350", "LETICIA GERALD LEMA", 40],
  ["Year 5A", "AMISSTD00351", "LIO GOSPEL MBASHA", 38],
  ["Year 5A", "AMISSTD00352", "STACEY JULIUS SAMWEL", 42],
  ["Year 5A", "AMISSTD00353", "IVAN GODLOVE MBISE", 45],
  ["Year 5A", "AMISSTD00354", "BRIAN GODWIN KAZAULA", 35],
  ["Year 5A", "AMISSTD00355", "JAIR PAUL SHAYO", 55],
  ["Year 5A", "AMISSTD00356", "DARWIN KEGIRE WANJARE", 57],
  // Year 5B
  ["Year 5B", "AMISSTD00357", "ABRAR SWALEH HASSAN", 38],
  ["Year 5B", "AMISSTD00358", "DELANO KARA WANJARE", 78],
  ["Year 5B", "AMISSTD00359", "EBENEZER ROBERT KAWISHE", 38],
  ["Year 5B", "AMISSTD00360", "BRIGHTON INNOCENT CHALAMILA", 55],
  ["Year 5B", "AMISSTD00361", "ALMA MWINYU SANGO", 65],
  ["Year 5B", "AMISSTD00363", "IVRAJ SINGH BAMRAM", 98],
  ["Year 5B", "AMISSTD00364", "MAKDA ABIYOU GEBRU", 98],
  ["Year 5B", "AMISSTD00365", "JOSIAH RAHEEL SHAKIR", 48],
  ["Year 5B", "AMISSTD00366", "KOIS LOPENY TAJIRI", 70],
  ["Year 5B", "AMISSTD00367", "MALENE ANTHONY CHAMANGA", 72],
  ["Year 5B", "AMISSTD00368", "SITTON SAITOTI SITTON", 78],
  ["Year 5B", "AMISSTD00369", "EMMANUEL PETER JAPHET", 68],
  ["Year 5B", "AMISSTD00370", "STELLA COMFORT SWAI", 65],
  ["Year 5B", "AMISSTD00371", "KATRIEL JOEL NJAMA", 75],
  ["Year 5B", "AMISSTD00372", "INEMA MPORE TETA INGRID", 80],
  ["Year 5B", "AMISSTD00373", "SREENIKA MAGESH DEENADAYAL", 70],
  ["Year 5B", "AMISSTD00374", "YUSRA YUSUF ISMAIL", 55],
  ["Year 5B", "AMISSTD00375", "AHLAAM ABDILLAHI ABDI", 60],
  ["Year 5B", "AMISSTD00376", "AIDEN FRANCIS BITANYI", 88],
  ["Year 5B", "AMISSTD00377", "BLESCIELLA JAMESON PETER", 40],
  ["Year 5B", "AMISSTD00378", "GABRIELLA GERALD KANE", 65],
  ["Year 5B", "AMISSTD00379", "NATHAN HERBERT MOLLEL", 40],
  ["Year 5B", "AMISSTD00380", "GERVAS GEORGE MSUYA", 40],
  ["Year 5B", "AMISSTD00381", "DAVID THEO SPANNRING", 30],
  // Year 6A
  ["Year 6A", "AMISSTD00384", "NESIA PATRICK", 82],
  ["Year 6A", "AMISSTD00385", "VANESSA ROBERT", 85],
  ["Year 6A", "AMISSTD00388", "ILHAM IBRAHIM", 88],
  ["Year 6A", "AMISSTD00389", "YUANNAH YONAH", 85],
  ["Year 6A", "AMISSTD00390", "BRINA STANSLAUS", 78],
  ["Year 6A", "AMISSTD00391", "JESCA MAYUNGA", 50],
  ["Year 6A", "AMISSTD00392", "ESMERALDA MEYASI", 80],
  ["Year 6A", "AMISSTD00393", "CHARLOTTE KELVIN", 92],
  ["Year 6A", "AMISSTD00394", "ELIORA TIMOTHY", 80],
  ["Year 6A", "AMISSTD00395", "NIEVES GODSLOVE", 70],
  ["Year 6A", "AMISSTD00397", "LENGAI WILSON", 72],
  ["Year 6A", "AMISSTD00398", "BRIAN ADEN", 68],
  ["Year 6A", "AMISSTD00399", "DALTON NKIRA", 60],
  ["Year 6A", "AMISSTD00400", "AIJAZ YUNUS", 65],
  ["Year 6A", "AMISSTD00401", "GABRIEL CRUZ", 60],
  ["Year 6A", "AMISSTD00402", "MELVIN MAIGE", 52],
  ["Year 6A", "AMISSTD00403", "LUCA JULIUS", 75],
  ["Year 6A", "AMISSTD00404", "COLTON MUCHIRI", 80],
  ["Year 6A", "AMISSTD00405", "AATIF MATIN", 80],
  ["Year 6A", "AMISSTD00406", "ZIAD RIZWAN", 78],
  ["Year 6A", "AMISSTD00407", "HARRISON EDWARD", 55],
  ["Year 6A", "AMISSTD00408", "ABIGAIL SEKISAGO", 38],
  ["Year 6A", "AMISSTD00409", "JOAN FERDINAND", 78],
  ["Year 6A", "AMISSTD00435", "ETHAN NJENGA", 60],
  ["Year 6A", "AMISSTD00436", "MALAKAI ARMSTRONG", 52],
  // Year 6B
  ["Year 6B", "AMISSTD00410", "Arther Gerald", 92],
  ["Year 6B", "AMISSTD00411", "Austin Gilbert", 82],
  ["Year 6B", "AMISSTD00412", "Bhavika Sharma", 88],
  ["Year 6B", "AMISSTD00413", "Chrispin Makarious", 65],
  ["Year 6B", "AMISSTD00414", "Christina Godwin", 57],
  ["Year 6B", "AMISSTD00415", "Ebenezer Piniel", 75],
  ["Year 6B", "AMISSTD00416", "Emmanuel Jackson", 38],
  ["Year 6B", "AMISSTD00417", "Happy Nickson", 70],
  ["Year 6B", "AMISSTD00418", "Hussein Fazal", 82],
  ["Year 6B", "AMISSTD00419", "Ivon Alvin", 88],
  ["Year 6B", "AMISSTD00420", "Jayden Moshi", 25],
  ["Year 6B", "AMISSTD00421", "Jayveer Singh", 85],
  ["Year 6B", "AMISSTD00422", "Joshna Isaro", 92],
  ["Year 6B", "AMISSTD00423", "Janel Samuel", 85],
  ["Year 6B", "AMISSTD00424", "Lucas Masai", 75],
  ["Year 6B", "AMISSTD00426", "Melinda Kavishe", 88],
  ["Year 6B", "AMISSTD00427", "Nathan Kasakala", 100],
  ["Year 6B", "AMISSTD00428", "Ryan Rocky", 60],
  ["Year 6B", "AMISSTD00429", "Terrence Anthony", 60],
  ["Year 6B", "AMISSTD00430", "Vaileth Egno", 75],
  ["Year 6B", "AMISSTD00432", "Noor Ibrahim", 65],
  ["Year 6B", "AMISSTD00433", "Julian Dismas Mariki", 75],
  ["Year 6B", "AMISSTD00447", "Bryson Kileo", 68],
  ["Year 6B", "AMISSTD00448", "Gian Greyson", 52],
  ["Year 6B", "AMISSTD00449", "Michelle Basar", 88],
  ["Year 6B", "AMISSTD00450", "Samuli Rashid", 30],
  ["Year 6B", "AMISSTD00451", "Lotus Carlos", 85]
];

/** Lenana's details, used only if her row cannot be found in a Students_backup tab. */
var MC_LENANA = {
  admissionNo: 'AMISSTD00437', first: 'LENANA VUKASHIN', last: 'SUMARI', dob: '8/1/2018', gender: 'MALE',
  nationality: 'TANZANIAN', email: 'NATASHA.VUCKOVIC@GMAIL.COM', phone: '765628272', className: 'Year 4A'
};


// ═══════════════════════════════════════════════════════════
//  PUBLIC ENTRY POINTS
// ═══════════════════════════════════════════════════════════

function previewComputing() {
  mcRequireAdmin_();
  var plan = mcBuildPlan_();
  mcWriteReviewTab_(plan);
  mcLogPlan_(plan);
  Logger.log('PREVIEW ONLY. Nothing was added. Open the tab "' + MC_CFG.REVIEW_TAB + '" in the backend sheet.');
  Logger.log('If it looks right, run importComputing().');
}

function importComputing() {
  var actor = mcRequireAdmin_();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('The gradebook is busy. Try again in a minute.');
  try {
    var plan = mcBuildPlan_();
    mcLogPlan_(plan);
    if (plan.blockers.length) {
      mcWriteReviewTab_(plan);
      throw new Error('Stopped, nothing was added: ' + plan.blockers.join(' | '));
    }
    var toAdd = plan.rows.filter(function (r) { return r.action === 'ADD'; });
    if (!toAdd.length) {
      mcWriteReviewTab_(plan);
      Logger.log('Nothing to add.');
      return;
    }

    var ss = getBackendSheet_();
    var sh = getTab_(TAB.SCORES_NUMERIC);
    var C = COL.SCORES_NUMERIC;

    var backupName = mcBackup_(ss, sh, 'Scores_Numeric_backup_');

    var now = new Date();
    var rows = toAdd.map(function (r) {
      var row = [];
      for (var c = 0; c < C.LENGTH; c++) row.push('');
      row[C.ADMISSION_NO] = r.adm;
      row[C.CLASS_NAME] = r.cls;
      row[C.SUBJECT_NAME] = MC_CFG.SUBJECT;
      row[C.ACADEMIC_YEAR] = plan.year;
      row[C.TERM] = plan.term;
      row[C.ASSESSMENT_TYPE] = MC_CFG.ASSESSMENT;
      row[C.SCORE] = r.score;
      row[C.ENTERED_BY] = r.enteredBy;
      row[C.ENTERED_AT] = now;
      return row;
    });
    var start = sh.getLastRow() + 1;
    sh.getRange(start, 1, rows.length, C.LENGTH).setValues(rows);
    SpreadsheetApp.flush();

    // check what was written
    var back = sh.getRange(start, 1, rows.length, C.LENGTH).getValues();
    var okAll = back.every(function (b, i) {
      return String(b[C.ADMISSION_NO]).trim() === toAdd[i].adm && Number(b[C.SCORE]) === toAdd[i].score &&
             String(b[C.SUBJECT_NAME]).trim() === MC_CFG.SUBJECT && String(b[C.ASSESSMENT_TYPE]).trim() === MC_CFG.ASSESSMENT;
    });

    var prev = mcReadLastImport_();
    var keys = (prev ? prev.keys : []).concat(toAdd.map(function (r) { return [r.adm, r.score]; }));
    PropertiesService.getScriptProperties().setProperty('MC_LAST_IMPORT',
      JSON.stringify({ at: now.toISOString(), by: actor, backup: backupName, year: plan.year, term: plan.term, keys: keys }));
    toAdd.forEach(function (r) { r.done = true; });
    try { logAudit_(actor, 'MIGRATE_COMPUTING', 'Added ' + toAdd.length + ' Computing ' + MC_CFG.ASSESSMENT + ' marks (backup ' + backupName + ')'); } catch (e) {}
    try { invalidateAdminDashboardCache_(); } catch (e) {}

    mcWriteReviewTab_(plan);
    Logger.log('DONE. Added ' + toAdd.length + ' marks to Scores_Numeric. Written-back check: ' + (okAll ? 'OK' : 'MISMATCH, look at the Scores_Numeric tab'));
    Logger.log('Backup tab: ' + backupName + '. To take this import back run undoImportComputing().');
  } finally {
    lock.releaseLock();
  }
}

function undoImportComputing() {
  var actor = mcRequireAdmin_();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('The gradebook is busy. Try again in a minute.');
  try {
    var info = mcReadLastImport_();
    if (!info) throw new Error('There is no saved import to undo.');
    var ss = getBackendSheet_();
    var sh = getTab_(TAB.SCORES_NUMERIC);
    var C = COL.SCORES_NUMERIC;
    var want = {};
    var clsOf = {};
    MC_MARKS.forEach(function (m) { clsOf[m[1]] = m[0]; });
    info.keys.forEach(function (k) { want[k[0]] = { score: k[1], by: MC_CFG.ENTERED_BY[clsOf[k[0]]] || '' }; });
    var backupName = mcBackup_(ss, sh, 'Scores_Numeric_backup_');

    var last = sh.getLastRow();
    var vals = last > 1 ? sh.getRange(2, 1, last - 1, C.LENGTH).getValues() : [];
    var removed = 0, kept = [];
    for (var i = vals.length - 1; i >= 0; i--) {
      var v = vals[i];
      var adm = String(v[C.ADMISSION_NO]).trim();
      if (!want[adm]) continue;
      if (String(v[C.SUBJECT_NAME]).trim() !== MC_CFG.SUBJECT || String(v[C.ASSESSMENT_TYPE]).trim() !== MC_CFG.ASSESSMENT) continue;
      if (String(v[C.ACADEMIC_YEAR]).trim() !== info.year || String(v[C.TERM]).trim() !== info.term) continue;
      if (Number(v[C.SCORE]) !== want[adm].score || String(v[C.ENTERED_BY]).trim() !== want[adm].by) { kept.push(adm); continue; }
      sh.deleteRow(i + 2);
      removed++;
    }
    PropertiesService.getScriptProperties().deleteProperty('MC_LAST_IMPORT');
    try { logAudit_(actor, 'UNDO_MIGRATE_COMPUTING', 'Removed ' + removed + ' Computing marks (backup ' + backupName + ')'); } catch (e) {}
    try { invalidateAdminDashboardCache_(); } catch (e) {}
    Logger.log('Removed ' + removed + ' marks. Backup tab: ' + backupName + '.');
    if (kept.length) Logger.log('KEPT because a teacher changed them after the import (' + kept.length + '): ' + kept.join(', '));
  } finally {
    lock.releaseLock();
  }
}

/** Puts Lenana Vukashin Sumari back into the Students tab as Year 4A (same admission number). */
function restoreLenana4A() {
  var actor = mcRequireAdmin_();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('The gradebook is busy. Try again in a minute.');
  try {
    var ss = getBackendSheet_();
    var sh = getTab_(TAB.STUDENTS);
    var H = mcStudentHeaders_(sh);
    var L = MC_LENANA;
    if (!lookupClass_(L.className)) throw new Error('The class "' + L.className + '" is not in the Classes tab.');

    var last = sh.getLastRow();
    var vals = last > 1 ? sh.getRange(2, 1, last - 1, sh.getLastColumn()).getValues() : [];
    var lenKey = mcNameKey_(L.first, L.last);
    for (var i = 0; i < vals.length; i++) {
      var adm = String(vals[i][H.AdmissionNo]).trim();
      if (adm === L.admissionNo) { Logger.log(L.admissionNo + ' is already in the Students tab. Nothing to do.'); return; }
      if (mcNameKey_(vals[i][H.FirstName], vals[i][H.LastName]) === lenKey) {
        throw new Error('A student named ' + L.first + ' ' + L.last + ' already exists as ' + adm + '. Stopped so she is not added twice.');
      }
    }

    // take her details from the newest backup that still has her, else from MC_LENANA
    var src = null, srcName = '';
    var backups = ss.getSheets().filter(function (s) { return /^Students_backup_/.test(s.getName()); })
      .sort(function (a, b) { return a.getName() < b.getName() ? 1 : -1; });
    for (var b = 0; b < backups.length && !src; b++) {
      var bs = backups[b];
      if (bs.getLastRow() < 2) continue;
      var bh = mcStudentHeaders_(bs);
      var bv = bs.getRange(2, 1, bs.getLastRow() - 1, bs.getLastColumn()).getValues();
      for (var r = 0; r < bv.length; r++) {
        if (String(bv[r][bh.AdmissionNo]).trim() === L.admissionNo) {
          src = {
            first: String(bv[r][bh.FirstName]).trim(), last: String(bv[r][bh.LastName]).trim(),
            dob: mcDobText_(bv[r][bh.DOB]), gender: String(bv[r][bh.Gender]).trim(),
            nationality: String(bv[r][bh.Nationality]).trim(), email: String(bv[r][bh.ParentEmail]).trim(),
            phone: bh.ParentPhone !== undefined ? String(bv[r][bh.ParentPhone]).trim() : ''
          };
          srcName = bs.getName();
          break;
        }
      }
    }
    if (!src) { src = { first: L.first, last: L.last, dob: L.dob, gender: L.gender, nationality: L.nationality, email: L.email, phone: L.phone }; srcName = '(built-in details)'; }

    var backupName = mcBackup_(ss, sh, 'Students_backup_');
    var width = sh.getLastColumn();
    var row = [];
    for (var c = 0; c < width; c++) row.push('');
    row[H.AdmissionNo] = L.admissionNo;
    row[H.FirstName] = src.first; row[H.LastName] = src.last; row[H.DOB] = src.dob;
    row[H.Gender] = src.gender; row[H.Nationality] = src.nationality; row[H.ParentEmail] = src.email;
    if (H.ParentPhone !== undefined) row[H.ParentPhone] = src.phone;
    row[H.CurrentClass] = L.className;
    row[H.Track] = (lookupClass_(L.className) || {}).track || 'Numeric';
    row[H.Status] = 'Active';
    var start = sh.getLastRow() + 1;
    sh.getRange(start, H.DOB + 1, 1, 1).setNumberFormat('@');
    if (H.ParentPhone !== undefined) sh.getRange(start, H.ParentPhone + 1, 1, 1).setNumberFormat('@');
    sh.getRange(start, 1, 1, width).setValues([row]);
    SpreadsheetApp.flush();
    try { _classDataCache = null; } catch (e) {}
    try { logAudit_(actor, 'RESTORE_STUDENT', L.admissionNo + ' — ' + src.first + ' ' + src.last + ' → ' + L.className + ' (details from ' + srcName + ', backup ' + backupName + ')'); } catch (e) {}
    try { invalidateAdminDashboardCache_(); } catch (e) {}
    Logger.log('Restored ' + L.admissionNo + ' ' + src.first + ' ' + src.last + ' to ' + L.className + '. Details came from ' + srcName + '. Backup tab: ' + backupName + '.');
    Logger.log('Her Mathematics and Global Perspectives marks are attached to this number, so they show again.');
  } finally {
    lock.releaseLock();
  }
}


// ═══════════════════════════════════════════════════════════
//  THE PLAN (reads, checks, decides. Writes nothing)
// ═══════════════════════════════════════════════════════════

function mcBuildPlan_() {
  var blockers = [], warnings = [];
  var year = getCurrentAcademicYear_();
  var term = getCurrentTerm_();
  if (!year) blockers.push('AcademicYear is empty in the Config tab.');

  // the subject must exist
  var subjOk = false;
  readTabData_(TAB.SUBJECTS).data.forEach(function (r) { if (String(r[COL.SUBJECTS.SUBJECT_NAME]).trim() === MC_CFG.SUBJECT) subjOk = true; });
  if (!subjOk) blockers.push('The subject "' + MC_CFG.SUBJECT + '" is not in the Subjects tab.');

  // internal consistency of the list above
  var seenAdm = {};
  MC_MARKS.forEach(function (m) {
    if (seenAdm[m[1]]) blockers.push('Admission number ' + m[1] + ' is listed twice in MC_MARKS.');
    seenAdm[m[1]] = true;
    if (m[3] !== null && !(typeof m[3] === 'number' && m[3] >= 0 && m[3] <= 100 && Math.round(m[3]) === m[3])) blockers.push(m[1] + ': mark "' + m[3] + '" is not a whole number from 0 to 100.');
    if (!MC_CFG.ENTERED_BY[m[0]]) blockers.push('No EnteredBy set for ' + m[0] + '.');
  });

  // teachers: warn (not block) if not active staff or not assigned to Computing for that class
  var assigned = {};
  readTabData_(TAB.STAFF_SUBJECTS).data.forEach(function (r) {
    assigned[String(r[COL.STAFF_SUBJECTS.TEACHER_EMAIL]).toLowerCase().trim() + '|' + String(r[COL.STAFF_SUBJECTS.SUBJECT_NAME]).trim() + '|' + String(r[COL.STAFF_SUBJECTS.CLASS_NAME]).trim()] = true;
  });
  Object.keys(MC_CFG.ENTERED_BY).forEach(function (cls) {
    var email = MC_CFG.ENTERED_BY[cls];
    var st = lookupStaff_(email);
    if (!st || !st.active) warnings.push(email + ' is not an active member of the Staff tab (' + cls + ').');
    if (!assigned[email.toLowerCase() + '|' + MC_CFG.SUBJECT + '|' + cls]) warnings.push(email + ' is not assigned to ' + MC_CFG.SUBJECT + ' for ' + cls + ' in Staff_Subjects.');
  });

  // students now
  var stuData = readTabData_(TAB.STUDENTS).data;
  var SC = COL.STUDENTS;
  var students = {};
  stuData.forEach(function (r) {
    var adm = String(r[SC.ADMISSION_NO]).trim();
    if (!adm) return;
    students[adm] = { adm: adm, first: String(r[SC.FIRST_NAME]).trim(), last: String(r[SC.LAST_NAME]).trim(),
                      cls: String(r[SC.CURRENT_CLASS]).trim(), status: String(r[SC.STATUS]).trim() || 'Active' };
  });

  // existing Computing marks in the same year/term/assessment
  var existing = {};
  var NC = COL.SCORES_NUMERIC;
  readTabData_(TAB.SCORES_NUMERIC).data.forEach(function (r) {
    if (String(r[NC.SUBJECT_NAME]).trim() === MC_CFG.SUBJECT && String(r[NC.ASSESSMENT_TYPE]).trim() === MC_CFG.ASSESSMENT &&
        String(r[NC.ACADEMIC_YEAR]).trim() === year && String(r[NC.TERM]).trim() === term) {
      existing[String(r[NC.ADMISSION_NO]).trim()] = Number(r[NC.SCORE]);
    }
  });

  var rows = [];
  MC_MARKS.forEach(function (m) {
    var cls = m[0], adm = m[1], expName = m[2], score = m[3];
    var rec = { cls: cls, adm: adm, expName: expName, score: score, enteredBy: MC_CFG.ENTERED_BY[cls], action: '', reason: '', liveName: '', liveClass: '' };
    var s = students[adm];
    if (!s) {
      rec.action = 'NOT_FOUND';
      rec.reason = 'not in the Students tab' + (adm === MC_LENANA.admissionNo ? ': run restoreLenana4A() first, then run this again' : '');
    } else {
      rec.liveName = (s.first + ' ' + s.last).trim(); rec.liveClass = s.cls;
      var common = mcTokens_(expName).filter(function (t) { return mcTokens_(rec.liveName).indexOf(t) !== -1; }).length;
      if (s.cls !== cls) { rec.action = 'SKIP_CLASS'; rec.reason = 'is now in ' + s.cls + ', not ' + cls; }
      else if (s.status === 'Inactive') { rec.action = 'SKIP_INACTIVE'; rec.reason = 'student is Inactive'; }
      else if (common === 0) { rec.action = 'SKIP_NAME'; rec.reason = 'name in the system is "' + rec.liveName + '", nothing like "' + expName + '": safety stop'; }
      else if (score === null) { rec.action = 'HOLD'; rec.reason = 'no mark chosen yet: put the right number in MC_MARKS'; }
      else if (existing[adm] !== undefined && existing[adm] === score) { rec.action = 'SKIP_SAME'; rec.reason = 'already has this mark (' + score + ')'; }
      else if (existing[adm] !== undefined && !MC_CFG.OVERWRITE_EXISTING) { rec.action = 'SKIP_EXISTS'; rec.reason = 'already has a Computing ' + MC_CFG.ASSESSMENT + ' mark of ' + existing[adm] + '; the list says ' + score + '. Not changed.'; }
      else { rec.action = 'ADD'; rec.reason = 'new mark'; }
    }
    rows.push(rec);
  });

  // active students in these classes that have no mark at all
  var listed = {};
  MC_MARKS.forEach(function (m) { listed[m[1]] = true; });
  var classes = Object.keys(MC_CFG.ENTERED_BY);
  var missing = [];
  Object.keys(students).sort().forEach(function (adm) {
    var s = students[adm];
    if (classes.indexOf(s.cls) === -1 || s.status === 'Inactive' || listed[adm] || existing[adm] !== undefined) return;
    missing.push({ cls: s.cls, adm: adm, name: (s.first + ' ' + s.last).trim() });
  });
  missing.sort(function (a, b) { return a.cls < b.cls ? -1 : a.cls > b.cls ? 1 : a.adm < b.adm ? -1 : 1; });

  return { rows: rows, missing: missing, blockers: blockers, warnings: warnings, year: year, term: term };
}


// ═══════════════════════════════════════════════════════════
//  REPORTING
// ═══════════════════════════════════════════════════════════

function mcLogPlan_(plan) {
  var n = {};
  plan.rows.forEach(function (r) { n[r.action] = (n[r.action] || 0) + 1; });
  Logger.log(MC_CFG.SUBJECT + ' ' + MC_CFG.ASSESSMENT + ', ' + plan.year + ' ' + plan.term + ': ' + plan.rows.length + ' marks in the list');
  Logger.log('  ' + Object.keys(n).sort().map(function (k) { return k + ' ' + n[k]; }).join('   '));
  plan.rows.forEach(function (r) { if (r.action !== 'ADD' && !(r.done)) Logger.log('  [' + r.action + '] ' + r.cls + ' ' + r.adm + ' ' + r.expName + ': ' + r.reason); });
  Logger.log('  Students with NO mark (' + plan.missing.length + '): ' + plan.missing.map(function (m) { return m.cls + ' ' + m.name; }).join('; '));
  plan.warnings.forEach(function (w) { Logger.log('  WARNING: ' + w); });
  plan.blockers.forEach(function (b) { Logger.log('  BLOCKER: ' + b); });
}

function mcWriteReviewTab_(plan) {
  var ss = getBackendSheet_();
  var sh = ss.getSheetByName(MC_CFG.REVIEW_TAB) || ss.insertSheet(MC_CFG.REVIEW_TAB);
  sh.clear();
  var head = ['Action', 'Class', 'AdmissionNo', 'Name in the system', 'Mark (%)', 'Saved under', 'Note'];
  var out = [head];
  plan.rows.forEach(function (r) {
    out.push([r.done ? 'ADDED' : r.action, r.cls, r.adm, r.liveName || r.expName, r.score === null ? '' : r.score, r.enteredBy, r.reason]);
  });
  plan.missing.forEach(function (m) { out.push(['NO_MARK', m.cls, m.adm, m.name, '', '', 'this student has no Computing mark on the list']); });
  plan.warnings.forEach(function (w) { out.push(['WARNING', '', '', '', '', '', w]); });
  plan.blockers.forEach(function (b) { out.push(['BLOCKER', '', '', '', '', '', b]); });
  sh.getRange(1, 1, out.length, head.length).setNumberFormat('@');
  sh.getRange(1, 1, out.length, head.length).setValues(out);
  try { sh.getRange(1, 1, 1, head.length).setFontWeight('bold'); sh.setFrozenRows(1); } catch (e) {}
}


// ═══════════════════════════════════════════════════════════
//  HELPERS
// ═══════════════════════════════════════════════════════════

function mcRequireAdmin_() {
  var email = '';
  try { email = Session.getActiveUser().getEmail(); } catch (e) {}
  if (!email) { try { email = Session.getEffectiveUser().getEmail(); } catch (e) {} }
  var staff = lookupStaff_(email);
  if (!staff || !staff.active || !staff.isAdmin) throw new Error('This tool is for administrators only.');
  return email;
}

function mcReadLastImport_() {
  var raw = PropertiesService.getScriptProperties().getProperty('MC_LAST_IMPORT');
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
}

function mcBackup_(ss, sh, prefix) {
  var name = prefix + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd_HHmmss');
  var copy = sh.copyTo(ss);
  copy.setName(name);
  return name;
}

function mcStudentHeaders_(sh) {
  var hd = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (x) { return String(x).trim(); });
  var H = {};
  ['AdmissionNo', 'FirstName', 'LastName', 'DOB', 'Gender', 'Nationality', 'ParentEmail', 'ParentPhone', 'CurrentClass', 'Track', 'Status']
    .forEach(function (name) { var ix = hd.indexOf(name); if (ix !== -1) H[name] = ix; });
  ['AdmissionNo', 'FirstName', 'LastName', 'DOB', 'Gender', 'Nationality', 'ParentEmail', 'CurrentClass', 'Track', 'Status'].forEach(function (name) {
    if (H[name] === undefined) throw new Error('Tab "' + sh.getName() + '" is missing the column "' + name + '".');
  });
  return H;
}

function mcTokens_(s) {
  return String(s).toUpperCase().replace(/['’`]/g, '').replace(/[^A-Z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
}

function mcNameKey_(first, last) {
  return mcTokens_(String(first) + ' ' + String(last)).sort().join(' ');
}

/** A DOB cell (Date, "2018-01-08", "8/1/2018") -> "d/m/yyyy" text, the format the Students tab uses. */
function mcDobText_(v) {
  if (v === null || v === undefined || v === '') return '';
  if (Object.prototype.toString.call(v) === '[object Date]') {
    return isNaN(v.getTime()) ? '' : v.getDate() + '/' + (v.getMonth() + 1) + '/' + v.getFullYear();
  }
  var s = String(v).trim();
  var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return parseInt(m[3], 10) + '/' + parseInt(m[2], 10) + '/' + m[1];
  return s;
}