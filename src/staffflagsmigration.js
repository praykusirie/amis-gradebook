/**
 * ============================================================
 * ONE-TIME MIGRATION — Staff Role → Flag-based Schema
 * ============================================================
 * Converts the Staff tab from a single "Role" column into
 * independent capability flags: IsAdmin, IsHomeroom, IsCPA.
 * This allows any combination — a person can be Admin AND
 * Homeroom AND teach subjects in other classes simultaneously.
 *
 * OLD headers: SchoolEmail | FullName | Role | HomeroomClass | Active
 * NEW headers: SchoolEmail | FullName | IsAdmin | IsHomeroom | HomeroomClass | IsCPA | Active
 *
 * Run ONCE. Safe to re-run — it detects if already migrated
 * and does nothing.
 * ============================================================
 */
function migrateStaffToFlags() {
  var ss = getBackendSheet_();
  var sh = ss.getSheetByName('Staff');
  var data = sh.getDataRange().getValues();
  var headers = data[0];

  if (headers.indexOf('IsAdmin') !== -1) {
    Logger.log('Staff sheet already uses the flag-based schema. Nothing to do.');
    return;
  }

  var colEmail = headers.indexOf('SchoolEmail');
  var colName  = headers.indexOf('FullName');
  var colRole  = headers.indexOf('Role');
  var colHomeroomClass = headers.indexOf('HomeroomClass');
  var colActive = headers.indexOf('Active');

  var newRows = [];
  for (var i = 1; i < data.length; i++) {
    if (!data[i][colEmail]) continue;
    var role = String(data[i][colRole] || '').trim();
    var isAdmin    = role === 'Admin';
    var isHomeroom = (role === 'Homeroom' || role === 'Homeroom+Subject');
    var isCPA      = role === 'CPA';

    newRows.push([
      data[i][colEmail],
      data[i][colName],
      isAdmin    ? 'TRUE' : 'FALSE',
      isHomeroom ? 'TRUE' : 'FALSE',
      data[i][colHomeroomClass] || '',
      isCPA      ? 'TRUE' : 'FALSE',
      String(data[i][colActive]).toUpperCase() === 'TRUE' ? 'TRUE' : 'FALSE'
    ]);
  }

  sh.clearContents();
  var newHeaders = ['SchoolEmail', 'FullName', 'IsAdmin', 'IsHomeroom', 'HomeroomClass', 'IsCPA', 'Active'];
  sh.getRange(1, 1, 1, newHeaders.length)
    .setValues([newHeaders])
    .setFontWeight('bold')
    .setBackground('#1a73e8')
    .setFontColor('#ffffff');
  sh.setFrozenRows(1);

  if (newRows.length) {
    sh.getRange(2, 1, newRows.length, newHeaders.length).setValues(newRows);
  }
  sh.autoResizeColumns(1, newHeaders.length);

  logAudit_(Session.getActiveUser().getEmail(), 'MIGRATE_STAFF_FLAGS', newRows.length + ' staff migrated to flag-based schema');
  Logger.log('Migrated ' + newRows.length + ' staff records.');
  Logger.log('Every existing Admin, Homeroom, Subject, and CPA account is preserved with equivalent flags.');
  Logger.log('You can now edit any staff member to ALSO be Homeroom + Subject + CPA in any combination.');
}