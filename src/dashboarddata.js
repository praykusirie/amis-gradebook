/**
 * ============================================================
 * DASHBOARD DATA FUNCTIONS
 * Called by page_dashboard.html via google.script.run
 * All data reads happen in one batch per call — no per-row reads.
 * ============================================================
 */

/**
 * Returns everything the Admin dashboard needs in one call.
 * CacheService is used so repeated loads within 5 minutes
 * don't re-read the full spreadsheet.
 */
function getAdminDashboardData() {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.isAdmin) throw new Error('Admin access required.');

  var cacheKey = 'admin_dashboard_' + email;
  var cache    = CacheService.getScriptCache();
  var cached   = cache.get(cacheKey);
  if (cached) return JSON.parse(cached);

  var ss = getBackendSheet_();

  // ── Config ─────────────────────────────────────────────────
  var cfg  = ss.getSheetByName('Config').getDataRange().getValues();
  var currentTerm = '', academicYear = '';
  cfg.forEach(function(row) {
    if (row[0] === 'CurrentTerm')  currentTerm  = row[1];
    if (row[0] === 'AcademicYear') academicYear = row[1];
  });

  // ── Students: count per class ───────────────────────────────
  var studData = ss.getSheetByName('Students').getDataRange().getValues();
  var sh       = studData[0];
  var colClass  = sh.indexOf('CurrentClass');
  var colStatus = sh.indexOf('Status');
  var colTrack  = sh.indexOf('Track');

  var countByClass = {};
  var total = 0;
  for (var i = 1; i < studData.length; i++) {
    if (studData[i][colStatus] !== 'Active') continue;
    var cls = studData[i][colClass];
    countByClass[cls] = (countByClass[cls] || 0) + 1;
    total++;
  }

  // ── Classes ─────────────────────────────────────────────────
  var clsData = ss.getSheetByName('Classes').getDataRange().getValues();
  var ch = clsData[0];
  var colCName   = ch.indexOf('ClassName');
  var colTrackC  = ch.indexOf('Track');
  var colTeacher = ch.indexOf('HomeroomTeacher');
  var colActive  = ch.indexOf('Active');

  var classes = [];
  var activeClassCount = 0;
  for (var i = 1; i < clsData.length; i++) {
    if (String(clsData[i][colActive]).toUpperCase() !== 'TRUE') continue;
    var cName = clsData[i][colCName];
    activeClassCount++;
    classes.push({
      className:      cName,
      track:          clsData[i][colTrackC],
      homeroomTeacher:clsData[i][colTeacher],
      studentCount:   countByClass[cName] || 0,
      gradesProgress: 0 // computed below for Numeric classes
    });
  }

  // ── Grade progress: % of Monthly scores entered (Numeric only) ─
  var scoreData = ss.getSheetByName('Scores_Numeric').getDataRange().getValues();
  var nh = scoreData[0];
  var nColClass = nh.indexOf('ClassName');
  var nColType  = nh.indexOf('AssessmentType');
  var nColTerm  = nh.indexOf('Term');
  var nColYear  = nh.indexOf('AcademicYear');

  var monthlyByClass = {};
  for (var i = 1; i < scoreData.length; i++) {
    if (scoreData[i][nColType] !== 'Monthly') continue;
    if (scoreData[i][nColTerm] !== currentTerm) continue;
    if (scoreData[i][nColYear] !== academicYear) continue;
    var c = scoreData[i][nColClass];
    monthlyByClass[c] = (monthlyByClass[c] || 0) + 1;
  }

  classes.forEach(function(c) {
    if (c.track !== 'Numeric' || !c.studentCount) return;
    var entered = monthlyByClass[c.className] || 0;
    var expected = c.studentCount * 7; // 7 subjects
    c.gradesProgress = Math.min(100, Math.round(entered / expected * 100));
  });

  // ── Recent audit log (last 12 entries) ─────────────────────
  var auditData = ss.getSheetByName('Audit_Log').getDataRange().getValues();
  var ah = auditData[0];
  var aColTs     = ah.indexOf('Timestamp');
  var aColEmail  = ah.indexOf('UserEmail');
  var aColAction = ah.indexOf('Action');

  var activity = [];
  for (var i = auditData.length - 1; i >= 1 && activity.length < 12; i--) {
    activity.push({
      timestamp: String(auditData[i][aColTs]),
      email:     auditData[i][aColEmail],
      action:    auditData[i][aColAction]
    });
  }

  var result = {
    totalStudents:  total,
    totalClasses:   activeClassCount,
    currentTerm:    currentTerm,
    academicYear:   academicYear,
    classes:        classes,
    recentActivity: activity
  };

  // Cache for 5 minutes
  cache.put(cacheKey, JSON.stringify(result), 300);
  return result;
}

/**
 * Returns the homeroom teacher dashboard data.
 */
function getHomeroomDashboardData() {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Active staff account required.');

  var myClass = staff.homeroomClass;
  if (!myClass) return { studentCount: 0, className: 'your class', currentTerm: getCurrentTerm_(), gradesProgress: 0 };

  var term = getCurrentTerm_();
  var year = getCurrentAcademicYear_();
  var ss   = getBackendSheet_();

  // Student count
  var studData  = ss.getSheetByName('Students').getDataRange().getValues();
  var sh        = studData[0];
  var colClass  = sh.indexOf('CurrentClass');
  var colStatus = sh.indexOf('Status');
  var count     = 0;
  for (var i = 1; i < studData.length; i++) {
    if (studData[i][colClass] === myClass && studData[i][colStatus] === 'Active') count++;
  }

  // Grade progress
  var scoreData = ss.getSheetByName('Scores_Numeric').getDataRange().getValues();
  var nh = scoreData[0];
  var nColClass = nh.indexOf('ClassName');
  var nColType  = nh.indexOf('AssessmentType');
  var nColTerm  = nh.indexOf('Term');
  var nColYear  = nh.indexOf('AcademicYear');
  var monthlyEntered = 0;
  for (var i = 1; i < scoreData.length; i++) {
    if (scoreData[i][nColClass] === myClass && scoreData[i][nColType]==='Monthly' &&
        scoreData[i][nColTerm]===term && scoreData[i][nColYear]===year) {
      monthlyEntered++;
    }
  }
  var expected = count * 7;
  var progress = expected > 0 ? Math.min(100, Math.round(monthlyEntered / expected * 100)) : 0;

  return { studentCount: count, className: myClass, currentTerm: term, gradesProgress: progress };
}

/**
 * Invalidates the admin dashboard cache (called after any write operation
 * so the next dashboard load reflects the change).
 */
function invalidateAdminDashboardCache_() {
  try {
    var email = Session.getActiveUser().getEmail();
    CacheService.getScriptCache().remove('admin_dashboard_' + email);
  } catch(e) {}
}

/**
 * For the current person's dashboard: for every Academic subject
 * they teach (via Staff_Subjects), returns the top 5 students in
 * that subject+class by average score this term. This lets a
 * subject teacher immediately see who's excelling in what they
 * personally teach — not the whole class's overall ranking.
 */
function getMyTopStudentsBySubject() {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Active staff account required.');
  if (staff.isAdmin) return []; // Admin already sees school-wide data elsewhere

  // FIX: getSubjectsForTrack_() returns plain strings, not objects — removed .map(s => s.name)
  var academicSubjects = getSubjectsForTrack_('Numeric', 'Academic');
  var myAssignments = getStaffAssignments_(email).filter(function(a) {
    return academicSubjects.indexOf(a.subjectName) !== -1;
  });

  if (!myAssignments.length) return [];

  var term = getCurrentTerm_();
  var year = getCurrentAcademicYear_();
  var ss   = getBackendSheet_();
  var scoreSh = ss.getSheetByName('Scores_Numeric');
  var scoreData = scoreSh.getDataRange().getValues();
  var sh = scoreData[0];
  var colAdm = sh.indexOf('AdmissionNo'), colCls = sh.indexOf('ClassName'), colSubj = sh.indexOf('SubjectName');
  var colYear= sh.indexOf('AcademicYear'), colTerm = sh.indexOf('Term'), colType = sh.indexOf('AssessmentType');
  var colScore = sh.indexOf('Score');

  var studentSh = ss.getSheetByName('Students');
  var studentData = studentSh.getDataRange().getValues();
  var stH = studentData[0];
  var stColAdm = stH.indexOf('AdmissionNo'), stColFirst = stH.indexOf('FirstName'), stColLast = stH.indexOf('LastName');
  var nameByAdm = {};
  for (var i = 1; i < studentData.length; i++) {
    nameByAdm[studentData[i][stColAdm]] = studentData[i][stColFirst] + ' ' + studentData[i][stColLast];
  }

  var results = [];

  myAssignments.forEach(function(assignment) {
    var perStudentScores = {}; // admissionNo -> [scores across Monthly/Midterm/Endterm]

    for (var i = 1; i < scoreData.length; i++) {
      if (scoreData[i][colCls] === assignment.className &&
          scoreData[i][colSubj] === assignment.subjectName &&
          scoreData[i][colYear] === year && scoreData[i][colTerm] === term) {
        var adm = scoreData[i][colAdm];
        if (!perStudentScores[adm]) perStudentScores[adm] = [];
        perStudentScores[adm].push(scoreData[i][colScore]);
      }
    }

    var ranked = Object.keys(perStudentScores).map(function(adm) {
      var avg = averageScores_(perStudentScores[adm]);
      return { admissionNo: adm, name: nameByAdm[adm] || adm, average: avg };
    }).filter(function(s) { return s.average !== null; })
      .sort(function(a, b) { return b.average - a.average; })
      .slice(0, 5);

    if (ranked.length) {
      results.push({ className: assignment.className, subjectName: assignment.subjectName, topStudents: ranked });
    }
  });

  return results;
}