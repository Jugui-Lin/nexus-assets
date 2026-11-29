use std::{
    collections::{HashMap, VecDeque},
    sync::{LazyLock, Mutex, MutexGuard},
    time::{Duration, Instant},
};
use tokio::sync::oneshot;
use uuid::Uuid;

type RequestKey = (String, Uuid);

#[derive(Default)]
struct MenuRequests {
    active: HashMap<RequestKey, oneshot::Sender<()>>,
    cancelled: VecDeque<(RequestKey, Instant)>,
}

impl MenuRequests {
    fn reserve(&mut self, key: RequestKey, now: Instant) -> Option<oneshot::Receiver<()>> {
        self.discard_expired(now);
        if self.active.contains_key(&key) || self.cancelled.iter().any(|(id, _)| id == &key) {
            return None;
        }
        let (signal, receiver) = oneshot::channel();
        self.active.insert(key, signal);
        Some(receiver)
    }

    fn cancel(&mut self, key: RequestKey, now: Instant) {
        self.discard_expired(now);
        if let Some(signal) = self.active.remove(&key) {
            let _ = signal.send(());
        }
        // A cancellation IPC can arrive before the asynchronous show command starts.
        if !self.cancelled.iter().any(|(id, _)| id == &key) {
            if self.cancelled.len() == 32 {
                self.cancelled.pop_front();
            }
            self.cancelled.push_back((key, now));
        }
    }

    fn discard_expired(&mut self, now: Instant) {
        while self
            .cancelled
            .front()
            .is_some_and(|(_, time)| now.duration_since(*time) >= Duration::from_secs(10))
        {
            self.cancelled.pop_front();
        }
    }
}

static REQUESTS: LazyLock<Mutex<MenuRequests>> = LazyLock::new(Mutex::default);

fn requests() -> MutexGuard<'static, MenuRequests> {
    REQUESTS.lock().unwrap_or_else(|error| error.into_inner())
}

pub(super) struct Reservation(RequestKey);

impl Drop for Reservation {
    fn drop(&mut self) {
        requests().active.remove(&self.0);
    }
}

pub(super) fn reserve(window: &str, id: Uuid) -> Option<(Reservation, oneshot::Receiver<()>)> {
    let key = (window.to_owned(), id);
    let receiver = requests().reserve(key.clone(), Instant::now())?;
    Some((Reservation(key), receiver))
}

pub(super) fn cancel(window: &str, id: Uuid) {
    requests().cancel((window.to_owned(), id), Instant::now());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cancellation_signals_active_requests_and_blocks_late_starts_only_in_the_same_window() {
        let mut requests = MenuRequests::default();
        let now = Instant::now();
        let key = ("first".to_owned(), Uuid::new_v4());
        let mut receiver = requests.reserve(key.clone(), now).unwrap();
        requests.cancel(key.clone(), now);
        assert_eq!(receiver.try_recv(), Ok(()));
        assert!(requests.reserve(key.clone(), now).is_none());
        assert!(requests.reserve(("other".to_owned(), key.1), now).is_some());

        let early = ("first".to_owned(), Uuid::new_v4());
        requests.cancel(early.clone(), now);
        assert!(requests.reserve(early, now).is_none());
        assert!(requests
            .reserve(key, now + Duration::from_secs(10))
            .is_some());
    }
}
