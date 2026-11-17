/**
 * ============================================================
 * ONE-TIME FIX: Fill empty ParentEmail for Year 6A
 * ============================================================
 * Source: last year's gradebook (Year 6A list).
 * Only fills cells that are EMPTY. Never overwrites an existing email.
 * Run dryRunFillYear6AParentEmails() first to preview, then
 * fillYear6AParentEmails() to apply.
 * ============================================================
 */

var YEAR6A_EMAILS_ = {
  'AMISSTD00384': 'patrickngalaole@gmail.com',   // NESIA PATRICK
  'AMISSTD00385': 'simonkaaya9@gmail.com',       // VANESSA ROBERT
  'AMISSTD00386': 'parminderlall25@gmail.com',   // IRIS MUSA
  'AMISSTD00389': 'lillianadamson@gmail.com',    // YUANNAH YONAH
  'AMISSTD00390': 'stanslausm@grumetifund.org',  // BRINA STANSLAUS
  'AMISSTD00391': 'simonkaaya9@gmail.com',       // JESCA MAYUNGA
  'AMISSTD00392': 'meshilieck@gmail.com',        // ESMERALDA MEYASI
  'AMISSTD00393': 'maryamkelvino26@gmail.com',   // CHARLOTTE KELVIN
  'AMISSTD00394': 'gladnessmwanga@gmail.com',    // ELIORA TIMOTHY
  'AMISSTD00396': 'veronicammosha@gmail.com',    // EDRICK MATHENGE
  'AMISSTD00397': 'wlkurambe@yahoo.com',         // LENGAI WILSON
  'AMISSTD00398': 'mkunguaden@gmail.com',        // BRIAN ADEN
  'AMISSTD00399': 'simonkaaya9@gmail.com',       // DALTON NKIRA
  'AMISSTD00400': 'doralex16@gmail.com',         // AIJAZ YUNUS
  'AMISSTD00401': 'laenaclicyacruz@gmail.com',   // GABRIEL CRUZ
  'AMISSTD00402': 'wildmaige@gmail.com',         // MELVIN MAIGE
  'AMISSTD00403': 'jane.ploechl@gmail.com',      // LUCA JULIUS
  'AMISSTD00404': 'vrminja@gmail.com',           // COLTON MUCHIRI
  'AMISSTD00405': 'niloferpalekar@gmail.com',    // AATIF MATIN
  'AMISSTD00406': 'saimarizwan203@gmail.com',    // ZIAD RIZWAN
  'AMISSTD00436': 'kaiozana07@gmail.com',        // MALAKAI ARMSTRONG
  'AMISSTD00407': 'hosianedward00@gmail.com',    // HARRISON EDWARD
  'AMISSTD00409': 'angelmkindi@gmail.com'        // JOAN FERDINAND
};

function dryRunFillYear6AParentEmails() {
  return fillYear6AParentEmails_(true);
}

function fillYear6AParentEmails() {
  return fillYear6AParentEmails_(false);
}

function fillYear6AParentEmails_(dryRun) {
  var email = Session.getActiveUser().getEmail();
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var ss = getBackendSheet_();
    var sh = ss.getSheetByName('Students');
    var data = sh.getDataRange().getValues();
    var headers = data[0];
    var cAdm = headers.indexOf('AdmissionNo');
    var cMail = headers.indexOf('ParentEmail');
    if (cAdm === -1 || cMail === -1) throw new Error('AdmissionNo or ParentEmail column not found.');

    var filled = [], skippedHasEmail = [], notFound = Object.keys(YEAR6A_EMAILS_);
    for (var i = 1; i < data.length; i++) {
      var adm = String(data[i][cAdm]).trim();
      if (!YEAR6A_EMAILS_.hasOwnProperty(adm)) continue;
      notFound.splice(notFound.indexOf(adm), 1);
      var current = String(data[i][cMail] || '').trim();
      if (current) { skippedHasEmail.push(adm + ' (kept ' + current + ')'); continue; }
      if (!dryRun) sh.getRange(i + 1, cMail + 1).setValue(YEAR6A_EMAILS_[adm]);
      filled.push(adm);
    }
    if (!dryRun && filled.length) {
      logAudit_(email, 'FILL_YEAR6A_PARENT_EMAIL', filled.length + ' empty ParentEmail cells filled for Year 6A');
    }
    var msg = (dryRun ? 'DRY RUN. Would fill ' : 'Filled ') + filled.length +
      '. Skipped (already had email): ' + skippedHasEmail.length +
      '. Not found in sheet: ' + notFound.length;
    Logger.log(msg);
    if (skippedHasEmail.length) Logger.log('Skipped: ' + skippedHasEmail.join('; '));
    if (notFound.length) Logger.log('Not found: ' + notFound.join(', '));
    return msg;
  } finally {
    lock.releaseLock();
  }
}
