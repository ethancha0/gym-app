// This file is required for Expo/React Native SQLite migrations - https://orm.drizzle.team/quick-sqlite/expo

import journal from './meta/_journal.json';
import m0000 from './0000_init.sql';
import m0001 from './0001_add_users.sql';
import m0002 from './0002_add_users_signed_in.sql';
import m0003 from './0003_add_set_notes.sql';
import m0004 from './0004_csv_import_fields.sql';
import m0005 from './0005_sheets_sync.sql';
import m0006 from './0006_set_effort.sql';
import m0007 from './0007_set_focus.sql';

  export default {
    journal,
    migrations: {
      m0000,
m0001,
m0002,
m0003,
m0004,
m0005,
m0006,
m0007
    }
  }
  