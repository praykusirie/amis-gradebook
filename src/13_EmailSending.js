/**
 * ============================================================
 * 13_EmailSending.js  —  safe report-card sending
 * ============================================================
 * Replaces the old sendSingleApprovedReportCard / sendTestReportCardEmail
 * that lived in reportcards.js.
 *
 * Rules enforced on the SERVER (not just on the page):
 *   - Admin only (sending, readiness, test send, teacher notices)
 *   - Only rows with Status = Approved for the CURRENT year and term
 *   - One script lock for the whole batch, so no two sends overlap
 *   - A student already sent is never sent again
 *   - Every attempt (sent or failed) is written to the Send_Log tab
 *   - Mail goes out from the account of the admin who clicks Send
 *
 * One-time setup (run from the editor, in this order):
 *   1. previewReportsQueueMigration()   (changes nothing)
 *   2. migrateReportsQueue()            (backup, header row, remove duplicates)
 * ============================================================
 */

var SEND_LOG_TAB      = 'Send_Log';
var SEND_LOG_HEADERS  = ['Timestamp', 'SentBy', 'AcademicYear', 'Term', 'AdmissionNo', 'StudentName', 'To', 'Result', 'Detail'];
var QUEUE_HEADERS     = ['AdmissionNo', 'AcademicYear', 'Term', 'Status', 'GeneratedBy', 'GeneratedAt', 'PdfFileUrl', 'ApprovedBy', 'ApprovedAt', 'SentAt'];
var SEND_BATCH_MAX    = 25;                 // students per call from the page
var SEND_TIME_BUDGET_MS = 4 * 60 * 1000;    // stop cleanly before Google's 6 minute limit
var SCHOOL_NAME_FOR_MAIL = 'Arusha Meru International School';

var KNOWN_DOMAIN_TYPOS_ = {
  'gmal.com': 'gmail.com', 'gmial.com': 'gmail.com', 'gmail.co': 'gmail.com', 'gmail.con': 'gmail.com',
  'gamil.com': 'gmail.com', 'gnail.com': 'gmail.com', 'gmail.cm': 'gmail.com', 'gmil.com': 'gmail.com',
  'gmaill.com': 'gmail.com', 'gmail.comm': 'gmail.com', 'yaho.com': 'yahoo.com', 'yahooo.com': 'yahoo.com',
  'yahoo.con': 'yahoo.com', 'hotmal.com': 'hotmail.com', 'hotmail.con': 'hotmail.com',
  'outlook.con': 'outlook.com', 'icloud.con': 'icloud.com'
};


// ═══════════════════════════════════════════════════════════
//  EMAIL VALIDATION  (stricter than isValidEmail_)
// ═══════════════════════════════════════════════════════════

/**
 * Returns '' when the address looks sendable, otherwise a short reason a teacher can act on.
 */
function getEmailProblem_(raw) {
  var e = String(raw === null || raw === undefined ? '' : raw).trim();
  if (!e) return 'No email';
  if (/[\s,;]/.test(e)) return 'More than one address, or a space or comma in it';
  var at = e.split('@');
  if (at.length !== 2) return 'Must have exactly one @';
  var local = at[0], domain = at[1].toLowerCase();
  if (!local) return 'Nothing before the @';
  if (!domain) return 'Nothing after the @';
  if (/\.\./.test(e)) return 'Two dots in a row';
  if (local.charAt(0) === '.' || local.charAt(local.length - 1) === '.') return 'Dot at the start or end of the name part';
  if (!/^[A-Za-z0-9._%+'\-]+$/.test(local)) return 'Unusual character before the @';
  if (domain.indexOf('.') === -1) return 'Domain has no dot (for example missing .com)';
  if (domain.charAt(0) === '.' || domain.charAt(domain.length - 1) === '.') return 'Dot at the start or end of the domain';
  if (!/^[a-z0-9.\-]+$/.test(domain)) return 'Unusual character in the domain';
  var tld = domain.split('.').pop();
  if (!/^[a-z]{2,}$/.test(tld)) return 'Ending of the domain is not valid';
  if (KNOWN_DOMAIN_TYPOS_[domain]) return 'Domain looks misspelled (did you mean ' + KNOWN_DOMAIN_TYPOS_[domain] + '?)';
  return '';
}


// ═══════════════════════════════════════════════════════════
//  REPORTS_QUEUE  —  header row guarantee and replace-not-append
// ═══════════════════════════════════════════════════════════

function ensureQueueHeader_(sh) {
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, QUEUE_HEADERS.length).setValues([QUEUE_HEADERS]).setFontWeight('bold');
    return;
  }
  var a1 = String(sh.getRange(1, 1).getValue()).trim();
  if (a1 !== 'AdmissionNo') {
    sh.insertRowBefore(1);
    sh.getRange(1, 1, 1, QUEUE_HEADERS.length).setValues([QUEUE_HEADERS]).setFontWeight('bold');
  }
}

/**
 * Writes queue rows from generation. A regenerated report REPLACES the earlier row for the
 * same student / year / term and goes back to "Pending Review" (it must be approved again).
 */
function upsertQueueRows_(rows) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = getTab_(TAB.REPORTS_QUEUE);
    ensureQueueHeader_(sh);
    var C = COL.REPORTS_QUEUE;
    var existing = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, C.LENGTH).getValues() : [];
    var rowOf = {};
    for (var i = 0; i < existing.length; i++) {
      var k = String(existing[i][C.ADMISSION_NO]).trim() + '|' + String(existing[i][C.ACADEMIC_YEAR]).trim() + '|' + String(existing[i][C.TERM]).trim();
      rowOf[k] = i + 2;
    }
    var appends = [];
    rows.forEach(function (r) {
      var key = String(r[C.ADMISSION_NO]).trim() + '|' + String(r[C.ACADEMIC_YEAR]).trim() + '|' + String(r[C.TERM]).trim();
      if (rowOf[key]) sh.getRange(rowOf[key], 1, 1, C.LENGTH).setValues([r]);
      else appends.push(r);
    });
    if (appends.length) sh.getRange(sh.getLastRow() + 1, 1, appends.length, C.LENGTH).setValues(appends);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
}

/** Dry run: shows what migrateReportsQueue() would do. Changes nothing. */
function previewReportsQueueMigration() { return reportsQueueMigration_(true); }

/** One-time: backup tab, add header row, remove duplicate rows (keeps the newest per student/year/term). */
function migrateReportsQueue() { return reportsQueueMigration_(false); }

function reportsQueueMigration_(dryRun) {
  var staff = requireAdmin_();
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var ss = getBackendSheet_();
    var sh = getTab_(TAB.REPORTS_QUEUE);
    var C = COL.REPORTS_QUEUE;
    var all = sh.getLastRow() > 0 ? sh.getRange(1, 1, sh.getLastRow(), C.LENGTH).getValues() : [];
    var hasHeader = all.length > 0 && String(all[0][0]).trim() === 'AdmissionNo';
    var data = (hasHeader ? all.slice(1) : all).filter(function (r) { return String(r[0]).trim() !== ''; });

    var lastIdx = {};
    data.forEach(function (r, i) {
      lastIdx[String(r[C.ADMISSION_NO]).trim() + '|' + String(r[C.ACADEMIC_YEAR]).trim() + '|' + String(r[C.TERM]).trim()] = i;
    });
    var kept = data.filter(function (r, i) {
      return lastIdx[String(r[C.ADMISSION_NO]).trim() + '|' + String(r[C.ACADEMIC_YEAR]).trim() + '|' + String(r[C.TERM]).trim()] === i;
    });
    var removed = data.length - kept.length;

    var msg = (dryRun ? 'DRY RUN. ' : '') + 'Header row ' + (hasHeader ? 'already there' : 'MISSING (will be added)') +
      '. Report rows: ' + data.length + '. Duplicate rows to remove: ' + removed + '. Rows after: ' + kept.length + '.';
    Logger.log(msg);
    if (dryRun) return msg;

    var stamp = Utilities.formatDate(new Date(), 'Africa/Dar_es_Salaam', 'yyyyMMdd_HHmmss');
    sh.copyTo(ss).setName('Reports_Queue_backup_' + stamp);

    sh.clearContents();
    sh.getRange(1, 1, 1, QUEUE_HEADERS.length).setValues([QUEUE_HEADERS]).setFontWeight('bold');
    if (kept.length) sh.getRange(2, 1, kept.length, C.LENGTH).setValues(kept);
    SpreadsheetApp.flush();
    logAudit_(staff.email, 'MIGRATE_REPORTS_QUEUE', 'header added: ' + (!hasHeader) + ', duplicates removed: ' + removed + ', backup Reports_Queue_backup_' + stamp);
    return msg + ' DONE. Backup tab: Reports_Queue_backup_' + stamp;
  } finally {
    lock.releaseLock();
  }
}


// ═══════════════════════════════════════════════════════════
//  SEND LOG
// ═══════════════════════════════════════════════════════════

function getSendLogTab_() {
  var ss = getBackendSheet_();
  var sh = ss.getSheetByName(SEND_LOG_TAB);
  if (!sh) {
    sh = ss.insertSheet(SEND_LOG_TAB);
    sh.getRange(1, 1, 1, SEND_LOG_HEADERS.length).setValues([SEND_LOG_HEADERS])
      .setFontWeight('bold').setBackground('#1a73e8').setFontColor('#ffffff');
    sh.setFrozenRows(1);
  }
  return sh;
}

/** Set of AdmissionNo values already recorded as Sent for this year and term. */
function loadSentSet_(year, term) {
  var sh = getSendLogTab_();
  var set = {};
  if (sh.getLastRow() < 2) return set;
  var rows = sh.getRange(2, 1, sh.getLastRow() - 1, SEND_LOG_HEADERS.length).getValues();
  rows.forEach(function (r) {
    if (String(r[2]).trim() === year && String(r[3]).trim() === term && String(r[7]).trim() === 'Sent') {
      var t = r[0] instanceof Date ? r[0].getTime() : 0;
      var k = String(r[4]).trim();
      if (!set[k] || t > set[k]) set[k] = t || 1;   // latest time this student was emailed
    }
  });
  return set;
}


// ═══════════════════════════════════════════════════════════
//  READINESS  (what can and cannot be emailed)
// ═══════════════════════════════════════════════════════════

/**
 * Admin only. For the current year/term: how many Approved reports can be sent right now,
 * and the students who cannot (no or bad parent email), plus the remaining mail quota.
 */
function getSendReadiness() {
  requireAdmin_();
  var year = getCurrentAcademicYear_();
  var term = getCurrentTerm_();
  var C = COL.REPORTS_QUEUE, SC = COL.STUDENTS;

  var stu = {};
  readTabData_(TAB.STUDENTS).data.forEach(function (r) {
    stu[String(r[SC.ADMISSION_NO]).trim()] = {
      name: String(r[SC.FIRST_NAME]).trim() + ' ' + String(r[SC.LAST_NAME]).trim(),
      className: String(r[SC.CURRENT_CLASS]).trim(),
      email: String(r[SC.PARENT_EMAIL] || '').trim(),
      cc: String(r[SC.PARENT2_EMAIL] || '').trim()
    };
  });

  var sentSet = loadSentSet_(year, term);
  var heldSet = getHeldSet_();
  var ready = 0, alreadySent = 0, onHold = 0, blocked = [], ccAdms = [], ccProblems = [];
  readTabData_(TAB.REPORTS_QUEUE).data.forEach(function (r) {
    if (String(r[C.ACADEMIC_YEAR]).trim() !== year || String(r[C.TERM]).trim() !== term) return;
    var status = String(r[C.STATUS]).trim();
    if (status !== 'Approved') return;
    var adm = String(r[C.ADMISSION_NO]).trim();
    if (sentSet[adm]) { alreadySent++; return; }
    if (heldSet[adm]) { onHold++; return; }
    var s = stu[adm] || { name: '(unknown)', className: '(unknown)', email: '' };
    var problem = getEmailProblem_(s.email);
    if (problem) { blocked.push({ admissionNo: adm, studentName: s.name, className: s.className, email: s.email, problem: problem }); return; }
    ready++;
    if (s.cc) {
      var ccp = getEmailProblem_(s.cc);
      if (ccp) ccProblems.push({ admissionNo: adm, studentName: s.name, className: s.className, email: s.cc, problem: ccp });
      else if (s.cc.toLowerCase() !== s.email.toLowerCase()) ccAdms.push(adm);
    }
  });

  return { year: year, term: term, ready: ready, alreadySent: alreadySent, onHold: onHold, held: Object.keys(heldSet), blocked: blocked,
           ccAdms: ccAdms, ccProblems: ccProblems, quota: MailApp.getRemainingDailyQuota() };
}


// ═══════════════════════════════════════════════════════════
//  SENDING
// ═══════════════════════════════════════════════════════════

/**
 * Admin only. Sends up to SEND_BATCH_MAX approved report cards.
 * Returns { results: [{admissionNo, ok, skipped, to, error, warning}], remainingQuota }.
 * Nothing is thrown for a single student: each one gets its own result.
 */
function sendApprovedBatch(admissionNos) {
  var staff = requireAdmin_();
  var sender = staff.email;
  if (!admissionNos || !admissionNos.length) return { results: [], remainingQuota: MailApp.getRemainingDailyQuota() };
  if (admissionNos.length > SEND_BATCH_MAX) throw new Error('Send at most ' + SEND_BATCH_MAX + ' at a time.');

  var lock = LockService.getScriptLock();
  try { lock.waitLock(30000); }
  catch (e) { throw new Error('Another send is running. Wait a moment and try again.'); }

  try {
    var started = Date.now();
    var year = getCurrentAcademicYear_();
    var term = getCurrentTerm_();
    var C = COL.REPORTS_QUEUE, SC = COL.STUDENTS;

    // read each sheet ONCE for the whole batch
    var q = readTabData_(TAB.REPORTS_QUEUE);
    var queueRows = q.data;
    var rowOf = {};   // admissionNo -> index in queueRows of the current-term row
    for (var i = 0; i < queueRows.length; i++) {
      if (String(queueRows[i][C.ACADEMIC_YEAR]).trim() === year && String(queueRows[i][C.TERM]).trim() === term) {
        rowOf[String(queueRows[i][C.ADMISSION_NO]).trim()] = i;
      }
    }
    var stu = {};
    readTabData_(TAB.STUDENTS).data.forEach(function (r) {
      stu[String(r[SC.ADMISSION_NO]).trim()] = {
        name: String(r[SC.FIRST_NAME]).trim() + ' ' + String(r[SC.LAST_NAME]).trim(),
        email: String(r[SC.PARENT_EMAIL] || '').trim(),
        cc: String(r[SC.PARENT2_EMAIL] || '').trim()   // parent 2, optional
      };
    });
    var sentSet = loadSentSet_(year, term);
    var heldSet = getHeldSet_();
    var quota = MailApp.getRemainingDailyQuota();

    var results = [], logRows = [], changed = false, now = new Date();

    for (var n = 0; n < admissionNos.length; n++) {
      var adm = String(admissionNos[n]).trim();
      var res = { admissionNo: adm, ok: false, skipped: false, held: false, to: '', error: '', warning: '' };
      results.push(res);
      var s = stu[adm];
      var name = s ? s.name : '(unknown)';
      var idx = rowOf[adm];

      if (idx === undefined) { res.error = 'No report in the queue for ' + term + ' ' + year; continue; }
      var row = queueRows[idx];
      var status = String(row[C.STATUS]).trim();

      if (status === 'Sent') { res.skipped = true; res.error = 'Already sent'; continue; }
      if (status !== 'Approved') { res.error = 'Not approved (status: ' + status + ')'; continue; }
      if (heldSet[adm]) { res.held = true; res.error = 'On hold. Release the hold first.'; continue; }

      // Sent earlier but the status was never saved: record it, do NOT email again
      // (a report approved AGAIN after that email, e.g. regenerated or reopened, is a new send)
      var apAt = row[C.APPROVED_AT] instanceof Date ? row[C.APPROVED_AT].getTime() : 0;
      if (sentSet[adm] && sentSet[adm] >= apAt) {
        row[C.STATUS] = 'Sent'; row[C.SENT_AT] = now; changed = true;
        res.skipped = true; res.error = 'Already sent earlier (status repaired)';
        continue;
      }

      if (!s) { res.error = 'Student not found'; logRows.push([now, sender, year, term, adm, name, '', 'Failed', res.error]); continue; }
      var problem = getEmailProblem_(s.email);
      if (problem) { res.error = 'Parent email: ' + problem; logRows.push([now, sender, year, term, adm, name, s.email, 'Failed', res.error]); continue; }
      // Parent 2 (CC): used only when valid and different from parent 1. A bad CC never blocks the send.
      var cc = '';
      if (s.cc) {
        var ccProblem = getEmailProblem_(s.cc);
        if (ccProblem) res.warning = 'Sent to parent 1 only. Parent 2 email "' + s.cc + '": ' + ccProblem;
        else if (s.cc.toLowerCase() !== s.email.toLowerCase()) cc = s.cc;
      }
      var recipients = cc ? 2 : 1;   // the daily limit counts every recipient
      if (quota < recipients) { res.error = 'Daily email limit reached for your account. Continue tomorrow.'; continue; }
      if (Date.now() - started > SEND_TIME_BUDGET_MS) { res.error = 'Time limit reached, send again'; continue; }

      var blob;
      try {
        var url = String(row[C.PDF_FILE_URL]).trim();
        if (!url) throw new Error('No PDF link');
        blob = DriveApp.getFileById(extractFileId_(url)).getBlob();
      } catch (e1) {
        res.error = 'Cannot open the PDF: ' + e1.message;
        logRows.push([now, sender, year, term, adm, name, s.email, 'Failed', res.error]);
        continue;
      }

      var toLog = cc ? s.email + '; cc: ' + cc : s.email;
      try {
        var mail = {
          to: s.email,
          subject: name + ' — ' + term + ' Report Card (' + year + ')',
          body: 'Dear Parent/Guardian,\n\nPlease find attached the ' + term + ' report card for ' + name + '.\n\nKind regards,\n' + SCHOOL_NAME_FOR_MAIL,
          attachments: [blob],
          name: SCHOOL_NAME_FOR_MAIL,
          replyTo: sender
        };
        if (cc) mail.cc = cc;
        MailApp.sendEmail(mail);
      } catch (e2) {
        res.error = 'Email failed: ' + e2.message;
        logRows.push([now, sender, year, term, adm, name, toLog, 'Failed', res.error]);
        continue;
      }

      quota -= recipients;
      res.ok = true; res.to = toLog;
      row[C.STATUS] = 'Sent'; row[C.SENT_AT] = new Date(); changed = true;
      logRows.push([now, sender, year, term, adm, name, toLog, 'Sent', res.warning || '']);
    }

    // 1) the log first (it also protects against a double send if step 2 fails)
    var recordFailed = false;
    try {
      if (logRows.length) {
        var lg = getSendLogTab_();
        lg.getRange(lg.getLastRow() + 1, 1, logRows.length, SEND_LOG_HEADERS.length).setValues(logRows);
      }
    } catch (e3) { recordFailed = true; }

    // 2) one write for the statuses (columns Status..SentAt of the whole queue)
    if (changed) {
      try {
        var block = queueRows.map(function (r) { return r.slice(C.STATUS, C.SENT_AT + 1); });
        q.sheet.getRange(2, C.STATUS + 1, block.length, C.SENT_AT - C.STATUS + 1).setValues(block);
        SpreadsheetApp.flush();
      } catch (e4) { recordFailed = true; }
    }
    if (recordFailed) {
      results.forEach(function (r) { if (r.ok) r.warning = 'Sent, but the sheet could not be updated. Do not send again; tell the administrator.'; });
    }

    var sentN = results.filter(function (r) { return r.ok; }).length;
    var failN = results.filter(function (r) { return !r.ok && !r.skipped && !r.held; }).length;
    logAudit_(sender, 'SEND_REPORT_BATCH', sentN + ' sent, ' + failN + ' failed, ' + (results.length - sentN - failN) + ' skipped');

    return { results: results, remainingQuota: quota };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Admin only. Re-opens a report that was already Sent so it can be sent again
 * (for example the parent email was wrong or changed). Status goes back to Approved.
 */
function reopenReportForResend(admissionNo) {
  var staff = requireAdmin_();
  var adm = String(admissionNo || '').trim();
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var C = COL.REPORTS_QUEUE;
    var year = getCurrentAcademicYear_(), term = getCurrentTerm_();
    var q = readTabData_(TAB.REPORTS_QUEUE);
    for (var i = 0; i < q.data.length; i++) {
      var r = q.data[i];
      if (String(r[C.ADMISSION_NO]).trim() === adm && String(r[C.ACADEMIC_YEAR]).trim() === year && String(r[C.TERM]).trim() === term) {
        if (String(r[C.STATUS]).trim() !== 'Sent') throw new Error('This report is not marked Sent.');
        var row = i + 2;
        q.sheet.getRange(row, C.STATUS + 1).setValue('Approved');
        q.sheet.getRange(row, C.APPROVED_BY + 1, 1, 3).setValues([[staff.email, new Date(), '']]);
        SpreadsheetApp.flush();
        logAudit_(staff.email, 'REOPEN_REPORT_FOR_RESEND', adm + ' ' + term + ' ' + year);
        return { success: true };
      }
    }
    throw new Error('No report found for this student this term.');
  } finally {
    lock.releaseLock();
  }
}

/** Admin only. Corrects a student's parent email (checked with the same rules the sender uses). */
function setParentEmailForReport(admissionNo, newEmail) {
  var staff = requireAdmin_();
  var adm = String(admissionNo || '').trim();
  var e = String(newEmail || '').trim();
  var problem = getEmailProblem_(e);
  if (problem) throw new Error('Not saved: ' + problem);
  var SC = COL.STUDENTS;
  var st = readTabData_(TAB.STUDENTS);
  for (var i = 0; i < st.data.length; i++) {
    if (String(st.data[i][SC.ADMISSION_NO]).trim() === adm) {
      var old = String(st.data[i][SC.PARENT_EMAIL] || '').trim();
      st.sheet.getRange(i + 2, SC.PARENT_EMAIL + 1).setValue(e);
      SpreadsheetApp.flush();
      logAudit_(staff.email, 'EDIT_PARENT_EMAIL', adm + ': ' + old + ' -> ' + e);
      return { success: true, email: e };
    }
  }
  throw new Error('Student not found.');
}

/** Admin only. The parent email currently saved for a student. */
function getParentEmailForReport(admissionNo) {
  requireAdmin_();
  var adm = String(admissionNo || '').trim(), SC = COL.STUDENTS, out = '';
  readTabData_(TAB.STUDENTS).data.forEach(function (r) {
    if (String(r[SC.ADMISSION_NO]).trim() === adm) out = String(r[SC.PARENT_EMAIL] || '').trim();
  });
  return out;
}

/** Admin only. Both parent emails saved for a student: { email, cc }. */
function getParentEmailsForReport(admissionNo) {
  requireAdmin_();
  var adm = String(admissionNo || '').trim(), SC = COL.STUDENTS, out = { email: '', cc: '' };
  readTabData_(TAB.STUDENTS).data.forEach(function (r) {
    if (String(r[SC.ADMISSION_NO]).trim() === adm) {
      out = { email: String(r[SC.PARENT_EMAIL] || '').trim(), cc: String(r[SC.PARENT2_EMAIL] || '').trim() };
    }
  });
  return out;
}

/** Admin only. Saves parent 1 email (To, required) and parent 2 email (CC, blank = none). */
function setParentEmailsForReport(admissionNo, newEmail, newCc) {
  var staff = requireAdmin_();
  var adm = String(admissionNo || '').trim();
  var e = String(newEmail || '').trim();
  var problem = getEmailProblem_(e);
  if (problem) throw new Error('Not saved. Parent 1 email: ' + problem);
  var cc = cleanParent2Email_(newCc);   // throws if invalid
  if (cc && cc.toLowerCase() === e.toLowerCase()) cc = '';
  var SC = COL.STUDENTS;
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var st = readTabData_(TAB.STUDENTS);
    for (var i = 0; i < st.data.length; i++) {
      var r = st.data[i];
      if (String(r[SC.ADMISSION_NO]).trim() !== adm) continue;
      var old = String(r[SC.PARENT_EMAIL] || '').trim();
      var oldCc = String(r[SC.PARENT2_EMAIL] || '').trim();
      st.sheet.getRange(i + 2, SC.PARENT_EMAIL + 1).setValue(e);
      if (cc || oldCc) {
        ensureParent2EmailColumn_();
        st.sheet.getRange(i + 2, SC.PARENT2_EMAIL + 1).setValue(cc);
      }
      SpreadsheetApp.flush();
      logAudit_(staff.email, 'EDIT_PARENT_EMAIL', adm + ': ' + old + (oldCc ? ' (cc ' + oldCc + ')' : '') +
        ' -> ' + e + (cc ? ' (cc ' + cc + ')' : ''));
      return { success: true, email: e, cc: cc };
    }
  } finally {
    lock.releaseLock();
  }
  throw new Error('Student not found.');
}

/** Old single-send entry point, kept so nothing else breaks. */
function sendSingleApprovedReportCard(admissionNo) {
  var r = sendApprovedBatch([admissionNo]).results[0];
  return { success: r.ok, error: r.error, sentTo: r.to };
}

/**
 * Admin only. Sends a student's current report card as a SAMPLE to an address for checking
 * (yourself, or a colleague such as the head teacher).
 * Allowed: your own address, or any address on the school domain.
 * Outside addresses are refused so a child's report cannot be sent out of school by mistake.
 */
var TEST_SEND_DOMAIN_ = '@arushameru.sc.tz';

function sendTestReportCardEmail(admissionNo, testEmail) {
  var staff = requireAdmin_();
  var to = String(testEmail || '').trim();
  var problem = getEmailProblem_(to);
  if (problem) throw new Error('That email address is not valid: ' + problem);
  var lower = to.toLowerCase();
  if (lower !== String(staff.email).toLowerCase().trim() && lower.slice(-TEST_SEND_DOMAIN_.length) !== TEST_SEND_DOMAIN_) {
    throw new Error('Sample emails can only go to your own address or a school address (' + TEST_SEND_DOMAIN_ + ').');
  }
  var year = getCurrentAcademicYear_(), term = getCurrentTerm_();
  var C = COL.REPORTS_QUEUE, url = '';
  readTabData_(TAB.REPORTS_QUEUE).data.forEach(function (r) {
    if (String(r[C.ADMISSION_NO]).trim() === String(admissionNo).trim() &&
        String(r[C.ACADEMIC_YEAR]).trim() === year && String(r[C.TERM]).trim() === term) {
      url = String(r[C.PDF_FILE_URL]).trim();
    }
  });
  if (!url) throw new Error('No report card PDF found for ' + admissionNo + ' in ' + term + ' ' + year);
  var info = holdStudentInfo_(String(admissionNo).trim());
  var blob = DriveApp.getFileById(extractFileId_(url)).getBlob();
  MailApp.sendEmail({
    to: to,
    subject: 'SAMPLE Report Card — ' + info.name + ' (' + term + ' ' + year + ')',
    body: 'This is a SAMPLE of the report card email, sent for review by ' + staff.email +
      '. It was not sent to the parent.\n\nThe report card for ' + info.name + ' is attached.',
    attachments: [blob],
    name: SCHOOL_NAME_FOR_MAIL,
    replyTo: staff.email
  });
  logAudit_(staff.email, 'SEND_TEST_REPORT', admissionNo + ' -> ' + to);
  return { success: true };
}


// ═══════════════════════════════════════════════════════════
//  PARENT EMAIL CHECK  +  TEACHER NOTICES
// ═══════════════════════════════════════════════════════════

/** Admin only. Every ACTIVE student whose parent email is missing or not sendable, by class. */
function getParentEmailProblems() {
  requireAdmin_();
  return parentEmailProblems_();
}

function parentEmailProblems_() {
  var SC = COL.STUDENTS, out = [];
  readTabData_(TAB.STUDENTS).data.forEach(function (r) {
    if (String(r[SC.STATUS]).trim() !== 'Active') return;
    var email = String(r[SC.PARENT_EMAIL] || '').trim();
    var problem = getEmailProblem_(email);
    if (problem) {
      out.push({
        admissionNo: String(r[SC.ADMISSION_NO]).trim(),
        studentName: String(r[SC.FIRST_NAME]).trim() + ' ' + String(r[SC.LAST_NAME]).trim(),
        className: String(r[SC.CURRENT_CLASS]).trim(),
        email: email, problem: problem
      });
    }
  });
  out.sort(function (a, b) { return a.className < b.className ? -1 : a.className > b.className ? 1 : (a.studentName < b.studentName ? -1 : 1); });
  return out;
}

/** Run with true first: only logs who would be emailed. Run with false to send the notices. */
function previewTeacherEmailNotices() { return notifyTeachersOfEmailProblems(true); }
function sendTeacherEmailNotices() { return notifyTeachersOfEmailProblems(false); }

/**
 * Admin only. Emails each class teacher (homeroom and assistant) the list of students in
 * their class whose parent email needs fixing, so it is corrected before reports go out.
 */
function notifyTeachersOfEmailProblems(dryRun) {
  var admin = requireAdmin_();
  var problems = parentEmailProblems_();
  var byClass = {};
  problems.forEach(function (p) { (byClass[p.className] = byClass[p.className] || []).push(p); });

  var SF = COL.STAFF;
  var teachersOf = {};
  readTabData_(TAB.STAFF).data.forEach(function (r) {
    if (String(r[SF.ACTIVE]).toUpperCase() !== 'TRUE') return;
    var mail = String(r[SF.EMAIL]).trim();
    [String(r[SF.HOMEROOM_CLASS]).trim(), String(r[SF.ASSISTANT_CLASS]).trim()].forEach(function (c) {
      if (c) (teachersOf[c] = teachersOf[c] || []).push({ email: mail, name: String(r[SF.FULL_NAME]).trim() });
    });
  });

  var sent = 0, noTeacher = [];
  Object.keys(byClass).forEach(function (cls) {
    var list = byClass[cls], teachers = teachersOf[cls] || [];
    if (!teachers.length) { noTeacher.push(cls + ' (' + list.length + ' students)'); return; }
    var lines = list.map(function (p) { return '  - ' + p.studentName + ' (' + p.admissionNo + '): ' + p.problem + (p.email ? ' [' + p.email + ']' : ''); });
    var body = 'Dear teacher,\n\nBefore report cards are emailed to parents, these ' + list.length + ' student(s) in ' + cls +
      ' need a correct parent email. Please get the right address from the parent and update it on the Students page (Edit).\n\n' +
      lines.join('\n') + '\n\nThank you,\n' + SCHOOL_NAME_FOR_MAIL;
    teachers.forEach(function (t) {
      Logger.log((dryRun ? 'WOULD EMAIL ' : 'EMAILING ') + t.email + ' about ' + cls + ' (' + list.length + ' students)');
      if (!dryRun) {
        MailApp.sendEmail({ to: t.email, subject: 'Action needed: parent emails for ' + cls, body: body, name: SCHOOL_NAME_FOR_MAIL, replyTo: admin.email });
        sent++;
      }
    });
  });
  if (noTeacher.length) Logger.log('No homeroom or assistant teacher found for: ' + noTeacher.join('; '));
  if (!dryRun) logAudit_(admin.email, 'NOTIFY_EMAIL_PROBLEMS', sent + ' notice(s) sent for ' + Object.keys(byClass).length + ' class(es)');
  var msg = (dryRun ? 'DRY RUN. ' : '') + problems.length + ' student(s) need a parent email in ' + Object.keys(byClass).length +
    ' class(es). Notices ' + (dryRun ? 'that would be sent' : 'sent') + ': ' + (dryRun ? Object.keys(byClass).length : sent) + '.';
  Logger.log(msg);
  return msg;
}
