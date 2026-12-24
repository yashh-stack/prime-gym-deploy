import { Coach, Counter, observe, rules } from "./motion.mjs";
import { unlock, storageKey } from "./vault.mjs";
const $ = (id) => document.getElementById(id),
  video = document.querySelector("video"),
  canvas = document.querySelector("canvas"),
  ctx = canvas.getContext("2d"),
  progress = document.querySelector("progress");
let session = null,
  finished = null,
  journal = null,
  lastUse = 0;
function text(id, value) {
  $(id).textContent = value;
}
function updateSave() {
  $("save").disabled = !journal || !finished;
}
function goal() {
  if (session) return;
  if (!$("goal").checkValidity()) return;
  text("target", $("goal").value);
  progress.max = Number($("goal").value);
  text(
    "joint",
    $("kind").value === "squat"
      ? "Track hip, knee and ankle."
      : "Track shoulder, elbow and wrist.",
  );
}
$("goal").oninput = goal;
$("kind").onchange = goal;
function stop(message = "Set ended. Camera and processing stopped.") {
  const s = session;
  if (!s) return;
  session = null;
  $("check").disabled = false;
  cancelAnimationFrame(s.handle);
  clearTimeout(s.timer);
  s.worker?.terminate();
  s.stream?.getTracks().forEach((t) => t.stop());
  video.onended = video.onerror = null;
  video.pause();
  video.srcObject = null;
  video.removeAttribute("src");
  video.load();
  if (s.url) URL.revokeObjectURL(s.url);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (const id of ["camera", "browse", "demo", "kind", "goal"])
    $(id).disabled = false;
  $("stop").disabled = true;
  $("empty").hidden = false;
  text("badge", "On device");
  text("message", message);
  if (s.mode === "check") {
    const passed =
      s.samples.length >= 3 &&
      s.counter.reps === 0 &&
      message === "Video complete.";
    text(
      "result",
      passed
        ? "Passed · SQLite opened, video decoded, " +
            s.samples.length +
            " frames analysed, zero false reps."
        : "Diagnostic incomplete · " + message,
    );
    $("check").disabled = false;
  } else if (s.mode !== "demo" && s.counter.reps > 0)
    finished = {
      id: s.id,
      exercise: s.kind,
      reps: s.counter.reps,
      goal: s.goal,
    };
  updateSave();
}
function draw(s, p, ms) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const counted = s.counter.sample(ms, p);
  const feedback = s.coach.update(ms, p, s.counter, counted, s.goal);
  if ($("cue").textContent !== feedback) text("cue", feedback);
  const n = s.counter.reps;
  text("reps", n);
  progress.value = n;
  if (!p) {
    text("joint", "Show one person and all three joints.");
    return;
  }
  const [a, b, c] = p.xy;
  ctx.strokeStyle = "#cdff75";
  ctx.lineWidth = Math.max(4, canvas.width * 0.008);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(...a);
  ctx.lineTo(...b);
  ctx.lineTo(...c);
  ctx.stroke();
  for (const [x, y] of p.xy) {
    ctx.beginPath();
    ctx.arc(x, y, canvas.width * 0.013, 0, Math.PI * 2);
    ctx.fillStyle = "#fff";
    ctx.fill();
  }
  text("joint", rules[s.kind].joint + " angle · " + Math.round(p.angle) + "°");
  if (s.mode === "demo" && n >= Math.min(3, s.goal))
    stop("Demo complete. Simulated sets are never saved.");
}
function schedule(s) {
  if (s !== session) return;
  s.handle = requestAnimationFrame(async (now) => {
    if (s !== session) return;
    if (s.mode === "demo") {
      const elapsed = now - s.start;
      const degrees = 105 + 72 * Math.cos((elapsed * Math.PI) / 1150);
      const t = (degrees * Math.PI) / 180;
      draw(
        s,
        {
          side: 0,
          angle: degrees,
          xy: [
            [400, 60],
            [400, 240],
            [400 + 155 * Math.sin(t), 240 - 155 * Math.cos(t)],
          ],
        },
        elapsed,
      );
      schedule(s);
      return;
    }
    if (video.readyState < 2 || video.currentTime === s.frame) {
      schedule(s);
      return;
    }
    s.frame = video.currentTime;
    try {
      const scale = Math.min(1, 320 / Math.max(video.videoWidth, video.videoHeight));
      const bitmap = await createImageBitmap(video, {
        resizeWidth: Math.max(1, Math.round(video.videoWidth * scale)),
        resizeHeight: Math.max(1, Math.round(video.videoHeight * scale)),
      });
      if (session !== s) {
        bitmap.close();
        return;
      }
      const ms = Math.round(s.frame * 1000);
      if (ms <= s.last) {
        bitmap.close();
        schedule(s);
        return;
      }
      s.last = ms;
      s.worker.postMessage({ frame: bitmap, ms }, [bitmap]);
      s.timer = setTimeout(() => {
        if (session === s)
          stop("Pose inference timed out. Try a shorter video.");
      }, 12000);
    } catch {
      if (s === session)
        stop("Unable to process this frame. Try another video.");
    }
  });
}
async function begin(mode, file) {
  if (session || !$("goal").reportValidity()) return;
  $("check").disabled = true;
  const kind = $("kind").value;
  goal();
  const s = (session = {
    mode,
    id: crypto.randomUUID(),
    kind,
    goal: Number($("goal").value),
    counter: new Counter(kind),
    coach: new Coach(kind),
    start: performance.now(),
    last: -1,
    samples: [],
  });
  finished = null;
  updateSave();
  for (const id of ["camera", "browse", "demo", "kind", "goal"])
    $(id).disabled = true;
  $("stop").disabled = false;
  $("empty").hidden = true;
  progress.value = 0;
  text("reps", "0");
  text("badge", mode === "demo" ? "Simulated movement" : "On device");
  text(
    "message",
    mode === "demo"
      ? "Simulated joint angles demonstrate up to three reps."
      : "Preparing pose model…",
  );
  text("speed", mode === "demo" ? "Simulated input" : "Measuring inference…");
  text("cue", "Begin in the starting position.");
  if (mode === "demo") {
    canvas.width = 800;
    canvas.height = 450;
    schedule(s);
    return;
  }
  try {
    s.worker = new Worker("pose-worker.js");
    s.worker.onerror = () => {
      if (session === s) stop("This browser could not start the pose worker.");
    };
    s.timer = setTimeout(() => {
      if (session === s) stop("Model took too long to load. Please retry.");
    }, 45000);
    s.worker.onmessage = async ({ data: d }) => {
      if (session !== s) return;
      clearTimeout(s.timer);
      if (d.error) {
        stop("Pose model unavailable. " + d.error);
        return;
      }
      if (d.ready) {
        try {
          if (mode === "camera") {
            text("message", "Waiting for camera access…");
            const stream = await navigator.mediaDevices.getUserMedia({
              video: { width: { ideal: 640 }, height: { ideal: 480 } },
              audio: false,
            });
            if (session !== s) {
              stream.getTracks().forEach((t) => t.stop());
              return;
            }
            s.stream = stream;
            video.srcObject = stream;
            stream.getVideoTracks()[0].onended = () => {
              if (session === s) stop("Camera disconnected.");
            };
          } else {
            s.url = URL.createObjectURL(file);
            video.src = s.url;
            video.onended = () => {
              if (session === s) stop("Video complete.");
            };
            video.onerror = () => {
              if (session === s) stop("Unsupported video. Try MP4 or WebM.");
            };
          }
          video.playbackRate = mode === "check" ? 0.5 : 1;
          await video.play();
          if (session !== s) return;
          text(
            "message",
            "Tracking locally. Keep the entire joint chain visible.",
          );
          schedule(s);
        } catch {
          if (session === s)
            stop(
              "Camera or video unavailable. Check permissions or try a different file.",
            );
        }
        return;
      }
      if (canvas.width !== d.width || canvas.height !== d.height) {
        canvas.width = d.width;
        canvas.height = d.height;
      }
      const p = observe(d.landmarks, s.kind, d.width, d.height, s.counter.side);
      draw(s, p, d.ms);
      s.samples.push(d.latency);
      if (s.samples.length > 100) s.samples.shift();
      const sorted = [...s.samples].sort((a, b) => a - b);
      if (s.mode === "video" && sorted.length >= 4) {
        const duration = sorted[Math.floor(sorted.length * 0.75)];
        const rate = duration > 190 ? 0.25 : duration > 90 ? 0.5 : 1;
        if (rate !== video.playbackRate) {
          video.playbackRate = rate;
          text(
            "message",
            rate === 1
              ? "Tracking at normal speed."
              : "Playing at " + rate + "× to reduce skipped movements.",
          );
        }
      }

      text(
        "speed",
        "Pose p95 · " +
          Math.round(sorted[Math.ceil(0.95 * sorted.length) - 1]) +
          " ms · " +
          sorted.length +
          " frames",
      );
      schedule(s);
    };
    s.worker.postMessage({ init: true });
  } catch {
    stop("Workers unavailable in this browser.");
  }
}
$("demo").onclick = () => begin("demo");
$("camera").onclick = () => begin("camera");
$("browse").onclick = () => $("videoFile").click();
$("stop").onclick = () => stop();
$("videoFile").onchange = (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (file) begin("video", file);
};
function showHistory() {
  const ol = document.querySelector("ol");
  ol.replaceChildren();
  for (const [time, kind, n, target] of journal.list()) {
    const li = document.createElement("li");
    li.textContent =
      new Date(time).toLocaleString() +
      " · " +
      kind +
      " · " +
      n +
      " / " +
      target;
    ol.append(li);
  }
}
function locked() {
  try {
    journal?.close();
    journal = null;
    $("login").hidden = false;
    $("unlocked").hidden = true;
    document.querySelector("ol").replaceChildren();
    text(
      "enter",
      localStorage.getItem(storageKey) ? "Unlock journal" : "Create journal",
    );
    text("feedback", "Guest mode");
    updateSave();
  } catch {
    text(
      "feedback",
      "Journal unavailable. Check storage access or retry shortly.",
    );
  }
}
$("login").onsubmit = async (e) => {
  e.preventDefault();
  $("enter").disabled = true;
  const field = e.target.querySelector("input");
  const pass = field.value;
  field.value = "";
  try {
    const SQL = await window.initSqlJs({ locateFile: (f) => "vendor/" + f });
    journal = await unlock(
      SQL,
      localStorage,
      pass,
      $("enter").textContent === "Create journal",
    );
    lastUse = Date.now();
    $("login").hidden = true;
    $("unlocked").hidden = false;
    showHistory();
    updateSave();
    text("feedback", "Unlocked for ten minutes after the last save.");
  } catch (err) {
    text("feedback", err.message);
  } finally {
    $("enter").disabled = false;
  }
};
$("save").onclick = async () => {
  if (!journal || !finished) return;
  const { id, exercise, reps, goal } = finished;
  $("save").disabled = true;
  try {
    await journal.save(id, exercise, reps, goal);
    finished = null;
    lastUse = Date.now();
    showHistory();
    text("feedback", "Saved on this browser.");
  } catch (err) {
    text("feedback", err.message);
  } finally {
    updateSave();
  }
};
$("lock").onclick = locked;
locked();
setInterval(() => {
  if (journal && Date.now() - lastUse >= 600000) locked();
}, 15000);
addEventListener("pagehide", () => {
  stop();
  locked();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && session?.mode === "camera")
    stop("Camera stopped when the tab was hidden.");
});

$("check").onclick = async () => {
  if (session || !$("goal").reportValidity()) return;
  $("check").disabled = true;
  text("result", "Checking SQLite and running a test clip…");
  try {
    const SQL = await window.initSqlJs({ locateFile: (f) => "vendor/" + f });
    const db = new SQL.Database();
    if (db.exec("SELECT 21+21")[0].values[0][0] !== 42)
      throw Error("SQLite failed");
    db.close();
    const sample = await fetch("pattern.mp4");
    if (!sample.ok) throw Error("Missing test clip");
    const file = await sample.blob();
    if (!session) await begin("check", file);
  } catch (e) {
    text("result", "Device check failed · " + e.message);
  } finally {
    if (!session) $("check").disabled = false;
  }
};
