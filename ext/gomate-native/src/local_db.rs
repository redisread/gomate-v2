//! Local SQLite store backing the shared local-store layer (task #76).
//!
//! One database file per signed-in user under the app's private data
//! directory: `<dir>/<user_id>.sqlite`. It holds a single table:
//!
//! ```sql
//! CREATE TABLE records (
//!   ns TEXT NOT NULL,
//!   k  TEXT NOT NULL,
//!   v  TEXT NOT NULL,
//!   PRIMARY KEY (ns, k)
//! ) WITHOUT ROWID;
//! ```
//!
//! `ns` is the logical table name of the TypeScript layer, `k` the ordered
//! key and `v` a JSON document. Ordering and indexing rules live in
//! `packages/app/src/local-store/keys.ts`; this module only offers ordered
//! scans, atomic batches and per-user file lifecycle.

use nsh_core::prelude::*;
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::Value;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, OnceLock};

pub const DEFAULT_SCAN_LIMIT: u32 = 500;
const MAX_SCAN_LIMIT: u32 = 50_000;
const MAX_NAMESPACE_LEN: usize = 64;
const MAX_KEY_LEN: usize = 512;
const MAX_USER_ID_LEN: usize = 128;

/// Options of a key scan. Absent bounds are open; `limit` defaults to 500 and
/// is capped at 50000, so one call is a page — callers needing every record
/// continue with `start` (ascending) or `end` (descending) from the last key.
#[derive(Debug, Clone, Default, JsObject)]
pub struct ScanOptions {
    /// Keep keys that start with this prefix.
    pub prefix: Option<String>,
    /// Inclusive lower bound on the key.
    pub start: Option<String>,
    /// Exclusive upper bound on the key.
    pub end: Option<String>,
    /// Return keys in descending order instead of ascending.
    #[prop(default)]
    pub reverse: bool,
    /// Maximum number of records to return.
    pub limit: Option<u32>,
}

/// One stored record: its key and its JSON text.
#[derive(Debug, Clone, PartialEq, Eq, JsObject)]
pub struct ScanRecord {
    pub key: String,
    pub value: String,
}

fn db_error(err: rusqlite::Error) -> String {
    format!("LocalDb: database error ({err})")
}

fn not_open() -> String {
    "LocalDb: database is not open".to_string()
}

fn check_namespace(ns: &str) -> Result<(), String> {
    if ns.is_empty() || ns.len() > MAX_NAMESPACE_LEN || ns.chars().any(char::is_control) {
        return Err("LocalDb: invalid namespace".to_string());
    }
    Ok(())
}

fn check_key(key: &str) -> Result<(), String> {
    if key.is_empty() || key.len() > MAX_KEY_LEN || key.chars().any(char::is_control) {
        return Err("LocalDb: invalid key".to_string());
    }
    Ok(())
}

/// User ids become file names, so only a conservative ASCII set is accepted.
/// This relies on the auth provider issuing ids from `[A-Za-z0-9_-]` (Better
/// Auth's generated ids are alphanumeric); if that ever changes, hash or
/// encode the id before using it as a file name instead of widening this set.
fn check_user_id(user_id: &str) -> Result<(), String> {
    let valid = !user_id.is_empty()
        && user_id.len() <= MAX_USER_ID_LEN
        && user_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if !valid {
        return Err("LocalDb: invalid user id".to_string());
    }
    Ok(())
}

#[cfg(unix)]
fn create_private_dir(dir: &Path) -> io::Result<()> {
    use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
    fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(dir)?;
    // `mode` only applies to directories this call created; tighten a
    // directory that already existed with looser permissions.
    fs::set_permissions(dir, fs::Permissions::from_mode(0o700))
}

#[cfg(not(unix))]
fn create_private_dir(dir: &Path) -> io::Result<()> {
    fs::create_dir_all(dir)
}

/// Creates the database file owner-only (`0600`) before SQLite opens it, so
/// the WAL and shared-memory files SQLite creates alongside inherit the same
/// mode, and tightens a file left by an earlier run.
#[cfg(unix)]
fn prepare_database_file(path: &Path) -> Result<(), String> {
    use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
    fs::OpenOptions::new()
        .write(true)
        .create(true)
        .mode(0o600)
        .open(path)
        .map_err(|err| format!("LocalDb: cannot create database file ({err})"))?;
    fs::set_permissions(path, fs::Permissions::from_mode(0o600))
        .map_err(|err| format!("LocalDb: cannot secure database file ({err})"))
}

#[cfg(not(unix))]
fn prepare_database_file(_path: &Path) -> Result<(), String> {
    Ok(())
}

fn database_files(path: &Path) -> [PathBuf; 3] {
    let mut wal = path.as_os_str().to_os_string();
    wal.push("-wal");
    let mut shm = path.as_os_str().to_os_string();
    shm.push("-shm");
    [path.to_path_buf(), PathBuf::from(wal), PathBuf::from(shm)]
}

fn remove_database_files(path: &Path) -> io::Result<()> {
    for file in database_files(path) {
        match fs::remove_file(&file) {
            Ok(()) => {}
            Err(err) if err.kind() == io::ErrorKind::NotFound => {}
            Err(err) => return Err(err),
        }
    }
    Ok(())
}

/// Removes the database files of every other user: a device keeps only the
/// signed-in user's cache. Runs when a user's store is opened.
fn remove_other_users(dir: &Path, keep_user_id: &str) -> Result<(), String> {
    let entries =
        fs::read_dir(dir).map_err(|err| format!("LocalDb: cannot read data directory ({err})"))?;
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(name) = name.to_str() else { continue };
        let Some(dot) = name.find(".sqlite") else {
            continue;
        };
        let rest = &name[dot..];
        if rest != ".sqlite" && rest != ".sqlite-wal" && rest != ".sqlite-shm" {
            continue;
        }
        if &name[..dot] == keep_user_id {
            continue;
        }
        match fs::remove_file(entry.path()) {
            Ok(()) => {}
            Err(err) if err.kind() == io::ErrorKind::NotFound => {}
            Err(err) => {
                return Err(format!(
                    "LocalDb: cannot remove another user's database ({err})"
                ));
            }
        }
    }
    Ok(())
}

/// One open per-user database file. Every method validates its inputs before
/// touching SQLite.
pub struct Store {
    conn: Connection,
    path: PathBuf,
}

impl Store {
    pub fn open(dir: &Path, user_id: &str) -> Result<Self, String> {
        check_user_id(user_id)?;
        create_private_dir(dir)
            .map_err(|err| format!("LocalDb: cannot create data directory ({err})"))?;
        remove_other_users(dir, user_id)?;
        let path = dir.join(format!("{user_id}.sqlite"));
        prepare_database_file(&path)?;
        let conn = Connection::open(&path)
            .map_err(|err| format!("LocalDb: cannot open database ({err})"))?;
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;\
             PRAGMA synchronous = FULL;\
             PRAGMA busy_timeout = 5000;",
        )
        .map_err(db_error)?;
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS records (\
               ns TEXT NOT NULL,\
               k TEXT NOT NULL,\
               v TEXT NOT NULL,\
               PRIMARY KEY (ns, k)\
             ) WITHOUT ROWID;",
        )
        .map_err(db_error)?;
        Ok(Store { conn, path })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn get(&self, ns: &str, key: &str) -> Result<Option<String>, String> {
        check_namespace(ns)?;
        check_key(key)?;
        self.conn
            .query_row(
                "SELECT v FROM records WHERE ns = ?1 AND k = ?2",
                params![ns, key],
                |row| row.get::<_, String>(0),
            )
            .optional()
            .map_err(db_error)
    }

    pub fn put(&self, ns: &str, key: &str, value: &str) -> Result<(), String> {
        check_namespace(ns)?;
        check_key(key)?;
        self.conn
            .execute(
                "INSERT INTO records (ns, k, v) VALUES (?1, ?2, ?3)\
                 ON CONFLICT(ns, k) DO UPDATE SET v = excluded.v",
                params![ns, key, value],
            )
            .map(|_| ())
            .map_err(db_error)
    }

    pub fn delete(&self, ns: &str, key: &str) -> Result<(), String> {
        check_namespace(ns)?;
        check_key(key)?;
        self.conn
            .execute(
                "DELETE FROM records WHERE ns = ?1 AND k = ?2",
                params![ns, key],
            )
            .map(|_| ())
            .map_err(db_error)
    }

    pub fn clear(&self) -> Result<(), String> {
        self.conn
            .execute("DELETE FROM records", [])
            .map(|_| ())
            .map_err(db_error)
    }

    pub fn scan(&self, ns: &str, options: &ScanOptions) -> Result<Vec<ScanRecord>, String> {
        check_namespace(ns)?;
        let lower = combine_bound(
            options.prefix.clone(),
            options.start.clone(),
            BoundSide::Lower,
        );
        let upper = combine_bound(
            options.prefix.as_ref().map(|prefix| {
                // Every string with this prefix sorts below `prefix + U+10FFFF`.
                let mut bound = prefix.clone();
                bound.push('\u{10FFFF}');
                bound
            }),
            options.end.clone(),
            BoundSide::Upper,
        );
        if let (Some(lower), Some(upper)) = (&lower, &upper) {
            if lower >= upper {
                return Ok(Vec::new());
            }
        }
        let mut sql = String::from("SELECT k, v FROM records WHERE ns = ?1");
        let mut binds: Vec<String> = vec![ns.to_string()];
        if let Some(lower) = &lower {
            sql.push_str(&format!(" AND k >= ?{}", binds.len() + 1));
            binds.push(lower.clone());
        }
        if let Some(upper) = &upper {
            sql.push_str(&format!(" AND k < ?{}", binds.len() + 1));
            binds.push(upper.clone());
        }
        sql.push_str(if options.reverse {
            " ORDER BY k DESC"
        } else {
            " ORDER BY k ASC"
        });
        let limit = options
            .limit
            .unwrap_or(DEFAULT_SCAN_LIMIT)
            .min(MAX_SCAN_LIMIT);
        sql.push_str(&format!(" LIMIT {limit}"));
        let mut statement = self.conn.prepare(&sql).map_err(db_error)?;
        let rows = statement
            .query_map(rusqlite::params_from_iter(binds.iter()), |row| {
                Ok(ScanRecord {
                    key: row.get(0)?,
                    value: row.get(1)?,
                })
            })
            .map_err(db_error)?;
        let mut records = Vec::new();
        for row in rows {
            records.push(row.map_err(db_error)?);
        }
        Ok(records)
    }

    /// Applies a JSON array of `{ "op": "put", "table", "key", "value" }` and
    /// `{ "op": "del", "table", "key" }` entries in one transaction.
    pub fn batch(&mut self, ops_json: &str) -> Result<(), String> {
        let parsed: Value = serde_json::from_str(ops_json)
            .map_err(|_| "LocalDb: batch is not valid JSON".to_string())?;
        let ops = parsed
            .as_array()
            .ok_or_else(|| "LocalDb: batch must be a JSON array".to_string())?;
        let tx = self.conn.transaction().map_err(db_error)?;
        for op in ops {
            let action = op
                .get("op")
                .and_then(Value::as_str)
                .ok_or_else(|| "LocalDb: batch entry has no op".to_string())?;
            let ns = op
                .get("table")
                .and_then(Value::as_str)
                .ok_or_else(|| "LocalDb: batch entry has no table".to_string())?;
            let key = op
                .get("key")
                .and_then(Value::as_str)
                .ok_or_else(|| "LocalDb: batch entry has no key".to_string())?;
            check_namespace(ns)?;
            check_key(key)?;
            match action {
                "put" => {
                    let value = op
                        .get("value")
                        .ok_or_else(|| "LocalDb: batch put has no value".to_string())?;
                    let text = serde_json::to_string(value)
                        .map_err(|_| "LocalDb: batch value is not serializable".to_string())?;
                    tx.execute(
                        "INSERT INTO records (ns, k, v) VALUES (?1, ?2, ?3)\
                         ON CONFLICT(ns, k) DO UPDATE SET v = excluded.v",
                        params![ns, key, text],
                    )
                    .map_err(db_error)?;
                }
                "del" => {
                    tx.execute(
                        "DELETE FROM records WHERE ns = ?1 AND k = ?2",
                        params![ns, key],
                    )
                    .map_err(db_error)?;
                }
                _ => return Err("LocalDb: unknown batch op".to_string()),
            }
        }
        tx.commit().map_err(db_error)
    }
}

enum BoundSide {
    Lower,
    Upper,
}

fn combine_bound(
    prefix: Option<String>,
    explicit: Option<String>,
    side: BoundSide,
) -> Option<String> {
    match (prefix, explicit) {
        (Some(a), Some(b)) => Some(match side {
            BoundSide::Lower => {
                if a >= b {
                    a
                } else {
                    b
                }
            }
            BoundSide::Upper => {
                if a <= b {
                    a
                } else {
                    b
                }
            }
        }),
        (Some(a), None) => Some(a),
        (None, b) => b,
    }
}

static CURRENT: OnceLock<Mutex<Option<Store>>> = OnceLock::new();

fn current() -> MutexGuard<'static, Option<Store>> {
    CURRENT
        .get_or_init(|| Mutex::new(None))
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Opens `<dir>/<user_id>.sqlite`, closing any previous connection and
/// removing other users' database files. `dir` must be app-private.
pub fn open(dir: &str, user_id: &str) -> Result<(), String> {
    let mut guard = current();
    *guard = None;
    let store = Store::open(Path::new(dir), user_id)?;
    *guard = Some(store);
    Ok(())
}

pub fn close() -> Result<(), String> {
    let mut guard = current();
    *guard = None;
    Ok(())
}

pub fn get(ns: &str, key: &str) -> Result<Option<String>, String> {
    let guard = current();
    guard.as_ref().ok_or_else(not_open)?.get(ns, key)
}

pub fn put(ns: &str, key: &str, value: &str) -> Result<(), String> {
    let guard = current();
    guard.as_ref().ok_or_else(not_open)?.put(ns, key, value)
}

pub fn delete(ns: &str, key: &str) -> Result<(), String> {
    let guard = current();
    guard.as_ref().ok_or_else(not_open)?.delete(ns, key)
}

pub fn clear() -> Result<(), String> {
    let guard = current();
    guard.as_ref().ok_or_else(not_open)?.clear()
}

pub fn scan(ns: &str, options: &ScanOptions) -> Result<Vec<ScanRecord>, String> {
    let guard = current();
    guard.as_ref().ok_or_else(not_open)?.scan(ns, options)
}

pub fn batch(ops_json: &str) -> Result<(), String> {
    let mut guard = current();
    guard.as_mut().ok_or_else(not_open)?.batch(ops_json)
}

/// Closes the connection and deletes the current user's database file.
pub fn destroy() -> Result<(), String> {
    let mut guard = current();
    let Some(store) = guard.take() else {
        return Ok(());
    };
    let path = store.path.clone();
    drop(store);
    remove_database_files(&path).map_err(|err| format!("LocalDb: cannot delete database ({err})"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::time::{SystemTime, UNIX_EPOCH};

    struct TempDir(PathBuf);

    impl TempDir {
        fn new(name: &str) -> Self {
            let nanos = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let dir = std::env::temp_dir().join(format!(
                "gomate-local-db-{}-{nanos}-{name}",
                std::process::id()
            ));
            fs::create_dir_all(&dir).unwrap();
            TempDir(dir)
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn rejects_unsafe_user_ids() {
        let dir = TempDir::new("user-id");
        for bad in ["", "../evil", "a/b", "a b", "user.sqlite", &"x".repeat(129)] {
            assert!(Store::open(dir.path(), bad).is_err(), "accepted {bad:?}");
        }
        assert!(Store::open(dir.path(), "user-1_A").is_ok());
    }

    #[test]
    fn put_get_delete_roundtrip() {
        let dir = TempDir::new("roundtrip");
        let store = Store::open(dir.path(), "u1").unwrap();
        assert_eq!(store.get("messages", "c1|0001").unwrap(), None);
        store.put("messages", "c1|0001", "{\"n\":1}").unwrap();
        assert_eq!(
            store.get("messages", "c1|0001").unwrap().as_deref(),
            Some("{\"n\":1}")
        );
        store.put("messages", "c1|0001", "{\"n\":2}").unwrap();
        assert_eq!(
            store.get("messages", "c1|0001").unwrap().as_deref(),
            Some("{\"n\":2}")
        );
        store.delete("messages", "c1|0001").unwrap();
        assert_eq!(store.get("messages", "c1|0001").unwrap(), None);
        // Deleting a missing key succeeds.
        store.delete("messages", "c1|0001").unwrap();
    }

    #[test]
    fn scan_orders_filters_and_limits() {
        let dir = TempDir::new("scan");
        let store = Store::open(dir.path(), "u1").unwrap();
        for key in ["c|0003", "c|0001", "c|0002", "d|0001"] {
            store.put("messages", key, "{}").unwrap();
        }
        let keys = |options: &ScanOptions| -> Vec<String> {
            store
                .scan("messages", options)
                .unwrap()
                .into_iter()
                .map(|record| record.key)
                .collect()
        };

        assert_eq!(
            keys(&ScanOptions::default()),
            vec!["c|0001", "c|0002", "c|0003", "d|0001"]
        );
        assert_eq!(
            keys(&ScanOptions {
                prefix: Some("c|".into()),
                ..ScanOptions::default()
            }),
            vec!["c|0001", "c|0002", "c|0003"]
        );
        assert_eq!(
            keys(&ScanOptions {
                prefix: Some("c|".into()),
                reverse: true,
                ..ScanOptions::default()
            }),
            vec!["c|0003", "c|0002", "c|0001"]
        );
        assert_eq!(
            keys(&ScanOptions {
                prefix: Some("c|".into()),
                limit: Some(2),
                ..ScanOptions::default()
            }),
            vec!["c|0001", "c|0002"]
        );
        assert_eq!(
            keys(&ScanOptions {
                start: Some("c|0001".into()),
                end: Some("c|0003".into()),
                ..ScanOptions::default()
            }),
            vec!["c|0001", "c|0002"]
        );
        assert_eq!(
            keys(&ScanOptions {
                prefix: Some("c|".into()),
                start: Some("c|0002".into()),
                ..ScanOptions::default()
            }),
            vec!["c|0002", "c|0003"]
        );
        assert_eq!(
            keys(&ScanOptions {
                prefix: Some("c|".into()),
                limit: Some(0),
                ..ScanOptions::default()
            }),
            Vec::<String>::new()
        );
        assert!(
            keys(&ScanOptions {
                prefix: Some("zz|".into()),
                ..ScanOptions::default()
            })
            .is_empty()
        );
        assert!(
            keys(&ScanOptions {
                start: Some("d|".into()),
                end: Some("c|".into()),
                ..ScanOptions::default()
            })
            .is_empty()
        );
    }

    #[test]
    fn scan_pages_with_a_nul_suffixed_lower_bound() {
        // `scanAll` in the TS layer resumes an ascending scan at `last + "\0"`,
        // which must skip only `last` and keep longer keys extending it.
        let dir = TempDir::new("pages");
        let store = Store::open(dir.path(), "u1").unwrap();
        for key in ["k", "k-long", "k|1", "k|2", "z"] {
            store.put("messages", key, "{}").unwrap();
        }
        let keys = |options: &ScanOptions| -> Vec<String> {
            store
                .scan("messages", options)
                .unwrap()
                .into_iter()
                .map(|record| record.key)
                .collect()
        };
        let first = keys(&ScanOptions {
            prefix: Some("k".into()),
            limit: Some(2),
            ..ScanOptions::default()
        });
        assert_eq!(first, vec!["k", "k-long"]);
        let second = keys(&ScanOptions {
            prefix: Some("k".into()),
            start: Some(format!("{}\0", first[1])),
            limit: Some(2),
            ..ScanOptions::default()
        });
        assert_eq!(second, vec!["k|1", "k|2"]);
        let third = keys(&ScanOptions {
            limit: Some(2),
            start: Some(format!("{}\0", second[1])),
            ..ScanOptions::default()
        });
        assert_eq!(third, vec!["z"]);
        assert!(
            keys(&ScanOptions {
                prefix: Some("k".into()),
                start: Some(format!("{}\0", second[1])),
                ..ScanOptions::default()
            })
            .is_empty()
        );
        // Reverse continuation uses the last key as the exclusive upper bound.
        let tail = keys(&ScanOptions {
            reverse: true,
            limit: Some(2),
            ..ScanOptions::default()
        });
        assert_eq!(tail, vec!["z", "k|2"]);
        let before = keys(&ScanOptions {
            reverse: true,
            end: Some(tail[1].clone()),
            limit: Some(2),
            ..ScanOptions::default()
        });
        assert_eq!(before, vec!["k|1", "k-long"]);
    }

    #[test]
    fn batch_applies_all_or_nothing() {
        let dir = TempDir::new("batch");
        let mut store = Store::open(dir.path(), "u1").unwrap();
        store.put("meta", "k", "{\"old\":true}").unwrap();
        store
            .batch(
                r#"[{"op":"put","table":"messages","key":"c|0001","value":{"id":"1","nested":{"a":[1,2]}}},
                    {"op":"put","table":"meta","key":"k","value":{"old":false}},
                    {"op":"del","table":"meta","key":"gone"}]"#,
            )
            .unwrap();
        let stored = store.get("messages", "c|0001").unwrap().unwrap();
        let parsed: Value = serde_json::from_str(&stored).unwrap();
        assert_eq!(parsed["nested"]["a"][1], Value::from(2));
        assert_eq!(
            store.get("meta", "k").unwrap().as_deref(),
            Some("{\"old\":false}")
        );

        // One bad entry rolls back the earlier put of the same batch.
        let failing = r#"[{"op":"put","table":"messages","key":"c|0002","value":{}},
            {"op":"nope","table":"messages","key":"c|0003"}]"#;
        assert!(store.batch(failing).is_err());
        assert_eq!(store.get("messages", "c|0002").unwrap(), None);

        let bad_key = r#"[{"op":"put","table":"messages","key":"","value":{}}]"#;
        assert!(store.batch(bad_key).is_err());
        let bad_json = "[{\"op\":\"put\"";
        assert!(store.batch(bad_json).is_err());
    }

    #[test]
    fn reopen_persists_and_clear_empties() {
        let dir = TempDir::new("persist");
        {
            let store = Store::open(dir.path(), "u1").unwrap();
            store.put("conversations", "c1", "{\"id\":\"c1\"}").unwrap();
        }
        let store = Store::open(dir.path(), "u1").unwrap();
        assert_eq!(
            store.get("conversations", "c1").unwrap().as_deref(),
            Some("{\"id\":\"c1\"}")
        );
        store.clear().unwrap();
        assert_eq!(store.get("conversations", "c1").unwrap(), None);
        // Schema survives a clear.
        store.put("conversations", "c2", "{}").unwrap();
        assert_eq!(
            store.get("conversations", "c2").unwrap().as_deref(),
            Some("{}")
        );
    }

    #[test]
    fn opening_a_user_removes_other_users_files() {
        let dir = TempDir::new("isolation");
        {
            let store = Store::open(dir.path(), "user-a").unwrap();
            store.put("messages", "c|0001", "{}").unwrap();
        }
        assert!(dir.path().join("user-a.sqlite").exists());
        {
            let store = Store::open(dir.path(), "user-b").unwrap();
            store.put("messages", "c|0001", "{}").unwrap();
            assert!(!dir.path().join("user-a.sqlite").exists());
        }
        assert!(dir.path().join("user-b.sqlite").exists());
        // A fresh open for the removed user starts empty.
        let store = Store::open(dir.path(), "user-a").unwrap();
        assert_eq!(store.get("messages", "c|0001").unwrap(), None);
        assert!(!dir.path().join("user-b.sqlite").exists());
    }

    #[test]
    fn destroy_deletes_the_database_files() {
        let dir = TempDir::new("destroy");
        let store = Store::open(dir.path(), "u1").unwrap();
        let db_path = store.path().to_path_buf();
        store.put("messages", "c|0001", "{}").unwrap();
        // SQLite removes the WAL and shared-memory files when the last
        // connection closes cleanly; recreate them to prove all three are
        // removed (and that missing side files are not an error).
        drop(store);
        assert!(db_path.exists());
        let [_, wal, shm] = database_files(&db_path);
        fs::write(&wal, b"").unwrap();
        fs::write(&shm, b"").unwrap();
        remove_database_files(&db_path).unwrap();
        for file in database_files(&db_path) {
            assert!(!file.exists(), "{file:?} should be gone after destroy");
        }
        // Removing when none of the files exist is a no-op.
        remove_database_files(&db_path).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn database_file_is_owner_only() {
        use std::os::unix::fs::PermissionsExt;
        let dir = TempDir::new("perms");
        let store = Store::open(dir.path(), "u1").unwrap();
        let mode = fs::metadata(store.path()).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600);
        let dir_mode = fs::metadata(dir.path()).unwrap().permissions().mode() & 0o777;
        assert_eq!(dir_mode, 0o700);
    }

    #[test]
    fn module_global_flow_open_put_get_batch_destroy() {
        let dir = TempDir::new("global");
        let dir_str = dir.path().to_str().unwrap().to_string();
        assert!(get("meta", "k").is_err());
        open(&dir_str, "u1").unwrap();
        put("meta", "k", "{\"v\":1}").unwrap();
        assert_eq!(get("meta", "k").unwrap().as_deref(), Some("{\"v\":1}"));
        batch(r#"[{"op":"put","table":"messages","key":"c|1","value":{"id":"1"}}]"#).unwrap();
        let scanned = scan(
            "messages",
            &ScanOptions {
                limit: None,
                ..ScanOptions::default()
            },
        )
        .unwrap();
        assert_eq!(scanned.len(), 1);
        assert_eq!(scanned[0].key, "c|1");
        clear().unwrap();
        assert_eq!(get("meta", "k").unwrap(), None);
        destroy().unwrap();
        assert!(!dir.path().join("u1.sqlite").exists());
        // destroy on a closed store is a no-op.
        destroy().unwrap();
        assert!(get("meta", "k").is_err());
    }

    // --- Shared LocalStore contract suite (task #78) -----------------------
    //
    // The cases live in `packages/app/src/local-store/contract-cases.json`
    // and run against every LocalStore backend: memory and the Web IndexedDB
    // bridge in `apps/web/local-store-contract.test.ts`, the native SQLite
    // store here. `{ "$contract": "large" }` expands to the same large value
    // in both runners; `{ "$contract": "unserializable" }` marks a value the
    // TS layer cannot serialize (the batch fails before reaching a backend):
    // here the op is replaced with an unknown one so SQLite fails inside the
    // transaction and the rollback path is exercised too.

    const CONTRACT_CASES_JSON: &str =
        include_str!("../../../packages/app/src/local-store/contract-cases.json");

    fn contract_large_value() -> Value {
        let items: Vec<Value> = (0..200u64)
            .map(|i| {
                json!({
                    "id": format!("i-{i}"),
                    "name": format!("项目-{i}"),
                    "tags": ["a", "b", i],
                    "nested": { "ok": i % 2 == 0, "index": i }
                })
            })
            .collect();
        json!({ "text": "x".repeat(49152), "items": items })
    }

    fn contract_expand(value: &Value) -> Value {
        if let Some(marker) = value.get("$contract").and_then(Value::as_str) {
            match marker {
                "large" => return contract_large_value(),
                other => panic!("unknown contract marker: {other}"),
            }
        }
        value.clone()
    }

    fn contract_is_unserializable(value: &Value) -> bool {
        value.get("$contract").and_then(Value::as_str) == Some("unserializable")
    }

    fn contract_scan_options(options: &Value) -> ScanOptions {
        if !options.is_object() {
            return ScanOptions::default();
        }
        ScanOptions {
            prefix: options
                .get("prefix")
                .and_then(Value::as_str)
                .map(str::to_string),
            start: options
                .get("start")
                .and_then(Value::as_str)
                .map(str::to_string),
            end: options
                .get("end")
                .and_then(Value::as_str)
                .map(str::to_string),
            reverse: options
                .get("reverse")
                .and_then(Value::as_bool)
                .unwrap_or(false),
            limit: options
                .get("limit")
                .and_then(Value::as_u64)
                .map(|value| value as u32),
        }
    }

    fn contract_scan_all(
        store: &Store,
        ns: &str,
        mut options: ScanOptions,
        label: &str,
    ) -> Vec<ScanRecord> {
        let mut records = Vec::new();
        loop {
            let page = store
                .scan(ns, &options)
                .unwrap_or_else(|err| panic!("{label}: scanAll failed: {err}"));
            if page.is_empty() {
                break;
            }
            let last = page.last().expect("non-empty page").key.clone();
            records.extend(page);
            if options.reverse {
                options.end = Some(last);
            } else {
                options.start = Some(format!("{last}\0"));
            }
        }
        records
    }

    fn contract_expect_scan(expected: &Value, records: &[ScanRecord], label: &str) {
        if let Some(keys) = expected.as_array() {
            let actual: Vec<&str> = records.iter().map(|record| record.key.as_str()).collect();
            let expected: Vec<&str> = keys
                .iter()
                .map(|key| {
                    key.as_str()
                        .unwrap_or_else(|| panic!("{label}: scan key must be a string"))
                })
                .collect();
            assert_eq!(actual, expected, "{label}: scan keys");
            return;
        }
        let items = expected
            .get("items")
            .and_then(Value::as_array)
            .unwrap_or_else(|| panic!("{label}: scan expectation must be keys or items"));
        assert_eq!(records.len(), items.len(), "{label}: scan item count");
        for (index, (record, item)) in records.iter().zip(items).enumerate() {
            let expected_key = item["key"]
                .as_str()
                .unwrap_or_else(|| panic!("{label}: scan item {index} has no key"));
            assert_eq!(record.key, expected_key, "{label}: scan item {index} key");
            let actual: Value = serde_json::from_str(&record.value)
                .unwrap_or_else(|err| panic!("{label}: scan item {index} is not JSON: {err}"));
            assert_eq!(
                actual,
                contract_expand(&item["value"]),
                "{label}: scan item {index} value"
            );
        }
    }

    fn contract_run_step(
        store: &mut Option<Store>,
        dir: &Path,
        user: &str,
        step: &Value,
        label: &str,
    ) {
        let action = step
            .get(0)
            .and_then(Value::as_str)
            .unwrap_or_else(|| panic!("{label}: step must be an array starting with an action"));
        let table = step.get(1).and_then(Value::as_str).unwrap_or("");
        let key = step.get(2).and_then(Value::as_str).unwrap_or("");
        match action {
            "put" => {
                let value = contract_expand(step.get(3).unwrap_or(&Value::Null));
                let serialized = serde_json::to_string(&value)
                    .unwrap_or_else(|err| panic!("{label}: put value is not serializable: {err}"));
                store
                    .as_ref()
                    .unwrap_or_else(|| panic!("{label}: no open store"))
                    .put(table, key, &serialized)
                    .unwrap_or_else(|err| panic!("{label}: put failed: {err}"));
            }
            "get" => {
                let raw = store
                    .as_ref()
                    .unwrap_or_else(|| panic!("{label}: no open store"))
                    .get(table, key)
                    .unwrap_or_else(|err| panic!("{label}: get failed: {err}"));
                let actual: Option<Value> = raw
                    .map(|text| {
                        serde_json::from_str::<Value>(&text).unwrap_or_else(|err| {
                            panic!("{label}: stored value is not JSON: {err}")
                        })
                    })
                    .filter(|value| !value.is_null());
                let expected_value = contract_expand(step.get(3).unwrap_or(&Value::Null));
                let expected = if expected_value.is_null() {
                    None
                } else {
                    Some(expected_value)
                };
                assert_eq!(actual, expected, "{label}: get {table}/{key}");
            }
            "del" => {
                store
                    .as_ref()
                    .unwrap_or_else(|| panic!("{label}: no open store"))
                    .delete(table, key)
                    .unwrap_or_else(|err| panic!("{label}: delete failed: {err}"));
            }
            "scan" | "scanAll" => {
                let options = contract_scan_options(step.get(2).unwrap_or(&Value::Null));
                let records = if action == "scanAll" {
                    let store = store
                        .as_ref()
                        .unwrap_or_else(|| panic!("{label}: no open store"));
                    contract_scan_all(store, table, options, label)
                } else {
                    store
                        .as_ref()
                        .unwrap_or_else(|| panic!("{label}: no open store"))
                        .scan(table, &options)
                        .unwrap_or_else(|err| panic!("{label}: scan failed: {err}"))
                };
                contract_expect_scan(step.get(3).unwrap_or(&Value::Null), &records, label);
            }
            "batch" => {
                let ops = step
                    .get(1)
                    .and_then(Value::as_array)
                    .unwrap_or_else(|| panic!("{label}: batch has no ops array"));
                let expect_error = step.get(2).and_then(Value::as_bool).unwrap_or(false);
                let mut native_ops = Vec::with_capacity(ops.len());
                for op in ops {
                    let op_array = op
                        .as_array()
                        .unwrap_or_else(|| panic!("{label}: batch op must be an array"));
                    let op_type = op_array
                        .get(0)
                        .and_then(Value::as_str)
                        .unwrap_or_else(|| panic!("{label}: batch op type must be a string"));
                    let op_table = op_array
                        .get(1)
                        .and_then(Value::as_str)
                        .unwrap_or_else(|| panic!("{label}: batch op table must be a string"));
                    let op_key = op_array
                        .get(2)
                        .and_then(Value::as_str)
                        .unwrap_or_else(|| panic!("{label}: batch op key must be a string"));
                    match op_type {
                        "put" => {
                            let value = op_array.get(3).unwrap_or(&Value::Null);
                            if contract_is_unserializable(value) {
                                native_ops.push(
                                    json!({ "op": "nope", "table": op_table, "key": op_key }),
                                );
                            } else {
                                native_ops.push(json!({
                                    "op": "put",
                                    "table": op_table,
                                    "key": op_key,
                                    "value": contract_expand(value)
                                }));
                            }
                        }
                        "del" => {
                            native_ops
                                .push(json!({ "op": "del", "table": op_table, "key": op_key }));
                        }
                        other => panic!("{label}: unknown batch op type {other}"),
                    }
                }
                let result = store
                    .as_mut()
                    .unwrap_or_else(|| panic!("{label}: no open store"))
                    .batch(&Value::Array(native_ops).to_string());
                if expect_error {
                    assert!(result.is_err(), "{label}: expected the batch to fail");
                } else {
                    result.unwrap_or_else(|err| panic!("{label}: batch failed: {err}"));
                }
            }
            "clear" => {
                store
                    .as_ref()
                    .unwrap_or_else(|| panic!("{label}: no open store"))
                    .clear()
                    .unwrap_or_else(|err| panic!("{label}: clear failed: {err}"));
            }
            "destroy" => {
                let current = store
                    .take()
                    .unwrap_or_else(|| panic!("{label}: no open store"));
                let path = current.path().to_path_buf();
                drop(current);
                remove_database_files(&path)
                    .unwrap_or_else(|err| panic!("{label}: destroy failed: {err}"));
            }
            "reopen" => {
                assert!(store.is_none(), "{label}: store is still open");
                *store = Some(
                    Store::open(dir, user)
                        .unwrap_or_else(|err| panic!("{label}: reopen failed: {err}")),
                );
            }
            other => panic!("{label}: unknown step {other}"),
        }
    }

    #[test]
    fn shared_contract_suite() {
        let spec: Value =
            serde_json::from_str(CONTRACT_CASES_JSON).expect("contract cases must be JSON");
        assert_eq!(spec["version"], Value::from(2));
        let cases = spec["cases"].as_array().expect("contract cases array");
        assert!(!cases.is_empty());
        for (case_index, case) in cases.iter().enumerate() {
            let name = case["name"].as_str().expect("contract case name");
            let dir = TempDir::new(&format!("contract-{case_index}"));
            let user = format!("contract-{case_index}");
            let mut store = Some(Store::open(dir.path(), &user).unwrap());
            let steps = case["steps"].as_array().expect("contract case steps");
            for (step_index, step) in steps.iter().enumerate() {
                let label = format!("{name} step {step_index}");
                contract_run_step(&mut store, dir.path(), &user, step, &label);
            }
            if let Some(current) = store.take() {
                let path = current.path().to_path_buf();
                drop(current);
                remove_database_files(&path).unwrap();
            }
        }
    }
}
