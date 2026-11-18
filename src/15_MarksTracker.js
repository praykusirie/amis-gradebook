/**
 * ============================================================
 * 15_MarksTracker.js  —  who is still missing marks / ratings
 * ============================================================
 * READ-ONLY for the existing data: nothing here changes scores, reports or settings.
 * The only thing it writes is the Tracker_Exemptions tab (admin marks a class/subject/
 * assessment as "not applicable") and, on request, reminder emails to teachers.
 *
 * What is "expected":
 *   - Numeric classes: 7 subjects x the assessments that are OPEN right now
 *     (Config CurrentAssessmentType: Endterm open = Monthly + Midterm + Endterm are due).
 *   - Numeric classes: CPA ratings per CPA subject (Music/Art/PE).
 *   - Skill classes: the competency ratings for the track.
 *   - Students marked absent for an assessment are not expected to have it.
 *   - Anything listed in Tracker_Exemptions is skipped.
 * ============================================================
 */

var EXEMPT_TAB = 'Tracker_Exemptions';
var EXEMPT_HEADERS = ['ClassName', 'Subject', 'Assessment', 'MarkedBy', 'MarkedAt'];

function getExemptTab_() {
  var ss = getBackendSheet_();
  var sh = ss.getSheetByName(EXEMPT_TAB);
  if (!sh) {
    sh = ss.insertSheet(EXEMPT_TAB);
    sh.getRange(1, 1, 1, EXEMPT_HEADERS.length).setValues([EXEMPT_HEADERS])
      .setFontWeight('bold').setBackground('#1a73e8').setFontColor('#ffffff');
    sh.setFrozenRows(1);
  }
  return sh;
}

function loadExemptions_() {
  var sh = getBackendSheet_().getSheetByName(EXEMPT_TAB);
  var set = {};
  if (!sh || sh.getLastRow() < 2) return set;
  sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues().forEach(function (r) {
    set[String(r[0]).trim() + '|' + String(r[1]).trim() + '|' + String(r[2]).trim()] = true;
  });
  return set;
}

function trackerSubj_(s) { s = String(s || '').trim(); return s === 'ICT' ? 'Computing' : s; }

/** Core calculation. Returns { year, term, due:[...], items:[...], exempt:[...] }. */
function computeMarksTracker_() {
  var year = getCurrentAcademicYear_(), term = getCurrentTerm_();
  var due = assessmentTypesOpenFor_(getCurrentAssessmentType_());
  var exempt = loadExemptions_();
  var absent = loadAbsenceMap_(year, term);

  // classes
  var classes = [];
  var CL = readTabData_(TAB.CLASSES).data;
  CL.forEach(function (r) {
    if (String(r[4]).toUpperCase() !== 'TRUE' && r[4] !== true) return;
    classes.push({ name: String(r[0]).trim(), track: String(r[1]).trim() });
  });

  // students by class
  var SC = COL.STUDENTS, byClass = {};
  readTabData_(TAB.STUDENTS).data.forEach(function (r) {
    if (String(r[SC.STATUS]).trim() !== 'Active') return;
    var c = String(r[SC.CURRENT_CLASS]).trim();
    (byClass[c] = byClass[c] || []).push({
      adm: String(r[SC.ADMISSION_NO]).trim(),
      name: String(r[SC.FIRST_NAME]).trim() + ' ' + String(r[SC.LAST_NAME]).trim()
    });
  });

  // staff names + class teachers
  var SF = COL.STAFF, nameOf = {}, classTeachers = {};
  readTabData_(TAB.STAFF).data.forEach(function (r) {
    if (String(r[SF.ACTIVE]).toUpperCase() !== 'TRUE') return;
    var mail = String(r[SF.EMAIL]).trim().toLowerCase();
    nameOf[mail] = String(r[SF.FULL_NAME]).trim();
    [String(r[SF.HOMEROOM_CLASS]).trim(), String(r[SF.ASSISTANT_CLASS]).trim()].forEach(function (c) {
      if (c) (classTeachers[c] = classTeachers[c] || []).push(mail);
    });
  });

  // who teaches what
  var SS = COL.STAFF_SUBJECTS, teachers = {};
  readTabData_(TAB.STAFF_SUBJECTS).data.forEach(function (r) {
    var mail = String(r[SS.TEACHER_EMAIL]).trim().toLowerCase();
    if (!mail || !nameOf[mail]) return;
    var k = String(r[SS.CLASS_NAME]).trim() + '|' + trackerSubj_(r[SS.SUBJECT_NAME]);
    (teachers[k] = teachers[k] || []).push(mail);
  });

  // marks entered (this year and term only)
  var N = COL.SCORES_NUMERIC, have = {};
  readTabData_(TAB.SCORES_NUMERIC).data.forEach(function (r) {
    if (String(r[N.ACADEMIC_YEAR]).trim() !== year || String(r[N.TERM]).trim() !== term) return;
    if (String(r[N.SCORE]).trim() === '') return;
    have[String(r[N.ADMISSION_NO]).trim() + '|' + trackerSubj_(r[N.SUBJECT_NAME]) + '|' + String(r[N.ASSESSMENT_TYPE]).trim()] = true;
  });
  var P = COL.SCORES_CPA, cpaHave = {};
  readTabData_(TAB.SCORES_CPA).data.forEach(function (r) {
    if (String(r[P.ACADEMIC_YEAR]).trim() !== year || String(r[P.TERM]).trim() !== term) return;
    if (String(r[P.RATING]).trim() === '') return;
    cpaHave[String(r[P.ADMISSION_NO]).trim() + '|||' + String(r[P.CRITERION]).trim()] = true;
  });
  var K = COL.SCORES_SKILL, skillHave = {};
  readTabData_(TAB.SCORES_SKILL).data.forEach(function (r) {
    if (String(r[K.ACADEMIC_YEAR]).trim() !== year || String(r[K.TERM]).trim() !== term) return;
    if (String(r[K.RATING]).trim() === '') return;
    skillHave[String(r[K.ADMISSION_NO]).trim() + '|||' + String(r[K.COMPETENCY]).trim()] = true;
  });

  var items = [], exemptList = [];

  function names_(mails) { return (mails || []).map(function (m) { return nameOf[m] || m; }); }
  function push_(o) {
    var key = o.className + '|' + o.subject + '|' + o.assessment;
    if (exempt[key]) { exemptList.push({ className: o.className, subject: o.subject, assessment: o.assessment }); return; }
    o.expected = o.studentsExpected;
    o.missingCount = o.missing.length;
    o.entered = o.expected - o.missing.length;
    o.state = o.expected === 0 ? 'complete' : (o.missing.length === 0 ? 'complete' : (o.entered === 0 ? 'notstarted' : 'partial'));
    delete o.studentsExpected;
    items.push(o);
  }

  classes.forEach(function (c) {
    var studs = byClass[c.name] || [];
    if (!studs.length) return;

    if (c.track === 'Numeric') {
      REPORT_SUBJECT_ORDER.forEach(function (subj) {
        var tm = teachers[c.name + '|' + subj] || [];
        due.forEach(function (a) {
          var exp = 0, missing = [];
          studs.forEach(function (s) {
            if (absent[s.adm] && absent[s.adm][a]) return;
            exp++;
            if (!have[s.adm + '|' + subj + '|' + a]) missing.push(s.name);
          });
          push_({ className: c.name, track: c.track, kind: 'Marks', subject: subj, assessment: a,
                  teacherEmails: tm, teacherNames: names_(tm), studentsExpected: exp, missing: missing });
        });
      });
      getCpaSubjectsForClass_(c.name).forEach(function (cs) {
        var crit = (REPORT_CPA_CRITERIA[cs] || []).map(function (ab) { return cs + '|' + ((REPORT_CPA_ABBREV_TO_FULL[cs] || {})[ab] || ab); });
        if (!crit.length) return;
        var tm = teachers[c.name + '|' + cs] || [];
        var missing = [];
        studs.forEach(function (s) {
          if (crit.some(function (k) { return !cpaHave[s.adm + '|||' + k]; })) missing.push(s.name);
        });
        push_({ className: c.name, track: c.track, kind: 'CPA', subject: cs, assessment: 'Ratings',
                teacherEmails: tm, teacherNames: names_(tm), studentsExpected: studs.length, missing: missing });
      });
    } else {
      var comps = getSubjectsForTrack_(c.track, 'Competency');
      if (!comps.length) return;
      var ct = classTeachers[c.name] || [];
      var missingS = [];
      studs.forEach(function (s) {
        if (comps.some(function (k) { return !skillHave[s.adm + '|||' + k]; })) missingS.push(s.name);
      });
      push_({ className: c.name, track: c.track, kind: 'Skill', subject: 'Skill ratings', assessment: 'Ratings',
              teacherEmails: ct, teacherNames: names_(ct), studentsExpected: studs.length, missing: missingS });
    }
  });

  return { year: year, term: term, due: due, items: items, exempt: exemptList };
}

/**
 * Any active staff member. Admin gets everything; a teacher gets the items they own plus,
 * for a homeroom teacher, every item in their own class (so they see who is holding up reports).
 */
function getMarksTracker() {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Active staff account required.');
  var data = computeMarksTracker_();
  var me = email.toLowerCase();

  if (staff.isAdmin) {
    return { role: 'admin', year: data.year, term: data.term, due: data.due, items: data.items, exempt: data.exempt };
  }
  var myClasses = [staff.homeroomClass, staff.assistantClass].filter(function (x) { return x; });
  var mine = data.items.filter(function (i) { return i.teacherEmails.indexOf(me) !== -1; });
  var classItems = data.items.filter(function (i) {
    return myClasses.indexOf(i.className) !== -1 && i.teacherEmails.indexOf(me) === -1;
  });
  return { role: myClasses.length ? 'homeroom' : 'teacher', year: data.year, term: data.term, due: data.due,
           mine: mine, classItems: classItems, myClasses: myClasses, items: [], exempt: [] };
}

/** Admin only. Marks a class/subject/assessment as not applicable (or puts it back). */
function setMarksNotApplicable(className, subject, assessment, notApplicable) {
  var staff = requireAdmin_();
  var c = String(className || '').trim(), s = String(subject || '').trim(), a = String(assessment || '').trim();
  if (!c || !s || !a) throw new Error('Missing details.');
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = getExemptTab_();
    var rows = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues() : [];
    var found = 0;
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i][0]).trim() === c && String(rows[i][1]).trim() === s && String(rows[i][2]).trim() === a) found = i + 2;
    }
    if (notApplicable && !found) {
      sh.getRange(sh.getLastRow() + 1, 1, 1, EXEMPT_HEADERS.length).setValues([[c, s, a, staff.email, new Date()]]);
      logAudit_(staff.email, 'TRACKER_NOT_APPLICABLE', c + ' / ' + s + ' / ' + a);
    } else if (!notApplicable && found) {
      sh.deleteRow(found);
      logAudit_(staff.email, 'TRACKER_APPLICABLE_AGAIN', c + ' / ' + s + ' / ' + a);
    }
    SpreadsheetApp.flush();
    return { success: true };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Homeroom (or assistant) teacher: the top 5 in EVERY academic subject of their class,
 * ranked by the average of the assessments entered this term. Ties at 5th place are kept.
 */
function getClassTop5BySubject() {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Active staff account required.');
  var cls = staff.homeroomClass || staff.assistantClass;
  if (!cls) return { className: '', subjects: [] };
  var info = lookupClass_(cls);
  if (!info || info.track !== 'Numeric') return { className: cls, subjects: [] };

  var year = getCurrentAcademicYear_(), term = getCurrentTerm_();
  var absent = loadAbsenceMap_(year, term);
  var nameOf = {};
  getActiveStudentsInClass_(cls).forEach(function (s) { nameOf[s.admissionNo] = s.firstName + ' ' + s.lastName; });

  var N = COL.SCORES_NUMERIC, per = {};   // subject -> adm -> [scores]
  readTabData_(TAB.SCORES_NUMERIC).data.forEach(function (r) {
    if (String(r[N.CLASS_NAME]).trim() !== cls) return;
    if (String(r[N.ACADEMIC_YEAR]).trim() !== year || String(r[N.TERM]).trim() !== term) return;
    var v = r[N.SCORE];
    if (String(v).trim() === '' || isNaN(Number(v))) return;
    var adm = String(r[N.ADMISSION_NO]).trim();
    if (!nameOf[adm]) return;
    var sub = trackerSubj_(r[N.SUBJECT_NAME]);
    per[sub] = per[sub] || {};
    (per[sub][adm] = per[sub][adm] || []).push(Number(v));
  });

  var out = [];
  REPORT_SUBJECT_ORDER.forEach(function (sub) {
    var m = per[sub] || {};
    var ranked = Object.keys(m).map(function (adm) {
      var arr = m[adm], sum = 0;
      arr.forEach(function (x) { sum += x; });
      return { admissionNo: adm, name: nameOf[adm], average: Math.round(sum / arr.length * 10) / 10, assessments: arr.length };
    }).sort(function (a, b) { return b.average - a.average || b.assessments - a.assessments || (a.name < b.name ? -1 : 1); });
    if (!ranked.length) { out.push({ subjectName: sub, topStudents: [] }); return; }
    var cut = ranked.length > 5 ? ranked[4].average : -1;
    var top = ranked.filter(function (s, i) { return i < 5 || s.average === cut; });
    out.push({ subjectName: sub, topStudents: top });
  });
  return { className: cls, term: term, subjects: out };
}

/** Admin only. Who would get a reminder (changes nothing). */
function previewMarksReminders() { return marksReminders_(true); }

/** Admin only. Emails each teacher the marks they still owe, from the admin's own account. */
function sendMarksReminders() { return marksReminders_(false); }

function marksReminders_(dryRun) {
  var admin = requireAdmin_();
  var data = computeMarksTracker_();
  var byTeacher = {}, noTeacher = [];
  data.items.forEach(function (i) {
    if (i.state === 'complete') return;
    if (!i.teacherEmails.length) { noTeacher.push(i.className + ' ' + i.subject + ' ' + (i.assessment === 'Ratings' ? '' : i.assessment)); return; }
    i.teacherEmails.forEach(function (m, idx) {
      (byTeacher[m] = byTeacher[m] || { email: m, name: i.teacherNames[idx], lines: [], count: 0 }).lines.push(i);
      byTeacher[m].count++;
    });
  });
  var list = Object.keys(byTeacher).map(function (k) { return byTeacher[k]; });
  var summary = {
    dryRun: dryRun, term: data.term, year: data.year,
    teachers: list.map(function (t) { return { email: t.email, name: t.name, items: t.count }; }),
    noTeacher: noTeacher, sent: 0, failed: [], remainingQuota: MailApp.getRemainingDailyQuota()
  };
  if (dryRun) return summary;

  var quota = summary.remainingQuota;
  list.forEach(function (t) {
    if (quota <= 0) { summary.failed.push(t.email + ': daily email limit reached'); return; }
    var lines = t.lines.map(function (i) {
      var what = i.kind === 'Marks' ? (i.subject + ' ' + i.assessment + ' marks') : (i.subject + ' ratings');
      var who = i.missing.slice(0, 8).join(', ') + (i.missing.length > 8 ? ' and ' + (i.missing.length - 8) + ' more' : '');
      return '  - ' + i.className + ': ' + what + ' (' + i.missing.length + ' of ' + i.expected + ' missing: ' + who + ')';
    });
    var body = 'Dear ' + t.name + ',\n\nThese ' + data.term + ' entries are still missing in the gradebook:\n\n' + lines.join('\n') +
      '\n\nPlease enter them as soon as possible so report cards can be prepared. If a student was absent, ask the class teacher to mark them absent for that assessment.\n\nThank you,\n' + SCHOOL_NAME_FOR_MAIL;
    try {
      MailApp.sendEmail({ to: t.email, subject: 'Marks still missing: ' + data.term, body: body, name: SCHOOL_NAME_FOR_MAIL, replyTo: admin.email });
      summary.sent++; quota--;
    } catch (e) { summary.failed.push(t.email + ': ' + e.message); }
  });
  logAudit_(admin.email, 'SEND_MARKS_REMINDERS', summary.sent + ' reminder(s) sent, ' + summary.failed.length + ' failed');
  summary.remainingQuota = quota;
  return summary;
}
