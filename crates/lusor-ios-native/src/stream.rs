//! CoreDevice display media stream: audio and video over `displayservice`,
//! an HEVC depacketizer, keyframe requests until the first keyframe, and RTCP
//! liveness every 2 s. HID requires this stream to stay live; access units and
//! [`crate::audio`] units go to optional sinks or are dropped.

use std::sync::atomic::{AtomicU8, AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};

use idevice::ReadWrite;
use idevice::RsdService;
use idevice::services::core_device::display_stream::{
    CallInfoBlob, DisplayServiceClient, HevcDepacketizer, RtpPacket, build_keyframe_request,
    build_liveness, build_screen_audio_offer, build_screen_video_offer,
    build_start_audio_parameters, build_start_video_parameters, is_rtcp,
};
use idevice::tcp::handle::UdpSocketHandle;
use tokio::task::JoinHandle;

use crate::audio::{AudioSink, Depacketizer};
use crate::{AuSink, Conn, Error, Result, tx};

/// Default CoreDevice `VideoStreamForDisplayID` (primary display).
pub(crate) const DEFAULT_DISPLAY_ID: i64 = 1;
/// Fallback CoreDevice display IDs probed on dual-display devices when the
/// primary display streams zero video RTP packets.
pub(crate) const CANDIDATE_DISPLAY_IDS: [i64; 3] = [DEFAULT_DISPLAY_ID, 2, 0];
const MEDIA_INFO_TIMEOUT: Duration = Duration::from_secs(3);

/// Error code returned when iOS rejects `startMediaStream` because a phone or
/// VoIP call is active (CoreDevice error 9022).
const CALL_IN_PROGRESS_CODE: &str = "call_in_progress";

#[derive(Default)]
struct StreamStats {
    video_rx_datagrams: AtomicU64,
    video_rtcp_packets: AtomicU64,
    video_units_emitted: AtomicU64,
    audio_rx_datagrams: AtomicU64,
}

#[derive(Debug, Clone, Copy, Default)]
pub(crate) struct StreamStatsSnapshot {
    pub(crate) video_rx_datagrams: u64,
    pub(crate) video_rtcp_packets: u64,
    pub(crate) video_units_emitted: u64,
    pub(crate) audio_rx_datagrams: u64,
}

impl StreamStatsSnapshot {
    pub(crate) const fn video_rtp_datagrams(self) -> u64 {
        self.video_rx_datagrams
            .saturating_sub(self.video_rtcp_packets)
    }
}

impl StreamStats {
    fn snapshot(&self) -> StreamStatsSnapshot {
        StreamStatsSnapshot {
            video_rx_datagrams: self.video_rx_datagrams.load(Ordering::Relaxed),
            video_rtcp_packets: self.video_rtcp_packets.load(Ordering::Relaxed),
            video_units_emitted: self.video_units_emitted.load(Ordering::Relaxed),
            audio_rx_datagrams: self.audio_rx_datagrams.load(Ordering::Relaxed),
        }
    }
}

struct MediaTransport {
    audio: Arc<UdpSocketHandle>,
    video: Arc<UdpSocketHandle>,
    rx_ip: String,
    tx_ip: String,
    sinks: Sinks,
}

/// One HEVC access unit (Annex-B).
#[derive(Debug, Clone)]
pub struct AccessUnit {
    /// Annex-B encoded HEVC access unit bytes.
    pub data: Vec<u8>,
    /// RTP timestamp of this access unit.
    pub rtp_timestamp: u32,
    /// Whether this access unit contains an IRAP keyframe NAL.
    pub keyframe: bool,
    /// Host timestamp when this unit's first packet arrived.
    pub received: Instant,
    /// True if an RTP sequence gap occurred before or during this unit.
    pub lost: bool,
}

#[derive(Clone, Default)]
pub(crate) struct Sinks {
    pub(crate) video: Option<Arc<AuSink>>,
    pub(crate) audio: Option<Arc<AudioSink>>,
}

pub(crate) struct Stream {
    client: DisplayServiceClient<Box<dyn ReadWrite>>,
    tasks: Vec<JoinHandle<()>>,
    keyframes: Arc<Keyframes>,
    stats: Arc<StreamStats>,
    display_id: i64,
    pending_display_id: Option<i64>,
    candidate_display_ids: Vec<i64>,
    rejected_display_ids: Vec<i64>,
    allow_alternate_displays: bool,
    /// Latest time an input waits for this media stream's first video packet.
    live_deadline: tokio::time::Instant,
    /// Sockets, tunnel addresses, and sinks reused by [`Stream::restart_in_place`].
    transport: MediaTransport,
}

/// A key frame request that cannot be handed to the tunnel within this bound
/// (backpressure) is abandoned so it never blocks the session.
const FIR_SEND_TIMEOUT: Duration = Duration::from_secs(2);

/// What a key frame request (RTCP FIR) needs: the video socket, our SSRC,
/// the phone's (known from its first packet) and the FIR sequence number.
pub(crate) struct Keyframes {
    video: Arc<UdpSocketHandle>,
    ssrc: u32,
    peer: AtomicU32,
    seq: AtomicU8,
    first_video: OnceLock<tokio::time::Instant>,
}

impl Keyframes {
    /// Whether the phone's first RTP packet has arrived.
    pub(crate) fn started(&self) -> bool {
        self.peer.load(Ordering::Acquire) != 0
    }

    pub(crate) async fn request(&self) -> bool {
        let peer = self.peer.load(Ordering::Acquire);
        if peer == 0 {
            return false;
        }
        let seq = self.seq.fetch_add(1, Ordering::AcqRel).wrapping_add(1);
        let send = self.video.send_to(
            50001,
            build_keyframe_request(self.ssrc, "lusor-web", peer, &[], seq),
        );
        matches!(
            tokio::time::timeout(FIR_SEND_TIMEOUT, send).await,
            Ok(Ok(()))
        )
    }
}

/// How long after a stream starts an input may wait for its first video packet.
const FIRST_VIDEO_WAIT: Duration = Duration::from_secs(1);
const FIRST_VIDEO_POLL: Duration = Duration::from_millis(5);
/// The phone can still discard touches for a few hundred milliseconds after the
/// first video packet (measured on an iPhone 14 Plus, iOS 27.2).
const INPUT_LIVE_GAP: Duration = Duration::from_millis(500);

/// Wait until [`INPUT_LIVE_GAP`] after `first_video`, polling for it until
/// `deadline`. Returns `false` when no video arrived by then, and returns
/// without yielding once the gap has passed.
async fn wait_input_live(
    first_video: impl Fn() -> Option<tokio::time::Instant>,
    deadline: tokio::time::Instant,
) -> bool {
    loop {
        let now = tokio::time::Instant::now();
        if let Some(at) = first_video() {
            let live_at = at + INPUT_LIVE_GAP;
            if now < live_at {
                tokio::time::sleep_until(live_at).await;
            }
            return true;
        }
        if now >= deadline {
            return false;
        }
        tokio::time::sleep_until(deadline.min(now + FIRST_VIDEO_POLL)).await;
    }
}

impl Stream {
    /// Wait until the phone acts on input sent over this stream. It accepts
    /// `startMediaStream` and ACKs HID reports before then, but can
    /// silently discard them. Free once the stream has been live for
    /// [`INPUT_LIVE_GAP`]; a stream that never sends video delays input only
    /// until its deadline, not on every call.
    pub(crate) async fn wait_input_live(&self) -> bool {
        wait_input_live(
            || self.keyframes.first_video.get().copied(),
            self.live_deadline,
        )
        .await
    }

    /// This stream's key frame sender for out-of-band key frame requests
    /// ([`crate::KeyframeHandle`]).
    pub(crate) fn keyframes(&self) -> Arc<Keyframes> {
        self.keyframes.clone()
    }

    pub(crate) fn display_id(&self) -> i64 {
        self.display_id
    }

    pub(crate) fn stats(&self) -> StreamStatsSnapshot {
        self.stats.snapshot()
    }

    pub(crate) fn reconnect_display_id(&self) -> i64 {
        if !self.allow_alternate_displays {
            return DEFAULT_DISPLAY_ID;
        }
        self.pending_display_id.unwrap_or(self.display_id)
    }

    pub(crate) fn rejected_display_ids(&self) -> &[i64] {
        &self.rejected_display_ids
    }

    pub(crate) fn set_allow_alternate_displays(&mut self, allow: bool) {
        self.allow_alternate_displays = allow;
    }

    pub(crate) fn set_candidate_display_ids(&mut self, ids: Vec<i64>) {
        if !ids.is_empty() {
            self.candidate_display_ids = ids;
        }
    }

    fn next_candidate_display_id(&self) -> i64 {
        let candidates: &[i64] = if self.candidate_display_ids.is_empty() {
            &CANDIDATE_DISPLAY_IDS
        } else {
            &self.candidate_display_ids
        };
        let cur = candidates
            .iter()
            .position(|&id| id == self.display_id)
            .unwrap_or(0);
        for offset in 1..=candidates.len() {
            let candidate = candidates[(cur + offset) % candidates.len()];
            if candidate == DEFAULT_DISPLAY_ID || !self.rejected_display_ids.contains(&candidate) {
                return candidate;
            }
        }
        DEFAULT_DISPLAY_ID
    }

    /// Switch this media stream in place to `target_display_id`, falling back to
    /// [`DEFAULT_DISPLAY_ID`] if the device rejects the alternate display ID.
    pub(crate) async fn switch_display_in_place(&mut self, target_display_id: i64) -> Result<i64> {
        let next_display_id = if self.allow_alternate_displays {
            target_display_id
        } else {
            DEFAULT_DISPLAY_ID
        };
        self.pending_display_id = Some(next_display_id);
        abort_and_join_tasks(&mut self.tasks).await;
        stop_in_place(&mut self.client).await?;
        drain_udp(&self.transport.audio, &self.transport.video).await;
        let begin_result = begin_with_fallback(
            &mut self.client,
            &self.transport,
            next_display_id,
            &mut self.rejected_display_ids,
        )
        .await;
        self.pending_display_id = None;
        let (tasks, keyframes, stats, active_display_id) = begin_result?;
        if active_display_id != self.display_id {
            log::info!(
                "display stream switched display_id {} -> {}",
                self.display_id,
                active_display_id
            );
        }
        self.display_id = active_display_id;
        self.tasks = tasks;
        self.keyframes = keyframes;
        self.stats = stats;
        self.live_deadline = tokio::time::Instant::now() + FIRST_VIDEO_WAIT;
        Ok(active_display_id)
    }

    /// Stop this media stream and start a new one (opening with a key frame)
    /// over the same `displayservice` connection and sockets, avoiding a new
    /// connection inside a routed tunnel. Drains leftover datagrams before
    /// restarting.
    pub(crate) async fn restart_in_place(&mut self) -> Result<()> {
        let snap = self.stats.snapshot();
        let video_rtp_datagrams = snap.video_rtp_datagrams();
        let next_display_id = if !self.allow_alternate_displays {
            DEFAULT_DISPLAY_ID
        } else if snap.video_units_emitted == 0
            && video_rtp_datagrams == 0
            && (self.display_id != DEFAULT_DISPLAY_ID || snap.audio_rx_datagrams > 0)
        {
            self.next_candidate_display_id()
        } else {
            self.display_id
        };
        let _ = self.switch_display_in_place(next_display_id).await?;
        Ok(())
    }

    /// Stop the tasks, then stopMediaStream (bounded to 3 s).
    /// Returns `true` when `stopMediaStream` succeeds cleanly.
    pub(crate) async fn stop(mut self) -> bool {
        for t in &self.tasks {
            t.abort();
        }
        matches!(
            tokio::time::timeout(Duration::from_secs(3), self.client.stop_media_stream()).await,
            Ok(Ok(_))
        )
    }
}

impl Drop for Stream {
    fn drop(&mut self) {
        for t in &self.tasks {
            t.abort();
        }
    }
}

/// Abort every spawned stream task in a first pass before awaiting any join
/// handle so cancellation or timeout during join cannot detach un-aborted tasks.
async fn abort_and_join_tasks(tasks: &mut Vec<tokio::task::JoinHandle<()>>) {
    let handles = std::mem::take(tasks);
    for task in &handles {
        task.abort();
    }
    for task in handles {
        let _ = task.await;
    }
}

/// How long an in-place restart waits for `stopMediaStream` before falling
/// back to a reconnect.
const STOP_IN_PLACE_TIMEOUT: Duration = Duration::from_millis(1500);

async fn stop_in_place(client: &mut DisplayServiceClient<Box<dyn ReadWrite>>) -> Result<()> {
    match tokio::time::timeout(STOP_IN_PLACE_TIMEOUT, client.stop_media_stream()).await {
        Ok(Ok(_)) => Ok(()),
        Ok(Err(e)) => Err(tx("stopMediaStream")(e)),
        Err(_) => Err(Error::new(
            "transport",
            format!(
                "stopMediaStream: no answer in {} ms",
                STOP_IN_PLACE_TIMEOUT.as_millis()
            ),
        )),
    }
}

async fn drain_udp(audio: &UdpSocketHandle, video: &UdpSocketHandle) {
    for socket in [audio, video] {
        while let Ok(Ok(_)) = tokio::time::timeout(Duration::ZERO, socket.recv()).await {}
    }
}

/// Queries CoreDevice `displayservice` media support info (advertised displays
/// and screen-sharing capabilities) with a bounded timeout.
pub(crate) async fn query_media_support_info(conn: &mut Conn) -> Result<plist::Value> {
    let (tcp, hs) = conn;
    tokio::time::timeout(MEDIA_INFO_TIMEOUT, async {
        let mut client = DisplayServiceClient::connect_rsd(tcp, hs)
            .await
            .map_err(tx("displayservice connect"))?;
        client
            .get_media_support_info()
            .await
            .map_err(tx("getMediaSupportInfo"))
    })
    .await
    .unwrap_or_else(|_| {
        Err(Error::new(
            "timeout",
            format!(
                "getMediaSupportInfo: no answer in {} ms",
                MEDIA_INFO_TIMEOUT.as_millis()
            ),
        ))
    })
}

/// Queries CoreDevice `displayservice` active media-stream server status with
/// a bounded timeout.
pub(crate) async fn query_media_stream_server_status(conn: &mut Conn) -> Result<plist::Value> {
    let (tcp, hs) = conn;
    tokio::time::timeout(MEDIA_INFO_TIMEOUT, async {
        let mut client = DisplayServiceClient::connect_rsd(tcp, hs)
            .await
            .map_err(tx("displayservice connect"))?;
        client
            .get_media_stream_server_status()
            .await
            .map_err(tx("getMediaStreamServerStatus"))
    })
    .await
    .unwrap_or_else(|_| {
        Err(Error::new(
            "timeout",
            format!(
                "getMediaStreamServerStatus: no answer in {} ms",
                MEDIA_INFO_TIMEOUT.as_millis()
            ),
        ))
    })
}

pub(crate) async fn start(
    conn: &mut Conn,
    sinks: Sinks,
    display_id: i64,
    candidate_display_ids: &[i64],
    rejected_display_ids: &[i64],
    allow_alternate_displays: bool,
) -> Result<Stream> {
    let (tcp, hs) = conn;
    let mut client = DisplayServiceClient::connect_rsd(tcp, hs)
        .await
        .map_err(tx("displayservice connect"))?;
    let io =
        |w: &'static str| move |e: std::io::Error| Error::new("transport", format!("{w}: {e}"));
    let transport = MediaTransport {
        audio: Arc::new(tcp.bind_udp(0).await.map_err(io("bind audio"))?),
        video: Arc::new(tcp.bind_udp(0).await.map_err(io("bind video"))?),
        rx_ip: tcp.host_ip().to_string(),
        tx_ip: tcp.peer_ip().to_string(),
        sinks,
    };
    let target_display_id = if allow_alternate_displays {
        display_id
    } else {
        DEFAULT_DISPLAY_ID
    };
    let mut rejected = rejected_display_ids.to_vec();
    let (tasks, keyframes, stats, active_display_id) =
        begin_with_fallback(&mut client, &transport, target_display_id, &mut rejected).await?;
    let candidates = if candidate_display_ids.is_empty() {
        CANDIDATE_DISPLAY_IDS.to_vec()
    } else {
        candidate_display_ids.to_vec()
    };
    Ok(Stream {
        client,
        tasks,
        keyframes,
        stats,
        display_id: active_display_id,
        pending_display_id: None,
        candidate_display_ids: candidates,
        rejected_display_ids: rejected,
        allow_alternate_displays,
        live_deadline: tokio::time::Instant::now() + FIRST_VIDEO_WAIT,
        transport,
    })
}

async fn begin_with_fallback(
    client: &mut DisplayServiceClient<Box<dyn ReadWrite>>,
    transport: &MediaTransport,
    target_display_id: i64,
    rejected_display_ids: &mut Vec<i64>,
) -> Result<(Vec<JoinHandle<()>>, Arc<Keyframes>, Arc<StreamStats>, i64)> {
    match begin(client, transport, target_display_id).await {
        Ok((tasks, keyframes, stats)) => Ok((tasks, keyframes, stats, target_display_id)),
        Err(e) if e.code == CALL_IN_PROGRESS_CODE || target_display_id == DEFAULT_DISPLAY_ID => {
            Err(e)
        }
        Err(e) => {
            log::warn!(
                "display stream start with display_id={target_display_id} failed ({e}); falling back to display_id={DEFAULT_DISPLAY_ID}"
            );
            // INVARIANT: propagate stop_in_place failures so a timed-out RemoteXPC read
            // triggers a clean reconnect rather than reusing a desynced H2 stream.
            stop_in_place(client).await?;
            drain_udp(&transport.audio, &transport.video).await;
            let (tasks, keyframes, stats) = begin(client, transport, DEFAULT_DISPLAY_ID).await?;
            if !rejected_display_ids.contains(&target_display_id) {
                rejected_display_ids.push(target_display_id);
            }
            Ok((tasks, keyframes, stats, DEFAULT_DISPLAY_ID))
        }
    }
}

/// startMediaStream for audio and video on `client`, sent to `transport`'s
/// sockets, then the tasks that receive them and keep the stream alive.
async fn begin(
    client: &mut DisplayServiceClient<Box<dyn ReadWrite>>,
    transport: &MediaTransport,
    display_id: i64,
) -> Result<(Vec<JoinHandle<()>>, Arc<Keyframes>, Arc<StreamStats>)> {
    let MediaTransport {
        audio,
        video,
        rx_ip,
        tx_ip,
        sinks,
    } = transport;
    const CLIENT_SUPPORTED_FEATURES: u64 = 140;
    let info = CallInfoBlob {
        call_id: 0,
        client_version: 1,
        device_type: "Mac17,7".into(),
        framework_version: "2205.3.1".into(),
        os_version: "25F71".into(),
        device_name: None,
        audio_device_uid: None,
    };
    let session = uuid::Uuid::new_v4();
    let acall = uuid::Uuid::new_v4().to_string().to_uppercase();
    let aoffer = build_screen_audio_offer(&acall, &info).map_err(tx("audio offer"))?;
    let ap = build_start_audio_parameters(
        rx_ip,
        audio.local_port(),
        tx_ip,
        50000,
        aoffer,
        CLIENT_SUPPORTED_FEATURES,
        session,
    );
    client
        .start_media_stream(ap)
        .await
        .map_err(tx("audio startMediaStream"))?;
    let vcall = uuid::Uuid::new_v4().to_string().to_uppercase();
    let ssrc = uuid::Uuid::new_v4().as_u128() as u32;
    let voffer = build_screen_video_offer(&vcall, &info, ssrc).map_err(tx("video offer"))?;
    let vp = build_start_video_parameters(
        rx_ip,
        video.local_port(),
        tx_ip,
        50001,
        voffer,
        CLIENT_SUPPORTED_FEATURES,
        display_id,
        session,
    );
    client
        .start_media_stream(vp)
        .await
        .map_err(tx("video startMediaStream"))?;

    let keyframes = Arc::new(Keyframes {
        video: video.clone(),
        ssrc,
        peer: AtomicU32::new(0),
        seq: AtomicU8::new(0),
        first_video: OnceLock::new(),
    });
    let stats = Arc::new(StreamStats::default());
    let mut tasks = Vec::new();
    {
        let v = video.clone();
        let kf = keyframes.clone();
        let st = stats.clone();
        let sink = sinks.video.clone();
        tasks.push(tokio::spawn(async move {
            let mut units = Units::new();
            let mut last_kf_req: Option<Instant> = None;
            let mut seen_key = false;
            let mut peer: Option<u32> = None;
            while let Ok(dg) = v.recv().await {
                let arrived = Instant::now();
                st.video_rx_datagrams.fetch_add(1, Ordering::Relaxed);
                if is_rtcp(&dg.data) {
                    st.video_rtcp_packets.fetch_add(1, Ordering::Relaxed);
                    continue;
                }
                let Some(p) = RtpPacket::parse(&dg.data) else {
                    continue;
                };
                kf.peer.store(p.ssrc, Ordering::Release);
                kf.first_video.get_or_init(tokio::time::Instant::now);
                if peer.is_some_and(|known| known != p.ssrc) {
                    units = Units::new();
                    last_kf_req = None;
                    seen_key = false;
                }
                peer = Some(p.ssrc);
                if !seen_key && last_kf_req.is_none_or(|t| t.elapsed() > Duration::from_secs(2)) {
                    last_kf_req = Some(Instant::now());
                    kf.request().await;
                }
                units.push(&p, arrived, |unit| {
                    seen_key |= unit.keyframe;
                    st.video_units_emitted.fetch_add(1, Ordering::Relaxed);
                    if let Some(s) = &sink {
                        s(unit);
                    }
                });
            }
            log::info!("video receiver ended");
        }));
    }
    {
        let audio = audio.clone();
        let st = stats.clone();
        let sink = sinks.audio.clone();
        tasks.push(tokio::spawn(async move {
            let mut depacketizer = Depacketizer::default();
            while let Ok(dg) = audio.recv().await {
                st.audio_rx_datagrams.fetch_add(1, Ordering::Relaxed);
                let Some(sink) = &sink else { continue };
                for unit in depacketizer.push(&dg.data, Instant::now()) {
                    sink(unit);
                }
            }
        }));
    }
    {
        let v = video.clone();
        tasks.push(tokio::spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_secs(2)).await;
                if v.send_to(50001, build_liveness(ssrc, "lusor-web", &[]))
                    .await
                    .is_err()
                {
                    log::info!("rtcp liveness send failed");
                    break;
                }
            }
        }));
    }
    {
        // INVARIANT: without RTCP liveness on port 50000, iOS terminates the
        // screen-audio RTP stream ~56 s after startMediaStream.
        let a = audio.clone();
        let audio_ssrc = uuid::Uuid::new_v4().as_u128() as u32;
        tasks.push(tokio::spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_secs(2)).await;
                if a.send_to(50000, build_liveness(audio_ssrc, "lusor-web", &[]))
                    .await
                    .is_err()
                {
                    log::info!("audio rtcp liveness send failed");
                    break;
                }
            }
        }));
    }
    Ok((tasks, keyframes, stats))
}

/// The video's RTP packets, in arrival order, to access units: a unit ends
/// at its marker packet or at the next timestamp.
struct Units {
    dep: HevcDepacketizer,
    au: Vec<u8>,
    au_ts: Option<u32>,
    au_received: Instant,
    /// Sequence gap observed since the last emitted unit. Marks the next
    /// emitted unit because the depacketizer may buffer packets before
    /// skipping a gap.
    au_lost: bool,
    next_seq: Option<u16>,
}

impl Units {
    fn new() -> Self {
        Self {
            dep: HevcDepacketizer::new(),
            au: Vec::new(),
            au_ts: None,
            au_received: Instant::now(),
            au_lost: false,
            next_seq: None,
        }
    }

    /// One packet, which hands on any unit it ends.
    fn push(&mut self, p: &RtpPacket, arrived: Instant, mut emit: impl FnMut(AccessUnit)) {
        let gap = self.next_seq.is_some_and(|next| next != p.sequence_number);
        self.next_seq = Some(p.sequence_number.wrapping_add(1));
        if let Some(ts) = self
            .au_ts
            .filter(|t| *t != p.timestamp && !self.au.is_empty())
        {
            let lost = self.au_lost || gap;
            emit(self.take(ts, lost));
        }
        if self.au_ts != Some(p.timestamp) {
            self.au_received = arrived;
        }
        self.au_lost |= gap;
        self.au_ts = Some(p.timestamp);
        self.dep.push(p.sequence_number, p.timestamp, p.payload);
        self.au.extend_from_slice(&self.dep.take_output());
        if p.marker && !self.au.is_empty() {
            let lost = self.au_lost;
            emit(self.take(p.timestamp, lost));
            self.au_ts = None;
        }
    }

    fn take(&mut self, rtp_timestamp: u32, lost: bool) -> AccessUnit {
        let data = std::mem::take(&mut self.au);
        self.au_lost = false;
        AccessUnit {
            keyframe: has_irap(&data),
            data,
            rtp_timestamp,
            received: self.au_received,
            lost,
        }
    }
}

/// True if the Annex-B access unit holds an IRAP (keyframe) NAL (types 16..=23).
fn has_irap(b: &[u8]) -> bool {
    let mut i = 0;
    while i + 4 < b.len() {
        if b[i] == 0 && b[i + 1] == 0 && b[i + 2] == 1 {
            if (16..=23).contains(&((b[i + 3] >> 1) & 0x3f)) {
                return true;
            }
            i += 3;
        } else {
            i += 1;
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use std::sync::atomic::{AtomicUsize, Ordering};

    fn poll_once(f: impl Future<Output = bool>) -> std::task::Poll<bool> {
        let mut f = std::pin::pin!(f);
        f.as_mut()
            .poll(&mut std::task::Context::from_waker(std::task::Waker::noop()))
    }

    #[tokio::test]
    async fn input_waits_for_the_first_video_packet_and_the_live_gap() {
        let start = tokio::time::Instant::now();
        let arrives = start + Duration::from_millis(20);
        let first_video = || (tokio::time::Instant::now() >= arrives).then_some(arrives);
        assert!(wait_input_live(first_video, start + Duration::from_secs(30)).await);
        assert!(tokio::time::Instant::now() >= arrives + INPUT_LIVE_GAP);
    }

    #[tokio::test]
    async fn input_on_a_live_stream_does_not_wait() {
        let now = tokio::time::Instant::now();
        let Some(live) = now.checked_sub(INPUT_LIVE_GAP) else {
            return;
        };
        assert_eq!(
            poll_once(wait_input_live(|| Some(live), now)),
            std::task::Poll::Ready(true)
        );
    }

    #[tokio::test]
    async fn input_without_video_waits_only_until_the_deadline() {
        let deadline = tokio::time::Instant::now() + Duration::from_millis(30);
        assert!(!wait_input_live(|| None, deadline).await);
        assert!(tokio::time::Instant::now() >= deadline);
        assert_eq!(
            poll_once(wait_input_live(|| None, deadline)),
            std::task::Poll::Ready(false)
        );
    }

    struct CountOnDrop(Arc<AtomicUsize>);

    impl Drop for CountOnDrop {
        fn drop(&mut self) {
            self.0.fetch_add(1, Ordering::SeqCst);
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn abort_and_join_tasks_aborts_all_handles_before_first_join_await() {
        let dropped = Arc::new(AtomicUsize::new(0));
        let (release_tx, release_rx) = std::sync::mpsc::channel::<()>();
        let (entered_tx, entered_rx) = tokio::sync::oneshot::channel::<()>();

        // Task 0 simulates a task stuck in a slow synchronous sink callback so its
        // join handle cannot finish until release_tx fires.
        let slow_task = tokio::spawn(async move {
            let _ = entered_tx.send(());
            let _ = release_rx.recv_timeout(Duration::from_secs(5));
        });

        let guard1 = CountOnDrop(dropped.clone());
        let (s1_tx, s1_rx) = tokio::sync::oneshot::channel::<()>();
        let sibling_1 = tokio::spawn(async move {
            let _guard = guard1;
            let _ = s1_tx.send(());
            std::future::pending::<()>().await;
        });

        let guard2 = CountOnDrop(dropped.clone());
        let (s2_tx, s2_rx) = tokio::sync::oneshot::channel::<()>();
        let sibling_2 = tokio::spawn(async move {
            let _guard = guard2;
            let _ = s2_tx.send(());
            std::future::pending::<()>().await;
        });

        entered_rx.await.expect("slow task should start");
        s1_rx.await.expect("sibling 1 should start");
        s2_rx.await.expect("sibling 2 should start");
        let mut tasks = vec![slow_task, sibling_1, sibling_2];

        // Even when joining the first task times out and cancels abort_and_join_tasks,
        // all remaining tasks must already have been aborted and dropped their guards.
        let timed_out =
            tokio::time::timeout(Duration::from_millis(60), abort_and_join_tasks(&mut tasks)).await;
        assert!(timed_out.is_err(), "first join should time out as expected");
        assert!(tasks.is_empty());

        let deadline = Instant::now() + Duration::from_secs(2);
        while dropped.load(Ordering::SeqCst) < 2 && Instant::now() < deadline {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        assert_eq!(
            dropped.load(Ordering::SeqCst),
            2,
            "sibling tasks must be aborted before awaiting the first join handle"
        );

        let _ = release_tx.send(());
    }
}
