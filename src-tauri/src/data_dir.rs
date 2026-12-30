//! Platform-aligned Phlox data directory resolution and database status checks.
//!
//! Kept free of external crate dependencies so it can be verified directly
//! with either `cargo test` or a standalone `rustc --test` harness.

use std::fs;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};

pub const APP_NAME: &str = "Phlox";
pub const WINDOWS_APP_AUTHOR: &str = "bloodworks.io";
pub const DATABASE_FILENAME: &str = "phlox_database.sqlite";

/// Resolve the data folder inside an explicitly selected test profile.
pub fn test_profile_path(root: &Path) -> Option<PathBuf> {
    (root.is_absolute() && root.is_dir()).then(|| root.join("data"))
}

/// Match the Windows desktop server's platformdirs author and product layout.
pub fn windows_data_dir(local: PathBuf) -> PathBuf {
    local.join(WINDOWS_APP_AUTHOR).join(APP_NAME)
}

/// Return the SQLite database path inside a Phlox data directory.
pub fn database_path(data_dir: &Path) -> PathBuf {
    data_dir.join(DATABASE_FILENAME)
}

/// Check whether `phlox_database.sqlite` exists inside `data_dir`.
///
/// Propagates I/O errors (including permission errors, non-directory entries,
/// and broken symlinks / Windows Junctions) instead of collapsing them into
/// `Ok(false)` (false first-use).
pub fn check_database_exists_in_dir(data_dir: &Path) -> io::Result<bool> {
    let db_path = database_path(data_dir);
    for path in db_path.ancestors() {
        match fs::symlink_metadata(path) {
            Err(err) if err.kind() == ErrorKind::NotFound => continue,
            Err(err) => return Err(err),
            Ok(_) => {
                // Follow the first existing entry separately to detect dangling links.
                let meta = fs::metadata(path)?;
                if path == db_path && meta.is_file() {
                    return Ok(true);
                }
                if path != db_path && meta.is_dir() {
                    return Ok(false);
                }
                return Err(io::Error::other("Unexpected database path type"));
            }
        }
    }
    Err(io::Error::other("Database volume unavailable"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    #[test]
    fn test_profile_requires_an_existing_absolute_root() {
        let root = TempRoot::new("profile");
        assert_eq!(
            test_profile_path(root.path()),
            Some(root.path().join("data"))
        );
        assert_eq!(test_profile_path(Path::new("")), None);
        assert_eq!(test_profile_path(Path::new("relative")), None);
        assert_eq!(test_profile_path(&root.path().join("missing")), None);
    }

    static TEST_COUNTER: AtomicU64 = AtomicU64::new(0);

    struct TempRoot(PathBuf);

    impl TempRoot {
        fn new(label: &str) -> Self {
            let seq = TEST_COUNTER.fetch_add(1, Ordering::Relaxed);
            let unique = format!(
                "phlox_data_dir_test_{}_{}_{}_{}",
                label,
                std::process::id(),
                seq,
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            );
            let path = std::env::temp_dir().join(unique);
            fs::create_dir_all(&path).unwrap();
            Self(path)
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempRoot {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[cfg(windows)]
    struct JunctionGuard(PathBuf);

    #[cfg(windows)]
    impl JunctionGuard {
        fn create(link: PathBuf, target: &Path) -> Self {
            let out = std::process::Command::new("cmd")
                .args([
                    "/C",
                    "mklink",
                    "/J",
                    &link.to_string_lossy(),
                    &target.to_string_lossy(),
                ])
                .output()
                .expect("failed to execute mklink /J");
            assert!(
                out.status.success(),
                "mklink /J failed: stdout={}, stderr={}",
                String::from_utf8_lossy(&out.stdout),
                String::from_utf8_lossy(&out.stderr)
            );
            Self(link)
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    #[cfg(windows)]
    impl Drop for JunctionGuard {
        fn drop(&mut self) {
            let _ = fs::remove_dir(&self.0);
        }
    }

    #[cfg(windows)]
    #[test]
    fn roaming_junction_to_local_store_does_not_change_discovery() {
        let root = TempRoot::new("roaming_alias");
        let local = root.path().join("Local");
        let active = local.join("bloodworks.io").join("Phlox");
        let roaming = root.path().join("Roaming");
        fs::create_dir_all(&active).unwrap();
        fs::create_dir_all(&roaming).unwrap();
        fs::write(database_path(&active), b"synthetic").unwrap();
        assert!(check_database_exists_in_dir(&windows_data_dir(local.clone())).unwrap());
        let alias = JunctionGuard::create(roaming.join("Phlox"), &active);
        assert_eq!(
            fs::canonicalize(alias.path()).unwrap(),
            fs::canonicalize(&active).unwrap()
        );
        assert!(check_database_exists_in_dir(&windows_data_dir(local)).unwrap());
        assert_eq!(fs::read(database_path(alias.path())).unwrap(), b"synthetic");
    }

    #[test]
    fn without_junction_missing_and_empty_dirs_return_ok_false() {
        let root = TempRoot::new("no_junction_empty");
        let local = root.path().join("Local");
        fs::create_dir_all(&local).unwrap();

        let phlox_dir = windows_data_dir(local);
        assert_eq!(check_database_exists_in_dir(&phlox_dir).unwrap(), false);

        fs::create_dir_all(&phlox_dir).unwrap();
        assert_eq!(check_database_exists_in_dir(&phlox_dir).unwrap(), false);
    }

    #[test]
    fn without_junction_existing_database_returns_ok_true() {
        let root = TempRoot::new("no_junction_db");
        let local = root.path().join("Local");
        let phlox_dir = windows_data_dir(local);
        fs::create_dir_all(&phlox_dir).unwrap();
        fs::write(database_path(&phlox_dir), b"sqlite-placeholder").unwrap();

        assert_eq!(check_database_exists_in_dir(&phlox_dir).unwrap(), true);
    }

    #[test]
    fn non_directory_data_dir_returns_error() {
        let root = TempRoot::new("file_as_dir");
        let local = root.path().join("Local");
        let author_dir = local.join("bloodworks.io");
        fs::create_dir_all(&author_dir).unwrap();
        let phlox_file = author_dir.join("Phlox");
        fs::write(&phlox_file, b"not a dir").unwrap();

        let err = check_database_exists_in_dir(&phlox_file).unwrap_err();
        assert_eq!(err.kind(), ErrorKind::Other);
    }

    #[test]
    fn directory_at_database_path_returns_error() {
        let root = TempRoot::new("dir_as_db");
        let local = root.path().join("Local");
        let phlox_dir = windows_data_dir(local);
        fs::create_dir_all(database_path(&phlox_dir)).unwrap();

        let err = check_database_exists_in_dir(&phlox_dir).unwrap_err();
        assert_eq!(err.kind(), ErrorKind::Other);
    }

    #[cfg(windows)]
    #[test]
    fn with_valid_windows_junction_detects_absent_and_present_database() {
        let root = TempRoot::new("valid_junction");
        let local = root.path().join("Local");
        let author_dir = local.join("bloodworks.io");
        fs::create_dir_all(&author_dir).unwrap();

        let target = root.path().join("real_store");
        fs::create_dir_all(&target).unwrap();

        let phlox_dir = windows_data_dir(local);
        let _junction = JunctionGuard::create(phlox_dir.clone(), &target);

        assert_eq!(check_database_exists_in_dir(&phlox_dir).unwrap(), false);

        fs::write(target.join(DATABASE_FILENAME), b"sqlite-placeholder").unwrap();
        assert_eq!(check_database_exists_in_dir(&phlox_dir).unwrap(), true);
    }

    #[cfg(windows)]
    #[test]
    fn with_valid_parent_windows_junction_detects_database() {
        let root = TempRoot::new("valid_parent_junction");
        let local = root.path().join("Local");
        fs::create_dir_all(&local).unwrap();

        let target_author = root.path().join("real_author");
        let target_phlox = target_author.join("Phlox");
        fs::create_dir_all(&target_phlox).unwrap();
        fs::write(target_phlox.join(DATABASE_FILENAME), b"sqlite-placeholder").unwrap();

        let _junction = JunctionGuard::create(local.join("bloodworks.io"), &target_author);
        let phlox_dir = windows_data_dir(local);

        assert_eq!(check_database_exists_in_dir(&phlox_dir).unwrap(), true);
    }

    #[cfg(windows)]
    #[test]
    fn with_broken_windows_junction_returns_error_not_false_first_use() {
        let root = TempRoot::new("broken_junction");
        let local = root.path().join("Local");
        let author_dir = local.join("bloodworks.io");
        fs::create_dir_all(&author_dir).unwrap();

        let target = root.path().join("deleted_target");
        fs::create_dir_all(&target).unwrap();

        let phlox_dir = windows_data_dir(local);
        let junction = JunctionGuard::create(phlox_dir.clone(), &target);
        fs::remove_dir(&target).unwrap();

        let res = check_database_exists_in_dir(junction.path());
        assert!(
            res.is_err(),
            "Broken Windows junction must return Err rather than Ok(false)"
        );
    }

    #[cfg(windows)]
    #[test]
    fn with_broken_parent_windows_junction_returns_error_not_false_first_use() {
        let root = TempRoot::new("broken_parent_junction");
        let local = root.path().join("Local");
        fs::create_dir_all(&local).unwrap();

        let target_author = root.path().join("deleted_author_target");
        fs::create_dir_all(&target_author).unwrap();

        let _junction = JunctionGuard::create(local.join("bloodworks.io"), &target_author);
        fs::remove_dir(&target_author).unwrap();

        let phlox_dir = windows_data_dir(local);
        let res = check_database_exists_in_dir(&phlox_dir);
        assert!(
            res.is_err(),
            "Broken parent Windows junction must return Err rather than Ok(false)"
        );
    }
}
