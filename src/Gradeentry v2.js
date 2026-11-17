/**
 * ============================================================
 *  gradeentry_v2.gs — safe saving + the assessment window rule
 * ============================================================
 *  1. saveNumericScoresSafe()  — one save at a time (LockService), so a mark
 *     sent twice from a phone that lost signal can never add the same row twice.
 *
 *  2. ASSESSMENT WINDOW — what teachers may enter is decided by the period the
 *     admin selected in Settings (Config > CurrentAssessmentType):
 *
 *        Admin selects   Teachers can enter
 *        Monthly         Monthly
 *        Midterm         Monthly + Midterm
 *        Endterm         Monthly + Midterm + Endterm
 *
 *     Admin accounts are never blocked.
 *     assertAssessmentOpen_() is called from saveNumericScores() itself
 *     (see the small change in gradeentry.gs), because any public function can be
 *     called straight from the browser. Checking only in the wrapper below would
 *     leave a way round the rule.
 *
 *  Errors that come from the window rule start with "[LOCKED]" so the page can
 *  tell "this period is closed" apart from "no signal" and keep the marks on the
 *  phone instead of losing them.
 * ============================================================
 */

var ASSESSMENT_ORDER = ['Monthly', 'Midterm', 'Endterm'];

/** Types teachers may enter when the admin has selected `current`. */
function assessmentTypesOpenFor_(current) {
  var i = ASSESSMENT_ORDER.indexOf(String(current || '').trim());
  if (i < 0) i = 0;                       // unknown/blank setting: only the first window
  return ASSESSMENT_ORDER.slice(0, i + 1);
}

/**
 * Throws if `assessmentType` is not a real type, or if it is still closed for
 * this user. Admins may enter any real type.
 */
function assertAssessmentOpen_(staff, assessmentType) {
  var type = String(assessmentType || '').trim();
  if (ASSESSMENT_ORDER.indexOf(type) === -1) {
    throw new Error('Unknown assessment type: ' + type);
  }
  if (staff && staff.isAdmin) return;
  var open = assessmentTypesOpenFor_(getCurrentAssessmentType_());
  if (open.indexOf(type) === -1) {
    throw new Error('[LOCKED] ' + type + ' marks are locked. They open when the admin selects ' +
                    type + ' as the current period.');
  }
}

/**
 * What the grade page needs to draw its tabs. The answer comes from the server (from the
 * signed-in user's row in the Staff tab), so the page never has to guess who is an admin.
 * Returns { current: 'Midterm', isAdmin: false, open: ['Monthly','Midterm'] }
 */
function getAssessmentWindow() {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Access denied.');
  var current = getCurrentAssessmentType_();
  return {
    current: current,
    isAdmin: !!staff.isAdmin,
    open: staff.isAdmin ? ASSESSMENT_ORDER.slice() : assessmentTypesOpenFor_(current)
  };
}

function saveNumericScoresSafe(className, subjectName, assessmentType, scores) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) {
    throw new Error('The gradebook is busy right now. Please try again in a moment.');
  }
  try {
    return saveNumericScores(className, subjectName, assessmentType, scores);
  } finally {
    lock.releaseLock();
  }
}