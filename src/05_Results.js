/**
 * ============================================================
 *  05_Results.gs — Results Summary (Fixed + Skill-Track Support)
 * ============================================================
 *  FIXES:
 *  1. Removed .map(function(s){ return s.name; }) from
 *     getSubjectsForTrack_() — it already returns plain strings.
 *  2. Admin now sees ALL classes (including early years) in the
 *     results dropdown — not just Numeric track.
 *  3. getResultsSummary() now handles Skill-3 and Skill-4 classes
 *     returning competency ratings instead of numeric scores.
 * ============================================================
 */

// ═══════════════════════════════════════════════════════════
//  RESULTS CLASSES (for dropdown)
// ═══════════════════════════════════════════════════════════

/**
 * Returns classes the current user can view results for.
 * Returns PLAIN STRINGS (class names).
 *
 * Admin: ALL active classes (Numeric + Skill-3 + Skill-4).
 * Non-admin: classes they teach or manage, limited to those
 *   with scores (Numeric via assignments, Skill via managed).
 */
function getResultsClasses() {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Active staff account required.');

  // Admin: ALL active classes — Numeric, Skill-3, Skill-4
  if (staff.isAdmin) return getAllActiveClasses_().sort();

  // Non-admin: Numeric classes they're assigned to + Skill classes they manage
  var allClasses = getAllActiveClasses_();
  var seen = {};
  var result = [];

  // Numeric classes from subject assignments
  var assignments = getStaffAssignments_(email);
  for (var a = 0; a < assignments.length; a++) {
    var cn = assignments[a].className;
    if (!seen[cn] && allClasses.indexOf(cn) !== -1) {
      seen[cn] = true;
      result.push(cn);
    }
  }

  // Managed classes (homeroom / assistant) — includes Skill-track classes
  var managed = getMyManagedClasses_(email, staff);
  for (var m = 0; m < managed.length; m++) {
    if (!seen[managed[m]] && allClasses.indexOf(managed[m]) !== -1) {
      seen[managed[m]] = true;
      result.push(managed[m]);
    }
  }

  return result.sort();
}


// ═══════════════════════════════════════════════════════════
//  RESULTS SUMMARY (Numeric + Skill)
// ═══════════════════════════════════════════════════════════

/**
 * Returns a results summary for a class.
 * - Numeric track: subject averages, grades, rankings (as before).
 * - Skill-3 / Skill-4 track: competency ratings per student.
 *
 * The response includes a `track` field so the HTML knows which
 * rendering mode to use.
 */
function getResultsSummary(className) {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Active staff account required.');

  var classInfo = lookupClass_(className);
  if (!classInfo) throw new Error('Class not found: ' + className);

  var term = getCurrentTerm_();
  var year = getCurrentAcademicYear_();

  // Route to the correct handler based on track
  if (classInfo.track === 'Numeric') {
    return getNumericResultsSummary_(className, classInfo, term, year);
  } else if (classInfo.track === 'Skill-3' || classInfo.track === 'Skill-4') {
    return getSkillResultsSummary_(className, classInfo, term, year);
  } else {
    throw new Error(className + ' has an unrecognized track: ' + classInfo.track);
  }
}


// ─────────────────────────────────────────────────────────
//  NUMERIC RESULTS (Year 1–6)
// ─────────────────────────────────────────────────────────

function getNumericResultsSummary_(className, classInfo, term, year) {
  var students = getActiveStudentsInClass_(className);

  // getSubjectsForTrack_ already returns plain strings — NO .map(s => s.name)
  var subjects = getSubjectsForTrack_('Numeric', 'Academic');

  if (students.length === 0) {
    return { className: className, track: 'Numeric', term: term, year: year, subjects: subjects, students: [] };
  }

  var allScores = loadAllNumericScoresForClass_(className, year, term);

  var studentResults = students.map(function(s) {
    var subjectResults = {};
    var subjectAverages = [];
    var hasAnyScore = false;

    subjects.forEach(function(subj) {
      var monthly = allScores[s.admissionNo + '|||' + subj + '|||Monthly'];
      var midterm = allScores[s.admissionNo + '|||' + subj + '|||Midterm'];
      var endterm = allScores[s.admissionNo + '|||' + subj + '|||Endterm'];

      var scores = [monthly, midterm, endterm];
      var available = scores.filter(function(v) { return v !== undefined && v !== ''; });
      var avg = averageScores_(available);
      var partial = available.length > 0 && available.length < 3;

      if (avg !== null) hasAnyScore = true;

      subjectResults[subj] = {
        monthly: monthly !== undefined ? monthly : null,
        midterm: midterm !== undefined ? midterm : null,
        endterm: endterm !== undefined ? endterm : null,
        average: avg,
        grade:   avg !== null ? scoreToGrade_(Math.round(avg)) : '—',
        partial: partial
      };

      if (avg !== null) subjectAverages.push(avg);
    });

    var overallAvg = subjectAverages.length > 0
      ? subjectAverages.reduce(function(a, b) { return a + b; }, 0) / subjectAverages.length
      : null;

    return {
      admissionNo: s.admissionNo, firstName: s.firstName, lastName: s.lastName,
      subjectResults: subjectResults,
      overallAverage: overallAvg !== null ? parseFloat(overallAvg.toFixed(2)) : null,
      overallGrade: overallAvg !== null ? scoreToGrade_(Math.round(overallAvg)) : '—',
      hasAnyScore: hasAnyScore,
      position: null
    };
  });

  // Rank students by overall average
  var ranked = studentResults.filter(function(s) { return s.overallAverage !== null; })
    .sort(function(a, b) { return b.overallAverage - a.overallAverage; });
  var unranked = studentResults.filter(function(s) { return s.overallAverage === null; });

  var position = 1;
  for (var i = 0; i < ranked.length; i++) {
    if (i > 0 && ranked[i].overallAverage === ranked[i - 1].overallAverage) {
      ranked[i].position = ranked[i - 1].position;
    } else {
      ranked[i].position = position;
    }
    position++;
  }
  unranked.forEach(function(s) { s.position = null; });

  return {
    className: className,
    track: 'Numeric',
    term: term,
    year: year,
    subjects: subjects,
    students: ranked.concat(unranked)
  };
}


// ─────────────────────────────────────────────────────────
//  SKILL RESULTS (Nursery, Junior, Senior A/B)
// ─────────────────────────────────────────────────────────

function getSkillResultsSummary_(className, classInfo, term, year) {
  var track = classInfo.track;
  var students = getActiveStudentsInClass_(className);

  // getSubjectsForTrack_ already returns plain strings
  var competencies = getSubjectsForTrack_(track, 'Competency');
  var ratingOptions = track === 'Skill-4' ? SKILL4_RATINGS : SKILL3_RATINGS;

  if (students.length === 0) {
    return {
      className: className, track: track, term: term, year: year,
      competencies: competencies, ratingOptions: ratingOptions, students: []
    };
  }

  // Load all existing skill ratings for this class
  var existing = loadExistingSkillRatings_(className, year, term);

  var studentResults = students.map(function(s) {
    var ratings = {};
    var hasAnyRating = false;
    var ratingCounts = {};

    // Initialize counts for summary
    ratingOptions.forEach(function(r) { ratingCounts[r] = 0; });

    competencies.forEach(function(comp) {
      var key = s.admissionNo + '|||' + comp;
      var rating = existing[key] || '';
      ratings[comp] = rating;
      if (rating) {
        hasAnyRating = true;
        if (ratingCounts[rating] !== undefined) ratingCounts[rating]++;
      }
    });

    // Calculate a summary: which rating is most common for this student
    var totalRated = 0;
    var bestRating = '';
    var bestCount = 0;
    ratingOptions.forEach(function(r) {
      totalRated += ratingCounts[r];
      if (ratingCounts[r] > bestCount) {
        bestCount = ratingCounts[r];
        bestRating = r;
      }
    });

    return {
      admissionNo: s.admissionNo,
      firstName: s.firstName,
      lastName: s.lastName,
      ratings: ratings,
      hasAnyRating: hasAnyRating,
      ratingCounts: ratingCounts,
      totalRated: totalRated,
      totalCompetencies: competencies.length,
      predominantRating: bestRating
    };
  });

  // Sort: students with ratings first (alphabetical), then without
  var rated = studentResults.filter(function(s) { return s.hasAnyRating; })
    .sort(function(a, b) { return (a.firstName + a.lastName).localeCompare(b.firstName + b.lastName); });
  var unrated = studentResults.filter(function(s) { return !s.hasAnyRating; })
    .sort(function(a, b) { return (a.firstName + a.lastName).localeCompare(b.firstName + b.lastName); });

  return {
    className: className,
    track: track,
    term: term,
    year: year,
    competencies: competencies,
    ratingOptions: ratingOptions,
    students: rated.concat(unrated)
  };
}


// ═══════════════════════════════════════════════════════════
//  HELPER: Load all numeric scores for a class
// ═══════════════════════════════════════════════════════════

function loadAllNumericScoresForClass_(className, year, term) {
  var ss   = getBackendSheet_();
  var sh   = ss.getSheetByName('Scores_Numeric');
  var data = sh.getDataRange().getValues();
  var h    = data[0];
  var colAdm   = h.indexOf('AdmissionNo'),  colClass = h.indexOf('ClassName');
  var colSubj  = h.indexOf('SubjectName'),   colYear  = h.indexOf('AcademicYear');
  var colTerm  = h.indexOf('Term'),           colType  = h.indexOf('AssessmentType');
  var colScore = h.indexOf('Score');

  var result = {};
  var adms = {};
  getActiveStudentsInClass_(className).forEach(function (s) { adms[s.admissionNo] = true; });
  // two passes: marks saved under an earlier class first, then the current class overwrites them
  for (var pass = 0; pass < 2; pass++) {
    for (var i = 1; i < data.length; i++) {
      if (data[i][colYear] !== year || data[i][colTerm] !== term) continue;
      if (String(data[i][colScore]).trim() === '') continue;
      var inClass = data[i][colClass] === className;
      if (pass === 0 ? (inClass || !adms[String(data[i][colAdm]).trim()]) : !inClass) continue;
      var key = String(data[i][colAdm]).trim() + '|||' + data[i][colSubj] + '|||' + data[i][colType];
      result[key] = data[i][colScore];
    }
  }
  return result;
}