//! Optimistic concurrency for editable records and legacy journal replay.
use super::*;

/// A record's input revision is the caller's observed version, never a bypass.
pub(super) fn next_revision(observed: u32, current: Option<u32>) -> Result<u32, ConnectError> {
    match current {
        None if observed == 0 => Ok(1),
        None => Err(ConnectError::aborted("new record must have revision zero")),
        Some(current) if observed == 0 || observed != current => Err(ConnectError::aborted(
            "record revision conflict; reload before retrying",
        )),
        Some(current) => current
            .checked_add(1)
            .ok_or_else(|| ConnectError::aborted("record revision limit reached")),
    }
}

/// Only the loaded copy is normalized. Stored historical JSON remains unchanged.
/// Replaying every legacy upsert contributes one version, including task linking.
pub(super) fn normalize_legacy_record_revisions(events: &mut [Event]) -> anyhow::Result<()> {
    let mut versions: HashMap<(&str, String), u32> = HashMap::new();
    for event in events {
        let (kind, id, revision) = match event {
            Event::Project(record) => ("project", &record.id, &mut record.revision),
            Event::Board(record) => ("board", &record.id, &mut record.revision),
            Event::Task(record) => ("task", &record.id, &mut record.revision),
            Event::Post(record) => ("post", &record.id, &mut record.revision),
            _ => continue,
        };
        let key = (kind, id.clone());
        let previous = versions.get(&key).copied().unwrap_or(0);
        let next = previous
            .checked_add(1)
            .ok_or_else(|| anyhow::anyhow!("{kind} revision overflow during replay"))?;
        anyhow::ensure!(
            *revision == 0 || *revision == next,
            "invalid {kind} revision sequence"
        );
        *revision = next;
        versions.insert(key, next);
    }
    Ok(())
}

#[cfg(test)]
#[path = "tests/revisions.rs"]
mod tests;
