//! Watch together: groups of people playing one title in sync, each on their own device. A group
//! lives in memory on the server whose title it plays; members are device sessions of this server,
//! or people of a linked server, whose server relays for them (`api::together`).

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use utoipa::ToSchema;

/// Letters of a group's code: no 0/O, 1/I/L.
const ALPHABET: &[u8] = b"ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH: usize = 6;
/// A group nobody touched for this long is gone.
const IDLE: Duration = Duration::from_secs(6 * 60 * 60);
/// A member buffering longer than this stops holding the others back (its app may be gone).
const STUCK: Duration = Duration::from_secs(30);
/// The most people in a group.
pub const MOST: usize = 20;

/// Who a member is: a device session here, or a person of a linked server.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum Who {
    Session(i64),
    /// The linked server's link id here, and the member's key there.
    Linked(i64, String),
}

impl Who {
    /// How apps tell members apart.
    pub fn key(&self) -> String {
        match self {
            Who::Session(id) => format!("s{id}"),
            Who::Linked(link, key) => format!("l{link}-{key}"),
        }
    }
}

#[derive(Debug, Clone)]
struct Member {
    who: Who,
    name: String,
    buffering: Option<Instant>,
}

#[derive(Debug)]
struct Group {
    item_id: i64,
    title: String,
    host: Who,
    members: Vec<Member>,
    playing: bool,
    /// The position when it was last set, and when.
    position: f64,
    set_at: Instant,
    /// Who changed it last.
    by: Option<Who>,
    version: u64,
    touched: Instant,
}

impl Group {
    fn now(&self) -> f64 {
        if self.playing && !self.waiting() {
            self.position + self.set_at.elapsed().as_secs_f64()
        } else {
            self.position
        }
    }

    fn waiting(&self) -> bool {
        self.members
            .iter()
            .any(|m| m.buffering.is_some_and(|since| since.elapsed() < STUCK))
    }

    fn view(&self, code: &str) -> GroupView {
        GroupView {
            code: code.to_owned(),
            item_id: self.item_id,
            title: self.title.clone(),
            host: self.host.key(),
            members: self
                .members
                .iter()
                .map(|m| MemberView {
                    key: m.who.key(),
                    name: m.name.clone(),
                    buffering: m.buffering.is_some_and(|since| since.elapsed() < STUCK),
                })
                .collect(),
            playing: self.playing,
            waiting: self.waiting(),
            position: self.now(),
            by: self.by.as_ref().map(Who::key),
            version: self.version,
        }
    }

    fn changed(&mut self, by: Option<&Who>) {
        self.by = by.cloned();
        self.version += 1;
        self.touched = Instant::now();
    }
}

/// A group as apps see it.
#[derive(Debug, Clone, Serialize, serde::Deserialize, ToSchema)]
pub struct GroupView {
    /// What others type to join.
    pub code: String,
    /// The title it plays, on the server the group is on.
    pub item_id: i64,
    pub title: String,
    /// The member who started it.
    pub host: String,
    pub members: Vec<MemberView>,
    /// Playing, or paused.
    pub playing: bool,
    /// Someone is buffering: everyone waits, paused, until they're ready.
    pub waiting: bool,
    /// Seconds into the title, now.
    pub position: f64,
    /// The member whose action made this state (none: joining, leaving).
    pub by: Option<String>,
    /// Grows with each change.
    pub version: u64,
}

#[derive(Debug, Clone, Serialize, serde::Deserialize, ToSchema)]
pub struct MemberView {
    pub key: String,
    pub name: String,
    pub buffering: bool,
}

/// Why a change was refused.
#[derive(Debug, PartialEq, Eq)]
pub enum Refused {
    NoGroup,
    NotMember,
    Full,
}

/// Every group, by code.
#[derive(Default)]
pub struct Together {
    groups: Mutex<HashMap<String, Group>>,
    /// Woken at each change, for linked servers waiting on one (`wait`).
    changed: tokio::sync::Notify,
}

impl Together {
    fn with<T>(&self, f: impl FnOnce(&mut HashMap<String, Group>) -> T) -> T {
        let mut groups = self.groups.lock().expect("together lock");
        groups.retain(|_, g| g.touched.elapsed() < IDLE && !g.members.is_empty());
        f(&mut groups)
    }

    /// Starts a group playing `item_id` from `position`, playing, with `who` in it (leaving any other).
    pub fn start(
        &self,
        who: Who,
        name: String,
        item_id: i64,
        title: String,
        position: f64,
    ) -> GroupView {
        self.leave_all(&who);
        let code = loop {
            let code: String = (0..CODE_LENGTH)
                .map(|_| ALPHABET[rand::random_range(0..ALPHABET.len())] as char)
                .collect();
            if !self.with(|g| g.contains_key(&code)) {
                break code;
            }
        };
        let group = Group {
            item_id,
            title,
            host: who.clone(),
            members: vec![Member {
                who,
                name,
                buffering: None,
            }],
            playing: true,
            position: position.max(0.0),
            set_at: Instant::now(),
            by: None,
            version: 1,
            touched: Instant::now(),
        };
        let view = group.view(&code);
        self.with(|g| g.insert(code, group));
        self.changed.notify_waiters();
        view
    }

    /// The group `code`.
    pub fn get(&self, code: &str) -> Option<GroupView> {
        self.with(|g| g.get(code).map(|group| group.view(code)))
    }

    /// The title group `code` plays, without touching it.
    pub fn item(&self, code: &str) -> Option<i64> {
        self.with(|g| g.get(code).map(|group| group.item_id))
    }

    /// Puts `who` in group `code` (leaving any other).
    pub fn join(&self, code: &str, who: Who, name: String) -> Result<GroupView, Refused> {
        if self.with(|g| {
            g.get(code)
                .is_some_and(|group| group.members.iter().any(|m| m.who == who))
        }) {
            return self.get(code).ok_or(Refused::NoGroup);
        }
        self.leave_all(&who);
        let view = self.with(|g| {
            let group = g.get_mut(code).ok_or(Refused::NoGroup)?;
            if group.members.len() >= MOST {
                return Err(Refused::Full);
            }
            group.members.push(Member {
                who,
                name,
                buffering: None,
            });
            group.changed(None);
            Ok(group.view(code))
        })?;
        self.changed.notify_waiters();
        Ok(view)
    }

    /// Takes `who` out of group `code`; the next member hosts when the host leaves.
    pub fn leave(&self, code: &str, who: &Who) -> Option<GroupView> {
        let view = self.with(|g| {
            let group = g.get_mut(code)?;
            let before = group.members.len();
            group.members.retain(|m| &m.who != who);
            if group.members.len() == before {
                return None;
            }
            if &group.host == who
                && let Some(next) = group.members.first()
            {
                group.host = next.who.clone();
            }
            group.changed(None);
            Some(group.view(code))
        });
        self.changed.notify_waiters();
        view
    }

    fn leave_all(&self, who: &Who) {
        let codes: Vec<String> = self.with(|g| {
            g.iter()
                .filter(|(_, group)| group.members.iter().any(|m| &m.who == who))
                .map(|(code, _)| code.clone())
                .collect()
        });
        for code in codes {
            self.leave(&code, who);
        }
    }

    /// `who` plays or pauses at `position`.
    pub fn set(
        &self,
        code: &str,
        who: &Who,
        playing: bool,
        position: f64,
    ) -> Result<GroupView, Refused> {
        self.change(code, who, |group| {
            group.playing = playing;
            group.position = position.max(0.0);
            group.set_at = Instant::now();
        })
    }

    /// `who` is buffering at `position` (everyone waits), or ready again.
    pub fn buffering(&self, code: &str, who: &Who, buffering: bool) -> Result<GroupView, Refused> {
        self.change(code, who, |group| {
            // The time already played stays counted when the group starts waiting.
            let now = group.now();
            let member = group
                .members
                .iter_mut()
                .find(|m| &m.who == who)
                .expect("a member");
            member.buffering = buffering.then(Instant::now);
            group.position = now;
            group.set_at = Instant::now();
        })
    }

    fn change(
        &self,
        code: &str,
        who: &Who,
        f: impl FnOnce(&mut Group),
    ) -> Result<GroupView, Refused> {
        let view = self.with(|g| {
            let group = g.get_mut(code).ok_or(Refused::NoGroup)?;
            if !group.members.iter().any(|m| &m.who == who) {
                return Err(Refused::NotMember);
            }
            f(group);
            group.changed(Some(who));
            Ok(group.view(code))
        })?;
        self.changed.notify_waiters();
        Ok(view)
    }

    /// The device sessions of group `code`'s members here (those to tell of a change).
    pub fn sessions(&self, code: &str) -> Vec<i64> {
        self.with(|g| {
            g.get(code)
                .map(|group| {
                    group
                        .members
                        .iter()
                        .filter_map(|m| match m.who {
                            Who::Session(id) => Some(id),
                            Who::Linked(..) => None,
                        })
                        .collect()
                })
                .unwrap_or_default()
        })
    }

    /// Group `code` once its version passes `since`, or as it is after `timeout`; none when it's gone.
    pub async fn wait(&self, code: &str, since: u64, timeout: Duration) -> Option<GroupView> {
        let deadline = tokio::time::Instant::now() + timeout;
        loop {
            let changed = self.changed.notified();
            let view = self.get(code)?;
            if view.version > since {
                return Some(view);
            }
            if tokio::time::timeout_at(deadline, changed).await.is_err() {
                return self.get(code);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn members_follow_one_state_and_wait_for_buffering() {
        let together = Together::default();
        let (alex, sam) = (Who::Session(1), Who::Session(2));
        let started = together.start(alex.clone(), "Alex".into(), 7, "Heat".into(), 12.0);
        assert_eq!(started.code.len(), CODE_LENGTH);
        assert!(started.playing);
        assert!((12.0..12.5).contains(&started.position));
        let code = started.code;
        assert_eq!(
            together.set(&code, &sam, true, 0.0).unwrap_err(),
            Refused::NotMember
        );
        let joined = together.join(&code, sam.clone(), "Sam".into()).unwrap();
        assert_eq!(joined.members.len(), 2);
        let playing = together.set(&code, &sam, true, 30.0).unwrap();
        assert!(playing.playing && playing.by.as_deref() == Some("s2"));
        let waiting = together.buffering(&code, &alex, true).unwrap();
        assert!(waiting.waiting && waiting.members[0].buffering);
        // Waiting, the position stands still.
        std::thread::sleep(Duration::from_millis(20));
        assert_eq!(together.get(&code).unwrap().position, waiting.position);
        assert!(!together.buffering(&code, &alex, false).unwrap().waiting);
        assert_eq!(together.sessions(&code), [1, 2]);
    }

    #[test]
    fn the_next_member_hosts_and_an_empty_group_ends() {
        let together = Together::default();
        let (alex, sam) = (Who::Session(1), Who::Linked(3, "u9".into()));
        let code = together
            .start(alex.clone(), "Alex".into(), 7, "Heat".into(), 0.0)
            .code;
        together.join(&code, sam.clone(), "Sam".into()).unwrap();
        assert_eq!(together.leave(&code, &alex).unwrap().host, "l3-u9");
        together.leave(&code, &sam);
        assert!(together.get(&code).is_none());
        assert_eq!(
            together.join(&code, alex, "Alex".into()).unwrap_err(),
            Refused::NoGroup
        );
    }

    #[test]
    fn starting_another_group_leaves_the_first() {
        let together = Together::default();
        let alex = Who::Session(1);
        let first = together
            .start(alex.clone(), "Alex".into(), 7, "Heat".into(), 0.0)
            .code;
        together.start(alex, "Alex".into(), 8, "Ran".into(), 0.0);
        assert!(together.get(&first).is_none());
    }
}
