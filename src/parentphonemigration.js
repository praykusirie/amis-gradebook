/**
 * ============================================================
 * ONE-TIME MIGRATION — Add ParentPhone to Students
 * ============================================================
 * Adds a ParentPhone column right after ParentEmail. Safe to
 * run once; does nothing if the column already exists.
 * ============================================================
 */
function migrateAddParentPhone() {
  var email = Session.getActiveUser().getEmail();
  var ss = getBackendSheet_();
  var sh = ss.getSheetByName('Students');
  var data = sh.getDataRange().getValues();
  var headers = data[0];

  if (headers.indexOf('ParentPhone') !== -1) {
    Logger.log('ParentPhone column already exists. Nothing to do.');
    return;
  }

  var colParentEmail = headers.indexOf('ParentEmail');
  sh.insertColumnAfter(colParentEmail + 1);
  sh.getRange(1, colParentEmail + 2).setValue('ParentPhone')
    .setFontWeight('bold').setBackground('#1a73e8').setFontColor('#ffffff');

  logAudit_(email, 'MIGRATE_PARENT_PHONE', 'ParentPhone column added to Students tab');
  Logger.log('Done. ParentPhone column added after ParentEmail.');
}