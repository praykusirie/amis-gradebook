/**
 * ============================================================
 *  09_ReportCards.gs — Report Card Generation (Optimized)
 * ============================================================
 *  CHANGES FROM ORIGINAL:
 *  1. Chunked generation — processes 8 students per batch to
 *     stay well within the 6-minute GAS execution limit.
 *  2. approveReportCardBatch() uses batch writes.
 *  3. Report sending returns structured progress for frontend.
 *  4. Uses request-scoped caching throughout.
 *  5. checkExistingReportsForClass() warns before re-generation.
 * ============================================================
 */

// ───── TEMPLATE IDS ─────────────────────────────────────────

var REPORT_TEMPLATE_YEAR1_2       = '1rgms5wkrZis2AzB83RVnunr6w2FnIKoLniSNWXXn53w';
var REPORT_TEMPLATE_YEAR3_6       = '1r0OHvStwL_F1pb6OWiVXrpeGFmDdSyOfkgbJ2HFLbXw';
var REPORT_TEMPLATE_NURSERY       = '1w-ee0E5ce6gM5BLapjQwXn0RE9aSJeSN0NdPqSqN564';
var REPORT_TEMPLATE_JUNIOR_SENIOR = '1nq2klthnIeXm_hgN3BDdQhTsBxaD_qT6ybtT3kwE5xM';

var REPORT_SUBJECT_ORDER = ['Mathematics', 'English', 'Science', 'Global Perspectives', 'Computing', 'French', 'Swahili'];

// Abbreviations used in template tags: <<Music_Rhy_NI>>, <<Art_Tec_P>>, etc.
var REPORT_CPA_CRITERIA = {
  'Music': ['Rhy', 'Exp', 'Par'],
  'Art':   ['Tec', 'Cre', 'Eff'],
  'PE':    ['Mot', 'Par', 'Tea']
};

// Maps abbreviations back to the full criterion names stored in Scores_CPA
// CRITERION column stores 'Subject|FullName' (e.g. 'Music|Rhythm & Timing')
var REPORT_CPA_ABBREV_TO_FULL = {
  'Music': { 'Rhy': 'Rhythm & Timing', 'Exp': 'Expression & Creativity', 'Par': 'Participation & Engagement' },
  'Art':   { 'Tec': 'Technique & Skills', 'Cre': 'Creativity & Imagination', 'Eff': 'Effort & Presentation' },
  'PE':    { 'Mot': 'Motor Skills & Coordination', 'Par': 'Participation & Effort', 'Tea': 'Teamwork & Sportsmanship' }
};

var REPORT_CPA_LEVEL_SUFFIX = {
  'Needs Improvement': 'NI',
  'Developing': 'D',
  'Proficient': 'P'
};

var CHUNK_SIZE = 8; // students per batch — keeps us under 4 minutes


// ───── TEMPLATE SELECTION ───────────────────────────────────

function getReportTemplateId_(className) {
  var cls = lookupClass_(className);
  if (!cls) throw new Error('Class not found: ' + className);

  switch (cls.track) {
    case 'Skill-3': return REPORT_TEMPLATE_NURSERY;
    case 'Skill-4': return REPORT_TEMPLATE_JUNIOR_SENIOR;
    case 'Numeric':
      return isYear1or2_(className) ? REPORT_TEMPLATE_YEAR1_2 : REPORT_TEMPLATE_YEAR3_6;
    default:
      throw new Error('Unknown track for ' + className + ': ' + cls.track);
  }
}


// ───── COLUMN LETTER HELPER ─────────────────────────────────

function columnLetter_(index) {
  var letter = '';
  var n = index;
  while (n >= 0) {
    letter = String.fromCharCode(65 + (n % 26)) + letter;
    n = Math.floor(n / 26) - 1;
  }
  return letter;
}


// ───── SUBJECT RESULT LOOKUP ────────────────────────────────

function getSubjectResultForSlot_(allScores, admNo, subjectName, assessmentType) {
  var C = COL.SCORES_NUMERIC;

  // Try exact name first, then fallback for ICT<>Computing rename
  var namesToTry = [subjectName];
  if (subjectName === 'Computing') namesToTry.push('ICT');
  if (subjectName === 'ICT')       namesToTry.push('Computing');

  for (var n = 0; n < namesToTry.length; n++) {
    var tryName = namesToTry[n];
    for (var i = 0; i < allScores.length; i++) {
      var row = allScores[i];
      if (String(row[C.ADMISSION_NO]).trim() === admNo &&
          String(row[C.SUBJECT_NAME]).trim() === tryName &&
          String(row[C.ASSESSMENT_TYPE]).trim() === assessmentType) {
        return row[C.SCORE];
      }
    }
  }
  return '';
}


// ═══════════════════════════════════════════════════════════
//  REPORT CARD CLASSES FOR CURRENT USER
// ═══════════════════════════════════════════════════════════

/**
 * Returns report card classes for the current user.
 * Returns PLAIN STRINGS (class names) — the HTML does
 * `new Option(c, c)` and expects strings, not objects.
 *
 * Admin: sees ALL active classes (including early years /
 *        Nursery / Skill-3 / Skill-4 — not just Numeric).
 * Non-admin: sees only their managed classes (homeroom / assistant).
 */
function getReportCardClassesForCurrentUser() {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Access denied.');

  if (staff.isAdmin) {
    // Admin sees ALL classes including early years
    return getAllActiveClasses_().sort();  // plain strings
  }

  // Non-admin: only their managed classes
  return getMyManagedClasses_(email, staff);  // already plain strings
}


// ═══════════════════════════════════════════════════════════
//  CHECK FOR EXISTING REPORTS (pre-generation warning)
// ═══════════════════════════════════════════════════════════

/**
 * Checks whether report cards already exist in Reports_Queue
 * for the given class in the current term/year.
 * Called by page_generate_reports.html when a class is selected.
 *
 * Returns { count, pending, approved, sent, term, year }
 * or { count: 0 } if none exist.
 */
function checkExistingReportsForClass(className) {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Access denied.');

  var term = getCurrentTerm_();
  var year = getCurrentAcademicYear_();

  // Build set of admission numbers in this class
  var stdTd = readTabData_(TAB.STUDENTS);
  var SC = COL.STUDENTS;
  var admInClass = {};
  for (var s = 0; s < stdTd.data.length; s++) {
    if (String(stdTd.data[s][SC.CURRENT_CLASS]).trim() === className &&
        String(stdTd.data[s][SC.STATUS]).trim() === 'Active') {
      admInClass[String(stdTd.data[s][SC.ADMISSION_NO]).trim()] = true;
    }
  }

  // Scan Reports_Queue for matching entries
  var td = readTabData_(TAB.REPORTS_QUEUE);
  var data = td.data;
  var C = COL.REPORTS_QUEUE;
  var count = 0, pending = 0, approved = 0, sent = 0;

  for (var i = 0; i < data.length; i++) {
    var admNo = String(data[i][C.ADMISSION_NO]).trim();
    var rowTerm = String(data[i][C.TERM]).trim();
    var rowYear = String(data[i][C.ACADEMIC_YEAR]).trim();
    var status  = String(data[i][C.STATUS]).trim();

    if (rowTerm === term && rowYear === year && admInClass[admNo]) {
      count++;
      if (status === 'Pending Review') pending++;
      else if (status === 'Approved') approved++;
      else if (status === 'Sent') sent++;
    }
  }

  return { count: count, pending: pending, approved: approved, sent: sent, term: term, year: year };
}


// ═══════════════════════════════════════════════════════════
//  CHUNKED REPORT CARD GENERATION
// ═══════════════════════════════════════════════════════════

/**
 * Generates report cards for a class, processing CHUNK_SIZE students at a time.
 * Returns { generated, total, complete, nextStartIndex }.
 * The frontend calls this repeatedly with startIndex until complete===true.
 *
 * This prevents the 6-minute GAS timeout that kills the process
 * when generating for 25+ students in a single call.
 */
// NOTE: homeroomComments is no longer used (kept so the page call signature does not change).
// Remarks are read from the saved Report_Remarks tab.
function generateReportCardsForClass(className, homeroomComments, startIndex, onlyAdmissionNo) {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Access denied.');

  var managed = getMyManagedClasses_(email, staff);
  if (managed.indexOf(className) === -1) {
    throw new Error('You do not have access to generate reports for ' + className + '.');
  }

  var classInfo = lookupClass_(className);
  if (!classInfo) throw new Error('Class not found.');
  // Class teachers can only generate once marks, ratings and saved remarks are complete.
  // Admin is never blocked. Checked on every chunk so the page cannot be bypassed.
  var readiness = computeReadiness_(className);
  if (!staff.isAdmin && !readiness.ready) {
    throw new Error('Report cards cannot be generated yet. ' + readiness.summaryText);
  }

  var templateId = getReportTemplateId_(className);
  var year = getCurrentAcademicYear_();
  var term = getCurrentTerm_();
  var students = getActiveStudentsInClass_(className);
  var skippedSent = [];
  if (onlyAdmissionNo) {
    // Regenerate ONE student (admin only). Works even if the report was already sent.
    if (!staff.isAdmin) throw new Error('Only the administrator can regenerate a single report.');
    // one admission number, or a list of them (regenerate selected / all)
    var want = {}, wantN = 0;
    [].concat(onlyAdmissionNo).forEach(function (a) { a = String(a).trim(); if (a && !want[a]) { want[a] = true; wantN++; } });
    students = students.filter(function (s) { return want[s.admissionNo]; });
    if (!students.length) throw new Error('No matching students found in ' + className + '.');
  } else {
    // A whole-class run must never reset reports parents already received.
    var C0 = COL.REPORTS_QUEUE, sentNow = {};
    readTabData_(TAB.REPORTS_QUEUE).data.forEach(function (r) {
      if (String(r[C0.ACADEMIC_YEAR]).trim() === year && String(r[C0.TERM]).trim() === term && String(r[C0.STATUS]).trim() === 'Sent') {
        sentNow[String(r[C0.ADMISSION_NO]).trim()] = true;
      }
    });
    students = students.filter(function (s) { if (sentNow[s.admissionNo]) { skippedSent.push(s.admissionNo); return false; } return true; });
  }
  var total = students.length;
  var start = startIndex || 0;

  // Get the chunk of students to process
  var chunk = students.slice(start, start + CHUNK_SIZE);
  if (chunk.length === 0) {
    return { generated: 0, total: total, complete: true, nextStartIndex: start };
  }

  // Pre-load all data needed for the merge (once, not per-student)
  var allNumericScores = [];
  var allCpaRatings = {};
  var allSkillRatings = {};

  if (classInfo.track === 'Numeric') {
    allNumericScores = loadNumericScoreRowsForClass_(className, year, term);
    allCpaRatings = loadAllCpaRatingsForClass_(className, year, term);
  } else {
    allSkillRatings = loadAllSkillRatingsForClass_(className, year, term);
  }

  var studentDetailMap = getStudentDetailMap_(className);
  // Saved remarks and absences (remarks typed in the browser are no longer used)
  var remarkMap = loadRemarksMap_(year, term);
  var absentMap = loadAbsenceMap_(year, term);
  var folder = getOrCreateReportCardsFolder_(className, year, term);
  var queueSh = getTab_(TAB.REPORTS_QUEUE);
  var now = new Date();
  var queueInserts = [];
  var failedStudents = [];
  var dobProblems = [];
  var homeroomName = homeroomNameForClass_(className, classInfo);
  var generated = 0;

  for (var i = 0; i < chunk.length; i++) {
    var student = chunk[i];
    var comment = '';
    if (remarkMap[student.admissionNo]) {
      comment = cleanRemark_(remarkMap[student.admissionNo].text);
    }

    try {
      // Copy template
      var templateFile = DriveApp.getFileById(templateId);
      var docName = student.firstName + ' ' + student.lastName + ' - ' + term + ' Report Card';
      var copy = templateFile.makeCopy(docName, folder);
      var doc = DocumentApp.openById(copy.getId());
      var body = doc.getBody();

      // Merge common fields (try both underscore and space variants —
      // replaceText is a no-op when the pattern isn't found, so this is safe)
      var fullName = student.firstName + ' ' + student.lastName;
      body.replaceText('<<STUDENT_NAME>>', fullName);
      body.replaceText('<<STUDENT NAME>>', fullName);
      body.replaceText('<<STUDENT_ID>>', student.admissionNo);
      body.replaceText('<<CLASS>>', className);
      body.replaceText('<<TERM>>', term);
      body.replaceText('<<ACADEMIC_YEAR>>', year);
      body.replaceText('<<GENDER>>', student.gender || '');
      // The Students tab keeps DOB as day-first TEXT ("16/12/2017"). new Date() on that text gives a wrong
      // date or 1970, so it is parsed explicitly. If it cannot be read the field stays blank and is reported.
      var dobIso = parseDobToIso_(student.dob);
      var dobText = dobIso ? dobIso.slice(8, 10) + '/' + dobIso.slice(5, 7) + '/' + dobIso.slice(0, 4) : '';
      if (!dobIso) dobProblems.push(student.firstName + ' ' + student.lastName + (student.dob ? ' (recorded as "' + student.dob + '")' : ' (no date of birth recorded)'));
      body.replaceText('<<DOB>>', dobText);
      body.replaceText('<<HOMEROOM_TEACHER>>', homeroomName);
      body.replaceText('<<HOMEROOM TEACHER>>', homeroomName);

      // Overall remark — templates use different tags per track:
      //   Year 1 & 2:  <<Overall_Comment>>
      //   Nursery/Junior-Senior:  <<OVERALL REMARK>>
      // Replace ALL known variants so every template works:
      body.replaceText('<<Overall_Comment>>', comment);
      body.replaceText('<<OVERALL_REMARK>>', comment);
      body.replaceText('<<OVERALL REMARK>>', comment);

      // Date of Generation — user-defined <<DOG>> tag, format dd.MM.yyyy
      var dogDate = Utilities.formatDate(new Date(), 'Africa/Dar_es_Salaam', 'dd.MM.yyyy');
      body.replaceText('<<DOG>>', dogDate);

      // Track-specific merge
      if (classInfo.track === 'Numeric') {
        mergeNumericReportCard_(body, student, allNumericScores, allCpaRatings, className, absentMap[student.admissionNo]);
      } else {
        mergeSkillReportCard_(body, student, allSkillRatings, classInfo.track);
      }

      doc.saveAndClose();

      // Convert to PDF
      var pdfBlob = DriveApp.getFileById(copy.getId()).getAs('application/pdf');
      var pdfFile = folder.createFile(pdfBlob.setName(docName + '.pdf'));

      // Remove the doc copy (keep only PDF)
      DriveApp.getFileById(copy.getId()).setTrashed(true);

      // Queue entry for batch insert
      queueInserts.push([
        student.admissionNo, year, term, 'Pending Review',
        email, now, pdfFile.getUrl(), '', '', ''
      ]);
      generated++;

    } catch (e) {
      Logger.log('Report generation failed for ' + student.admissionNo + ': ' + e.message);
      failedStudents.push(student.admissionNo + ' (' + student.firstName + ' ' + student.lastName + '): ' + e.message);
      // Continue with next student — don't break the entire batch
    }
  }

  // Write queue entries: a regenerated report REPLACES the earlier row for the
  // same student/year/term (no duplicates), and the header row is guaranteed.
  if (queueInserts.length > 0) {
    upsertQueueRows_(queueInserts);
  }

  var nextStart = start + CHUNK_SIZE;
  var complete = nextStart >= total;

  logAudit_(email, 'GENERATE_REPORTS',
    className + ': ' + generated + '/' + chunk.length + ' (batch ' + (start + 1) + '-' + (start + chunk.length) + ' of ' + total + ')');

  return {
    generated: generated,
    total: total,
    complete: complete,
    nextStartIndex: complete ? total : nextStart,
    batchStart: start,
    batchEnd: start + chunk.length,
    failed: failedStudents,
    skippedSent: skippedSent,
    dobProblems: dobProblems,
    marksUsed: (onlyAdmissionNo && !Array.isArray(onlyAdmissionNo) && classInfo.track === 'Numeric' && chunk.length)
      ? marksUsedSummary_(allNumericScores, chunk[0].admissionNo) : null
  };
}


// ───── NUMERIC REPORT CARD MERGE ────────────────────────────

function mergeNumericReportCard_(body, student, allScores, cpaRatings, className, absentFor) {
  var types = ['Monthly', 'Midterm', 'Endterm'];

  for (var subjIdx = 0; subjIdx < REPORT_SUBJECT_ORDER.length; subjIdx++) {
    var subj = REPORT_SUBJECT_ORDER[subjIdx];
    var scores = [];

    for (var blockIdx = 0; blockIdx < 3; blockIdx++) {
      var scoreCol = 2 + blockIdx * 14 + subjIdx * 2;
      var gradeCol = scoreCol + 1;
      var scoreLetter = columnLetter_(scoreCol);
      var gradeLetter = columnLetter_(gradeCol);

      var score = getSubjectResultForSlot_(allScores, student.admissionNo, subj, types[blockIdx]);
      var grade = score !== '' ? scoreToGrade_(score) : '';
      scores.push(score);

      // absent for this assessment: show ABS instead of an empty cell
      var shown = (score === '' && absentFor && absentFor[types[blockIdx]]) ? 'ABS' : String(score);
      body.replaceText('<<' + scoreLetter + '>>', shown);
      body.replaceText('<<' + gradeLetter + '>>', grade);
    }

    // Average column
    var avg = averageScores_(scores);
    var avgCol = 2 + 3 * 14 + subjIdx * 2;
    var avgGradeCol = avgCol + 1;
    body.replaceText('<<' + columnLetter_(avgCol) + '>>', avg !== null ? String(Math.round(avg)) : '');
    body.replaceText('<<' + columnLetter_(avgGradeCol) + '>>', avg !== null ? scoreToGrade_(Math.round(avg)) : '');   // grade from the number printed, so 79.7 shows 80 = A
  }

  // Overall average
  // Collect all endterm scores for average calculation
  var endtermScores = [];
  for (var es = 0; es < REPORT_SUBJECT_ORDER.length; es++) {
    var s = getSubjectResultForSlot_(allScores, student.admissionNo, REPORT_SUBJECT_ORDER[es], 'Endterm');
    if (s !== '') endtermScores.push(s);
  }
  var overallAvg = averageScores_(endtermScores);
  body.replaceText('<<BG>>', overallAvg !== null ? String(Math.round(overallAvg)) : '');
  body.replaceText('<<BH>>', overallAvg !== null ? scoreToGrade_(Math.round(overallAvg)) : '');

  // CPA ratings — per-criterion lookup
  // CRITERION column stores 'Subject|FullName' (e.g. 'Music|Rhythm & Timing')
  var cpaKey = student.admissionNo;

  for (var cs = 0; cs < ['Music', 'Art', 'PE'].length; cs++) {
    var cpaSubj = ['Music', 'Art', 'PE'][cs];
    var criteria = REPORT_CPA_CRITERIA[cpaSubj];
    var abbrMap = REPORT_CPA_ABBREV_TO_FULL[cpaSubj] || {};

    for (var cr = 0; cr < criteria.length; cr++) {
      var abbrev = criteria[cr];
      var fullName = abbrMap[abbrev] || abbrev;
      var criterionKey = cpaSubj + '|' + fullName;
      var ratingKey = cpaKey + '|||' + criterionKey;
      var rating = cpaRatings[ratingKey] || '';

      for (var level in REPORT_CPA_LEVEL_SUFFIX) {
        var tag = '<<' + cpaSubj + '_' + abbrev + '_' + REPORT_CPA_LEVEL_SUFFIX[level] + '>>';
        // Check mark: checkmark if this is the student's rating level, empty otherwise
        var mark = (rating === level) ? '✓' : '';
        body.replaceText(tag, mark);
      }
    }
  }
}


// ───── SKILL REPORT CARD MERGE ──────────────────────────────

function mergeSkillReportCard_(body, student, allRatings, track) {
  var competencies = getSubjectsForTrack_(track, 'Competency');

  var suffixes;
  if (track === 'Skill-3') {
    suffixes = { 'Emerging': 'EM', 'Developing': 'DE', 'Secure': 'SE' };
  } else {
    suffixes = { 'Exceeding Expectations': 'EX', 'Meeting Expectations': 'ME', 'Developing': 'DE', 'Emerging': 'EM' };
  }

  for (var i = 0; i < competencies.length; i++) {
    var comp = competencies[i];
    var letter = columnLetter_(7 + i); // starts at column H (index 7)
    var ratingKey = student.admissionNo + '|||' + comp;
    var rating = allRatings[ratingKey] || '';

    for (var level in suffixes) {
      var tag = '<<' + letter + '_' + suffixes[level] + '>>';
      var mark = (rating === level) ? '✓' : '';
      body.replaceText(tag, mark);
    }
  }

  // Student detail tags
  body.replaceText('<<PARENT EMAIL>>', student.parentEmail || '');
  body.replaceText('<<PARENTS_EMAIL>>', student.parentEmail || '');
}


// ───── DATA LOADERS (batch, once per generation run) ────────

/** What a regenerated report was built from (read straight from the marks sheet), so it can be checked. */
function marksUsedSummary_(allScores, admNo) {
  var types = ['Monthly', 'Midterm', 'Endterm'];
  return REPORT_SUBJECT_ORDER.map(function (subj) {
    var sc = types.map(function (t) { return getSubjectResultForSlot_(allScores, admNo, subj, t); });
    var avg = averageScores_(sc);
    return { subject: subj, monthly: String(sc[0]), midterm: String(sc[1]), endterm: String(sc[2]),
             average: avg === null ? '' : String(Math.round(avg)), grade: avg === null ? '' : scoreToGrade_(Math.round(avg)) };
  });
}

/**
 * Admission numbers of the active students now in this class. Marks are matched on these,
 * not only on the ClassName saved with the mark, so a student moved to another class
 * (e.g. Year 3B -> Year 4B) keeps the marks entered before the move.
 * Rows saved under the CURRENT class always win over rows saved under an old class.
 */
function classAdmSet_(className) {
  var set = {};
  getActiveStudentsInClass_(className).forEach(function (s) { set[s.admissionNo] = true; });
  return set;
}

function loadNumericScoreRowsForClass_(className, year, term) {
  var data = readTabData_(TAB.SCORES_NUMERIC).data;
  var C = COL.SCORES_NUMERIC;
  var adms = classAdmSet_(className);
  var current = [], moved = [];
  for (var i = 0; i < data.length; i++) {
    if (String(data[i][C.ACADEMIC_YEAR]).trim() !== year || String(data[i][C.TERM]).trim() !== term) continue;
    if (String(data[i][C.SCORE]).trim() === '') continue;
    var inClass = String(data[i][C.CLASS_NAME]).trim() === className;
    if (inClass) current.push(data[i]);
    else if (adms[String(data[i][C.ADMISSION_NO]).trim()]) moved.push(data[i]);
  }
  return current.concat(moved);      // first match wins in getSubjectResultForSlot_
}

function loadRatingsForClass_(tab, C, keyCol, className, year, term) {
  var data = readTabData_(tab).data;
  var adms = classAdmSet_(className);
  var map = {}, fromOld = {};
  for (var i = 0; i < data.length; i++) {
    if (String(data[i][C.ACADEMIC_YEAR]).trim() !== year || String(data[i][C.TERM]).trim() !== term) continue;
    var rating = String(data[i][C.RATING]).trim();
    if (!rating) continue;
    var adm = String(data[i][C.ADMISSION_NO]).trim();
    var key = adm + '|||' + String(data[i][keyCol]).trim();
    if (String(data[i][C.CLASS_NAME]).trim() === className) { map[key] = rating; delete fromOld[key]; }
    else if (adms[adm] && !map[key]) fromOld[key] = rating;
  }
  Object.keys(fromOld).forEach(function (k) { if (!map[k]) map[k] = fromOld[k]; });
  return map;
}

function loadAllCpaRatingsForClass_(className, year, term) {
  return loadRatingsForClass_(TAB.SCORES_CPA, COL.SCORES_CPA, COL.SCORES_CPA.CRITERION, className, year, term);
}

function loadAllSkillRatingsForClass_(className, year, term) {
  return loadRatingsForClass_(TAB.SCORES_SKILL, COL.SCORES_SKILL, COL.SCORES_SKILL.COMPETENCY, className, year, term);
}

/** Homeroom teacher name for the report: Classes tab first, then the Staff tab (the two can drift apart). */
function homeroomNameForClass_(className, classInfo) {
  var n = classInfo && String(classInfo.homeroomTeacher || '').trim();
  if (n) return n;
  var SF = COL.STAFF, found = '';
  readTabData_(TAB.STAFF).data.forEach(function (r) {
    if (found) return;
    if (String(r[SF.ACTIVE]).toUpperCase() === 'TRUE' && String(r[SF.IS_HOMEROOM]).toUpperCase() === 'TRUE' &&
        String(r[SF.HOMEROOM_CLASS]).trim() === className) found = String(r[SF.FULL_NAME]).trim();
  });
  return found;
}

function getStudentDetailMap_(className) {
  var students = getActiveStudentsInClass_(className);
  var map = {};
  for (var i = 0; i < students.length; i++) {
    map[students[i].admissionNo] = students[i];
  }
  return map;
}

function getOrCreateReportCardsFolder_(className, year, term) {
  var parentFolder = getSharedTemplateFolder_();

  // Navigate/create: Report Cards > year > term > className
  var folders = ['Report Cards', year, term, className];
  var current = parentFolder;

  for (var f = 0; f < folders.length; f++) {
    var iter = current.getFoldersByName(folders[f]);
    if (iter.hasNext()) {
      current = iter.next();
    } else {
      current = current.createFolder(folders[f]);
    }
  }
  return current;
}


// ═══════════════════════════════════════════════════════════
//  REPORT REVIEW & APPROVAL — BATCH WRITES
// ═══════════════════════════════════════════════════════════

/**
 * Returns report cards awaiting review / approved.
 *
 * CONTRACT (must match page_review_reports.html):
 *   admissionNo, studentName, className,
 *   term, status, generatedBy, generatedAt,
 *   pdfUrl                <- HTML reads "pdfUrl", NOT "pdfFileUrl"
 *
 * The original reportcards.gs joined with the Students sheet to
 * supply className and studentName. This optimized version does
 * the same so the HTML can group by class and display names.
 */
function getReportsAwaitingReview() {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Access denied.');

  // Build student lookup: admissionNo -> { name, className }
  var stdTd = readTabData_(TAB.STUDENTS);
  var SC = COL.STUDENTS;
  var studentMap = {};
  for (var s = 0; s < stdTd.data.length; s++) {
    var admNo = String(stdTd.data[s][SC.ADMISSION_NO]).trim();
    studentMap[admNo] = {
      name: String(stdTd.data[s][SC.FIRST_NAME]).trim() + ' ' + String(stdTd.data[s][SC.LAST_NAME]).trim(),
      className: String(stdTd.data[s][SC.CURRENT_CLASS]).trim()
    };
  }

  var td = readTabData_(TAB.REPORTS_QUEUE);
  var data = td.data;
  var C = COL.REPORTS_QUEUE;
  var result = [];
  var heldSet = getHeldSet_();
  var curYear = getCurrentAcademicYear_();
  var curTerm = getCurrentTerm_();

  for (var i = 0; i < data.length; i++) {
    var status = String(data[i][C.STATUS]).trim();
    var rowYr = String(data[i][C.ACADEMIC_YEAR]).trim();
    var rowTm = String(data[i][C.TERM]).trim();
    if (rowYr !== curYear || rowTm !== curTerm) continue;
    if (status === 'Pending Review' || status === 'Approved' || status === 'Sent') {
      var adm = String(data[i][C.ADMISSION_NO]).trim();
      var info = studentMap[adm] || { name: '(unknown)', className: '(unknown)' };

      result.push({
        admissionNo:  adm,
        studentName:  info.name,           // <- HTML needs this
        className:    info.className,       // <- HTML needs this for grouping
        academicYear: String(data[i][C.ACADEMIC_YEAR]).trim(),
        term:         String(data[i][C.TERM]).trim(),
        status:       status,
        onHold:       !!heldSet[adm],
        generatedBy:  String(data[i][C.GENERATED_BY]).trim(),
        generatedAt:  reviewDateText_(data[i][C.GENERATED_AT]),
        pdfUrl:       String(data[i][C.PDF_FILE_URL]).trim(),  // <- "pdfUrl" not "pdfFileUrl"
        approvedBy:   String(data[i][C.APPROVED_BY]).trim(),
        approvedAt:   reviewDateText_(data[i][C.APPROVED_AT]),
        sentAt:       reviewDateText_(data[i][C.SENT_AT]),
        rowIndex:     i + 2
      });
    }
  }
  return result;
}

/**
 * google.script.run cannot send Date objects: a single Date anywhere in the returned data makes the
 * whole result arrive as null, and the Review page then shows "No report cards in the queue".
 * Always turn sheet dates into text before returning them to a page.
 */
function reviewDateText_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'Africa/Dar_es_Salaam', 'yyyy-MM-dd HH:mm');
  return v === null || v === undefined ? '' : String(v);
}

/**
 * Approves a batch of report cards.
 * OPTIMIZED: batch write for status, approvedBy, approvedAt columns.
 */
function approveReportCardBatch(className, term) {
  requireAdmin_();
  if (!className || !term) return { approved: 0 };

  var email = Session.getActiveUser().getEmail();

  // Build set of admission numbers in this class
  var stdTd = readTabData_(TAB.STUDENTS);
  var SC = COL.STUDENTS;
  var admInClass = {};
  for (var s = 0; s < stdTd.data.length; s++) {
    if (String(stdTd.data[s][SC.CURRENT_CLASS]).trim() === className) {
      admInClass[String(stdTd.data[s][SC.ADMISSION_NO]).trim()] = true;
    }
  }

  // Same lock the sender and generation use, so approvals never collide with a send
  var lock = LockService.getScriptLock();
  try { lock.waitLock(30000); }
  catch (lockErr) { throw new Error('Another send or generation is running. Try again in a moment.'); }
  try {
  var td = readTabData_(TAB.REPORTS_QUEUE);
  var sh = td.sheet;
  var data = td.data;
  var C = COL.REPORTS_QUEUE;
  var now = new Date();
  var curYear = getCurrentAcademicYear_();

  var count = 0;
  for (var i = 0; i < data.length; i++) {
    var admNo = String(data[i][C.ADMISSION_NO]).trim();
    var rowTerm = String(data[i][C.TERM]).trim();
    var rowYear = String(data[i][C.ACADEMIC_YEAR]).trim();
    var status = String(data[i][C.STATUS]).trim();
    if (rowTerm === term && rowYear === curYear && status === 'Pending Review' && admInClass[admNo]) {
      var row = i + 2;
      sh.getRange(row, C.STATUS + 1).setValue('Approved');
      sh.getRange(row, C.APPROVED_BY + 1, 1, 2).setValues([[email, now]]);
      count++;
    }
  }

  SpreadsheetApp.flush();
  logAudit_(email, 'APPROVE_REPORTS', count + ' approved for ' + className + '/' + term);
  return { approved: count };
  } finally {
    lock.releaseLock();
  }
}


// ═══════════════════════════════════════════════════════════
//  REPORT SENDING
// ═══════════════════════════════════════════════════════════

// sendTestReportCardEmail and the batch sender live in 13_EmailSending.js

function findReportPdf_(admissionNo) {
  var td = readTabData_(TAB.REPORTS_QUEUE);
  var data = td.data;
  var C = COL.REPORTS_QUEUE;

  for (var i = data.length - 1; i >= 0; i--) {
    if (String(data[i][C.ADMISSION_NO]).trim() === String(admissionNo).trim()) {
      var url = String(data[i][C.PDF_FILE_URL]).trim();
      if (url) return url;
    }
  }
  return null;
}

/**
 * Extracts Google Drive file ID from a URL.
 */
function extractFileId_(url) {
  var match = url.match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (match) return match[1];
  match = url.match(/id=([a-zA-Z0-9_-]+)/);
  if (match) return match[1];
  return url; // fallback: assume it's already an ID
}
