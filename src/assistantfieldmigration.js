/**
 * ============================================================
 * ONE-TIME MIGRATION — Assistant Teacher becomes a Staff field
 * ============================================================
 * Assistant Teacher was briefly modeled as a Staff_Subjects row
 * using a pseudo-subject marker ("Assistant Teacher"). That was
 * wrong: it's a 1:1 relationship exactly like HomeroomClass, so
 * it belongs on the Staff row itself, not in a many-to-many
 * assignment table. This migration:
 *   1. Adds an "AssistantClass" column to the Staff tab.
 *   2. Finds any old "Assistant Teacher" rows in Staff_Subjects,
 *      copies the first one found per teacher into their new
 *      AssistantClass field, and deletes those rows.
 *
 * Safe to run once. Re-running does nothing if AssistantClass
 * already exists.
 * ============================================================
 */
function migrateAssistantTeacherField() {
  var email = Session.getActiveUser().getEmail();
  var ss = getBackendSheet_();
  var staffSh = ss.getSheetByName('Staff');
  var staffData = staffSh.getDataRange().getValues();
  var headers = staffData[0];

  if (headers.indexOf('AssistantClass') !== -1) {
    Logger.log('AssistantClass column already exists. Nothing to do.');
    return;
  }

  // Add the new column right after HomeroomClass for readability
  var colHomeroomClass = headers.indexOf('HomeroomClass');
  var insertAt = colHomeroomClass + 2; // 1-indexed column right after HomeroomClass
  staffSh.insertColumnAfter(colHomeroomClass + 1);
  staffSh.getRange(1, insertAt).setValue('AssistantClass')
    .setFontWeight('bold').setBackground('#1a73e8').setFontColor('#ffffff');

  // Re-read headers after the insert
  staffData = staffSh.getDataRange().getValues();
  headers = staffData[0];
  var colEmail = headers.indexOf('SchoolEmail');
  var colAssist = headers.indexOf('AssistantClass');

  // Pull any old marker-based assignments from Staff_Subjects
  var assignSh = ss.getSheetByName('Staff_Subjects');
  var assignData = assignSh.getDataRange().getValues();
  var oldAssistantByEmail = {};
  var rowsToDelete = [];

  for (var i = 1; i < assignData.length; i++) {
    if (assignData[i][1] === 'Assistant Teacher') {
      var teacherEmail = String(assignData[i][0]).toLowerCase();
      if (!oldAssistantByEmail[teacherEmail]) {
        oldAssistantByEmail[teacherEmail] = assignData[i][2]; // className
      }
      rowsToDelete.push(i + 1);
    }
  }

  // Write each found assistant-class onto the matching Staff row
  var migratedCount = 0;
  for (var i = 1; i < staffData.length; i++) {
    var staffEmail = String(staffData[i][colEmail]).toLowerCase();
    if (oldAssistantByEmail[staffEmail]) {
      staffSh.getRange(i + 1, colAssist).setValue(oldAssistantByEmail[staffEmail]);
      migratedCount++;
    }
  }

  // Delete the old marker rows, bottom-up so indices stay valid
  rowsToDelete.sort(function(a, b) { return b - a; });
  rowsToDelete.forEach(function(rowNum) { assignSh.deleteRow(rowNum); });

  logAudit_(email, 'MIGRATE_ASSISTANT_FIELD',
    'AssistantClass column added; ' + migratedCount + ' staff migrated from Staff_Subjects marker; ' + rowsToDelete.length + ' old marker rows removed');

  Logger.log('Done. AssistantClass column added.');
  Logger.log(migratedCount + ' staff member(s) had their Assistant Teacher class carried over.');
  Logger.log(rowsToDelete.length + ' old marker row(s) removed from Staff_Subjects.');
}