export const rules = {
  squat: { ids: [23, 25, 27], low: 95, high: 155, joint: "knee" },
  curl: { ids: [11, 13, 15], low: 50, high: 150, joint: "elbow" },
  pushup: { ids: [11, 13, 15], low: 90, high: 155, joint: "elbow" },
};
export function observe(people, kind, width, height, previous = null) {
  if (people.length !== 1 || !(width > 0 && height > 0)) return null;
  const poses = [];
  for (const side of [0, 1]) {
    const points = rules[kind].ids.map((i) => people[0][i + side]);
    if (
      !points.every(
        (p) =>
          p &&
          Number.isFinite(p.visibility) &&
          p.visibility >= 0.65 &&
          p.x >= 0 &&
          p.x <= 1 &&
          p.y >= 0 &&
          p.y <= 1,
      )
    )
      continue;
    const xy = points.map((p) => [p.x * width, p.y * height]);
    const [a, b, c] = xy;
    const dx = a[0] - b[0],
      dy = a[1] - b[1],
      ex = c[0] - b[0],
      ey = c[1] - b[1];
    if (
      Math.min(Math.hypot(dx, dy), Math.hypot(ex, ey)) <
      Math.min(width, height) * 0.035
    )
      continue;
    const angle =
      (Math.atan2(Math.abs(dx * ey - dy * ex), dx * ex + dy * ey) * 180) /
      Math.PI;
    poses.push({
      angle,
      side,
      xy,
      confidence: Math.min(...points.map((p) => p.visibility)),
    });
  }
  return (
    poses.find((p) => p.side === previous) ??
    poses.sort((a, b) => b.confidence - a.confidence)[0] ??
    null
  );
}
export class Counter {
  constructor(kind) {
    if (!Object.hasOwn(rules, kind)) throw Error("Unknown exercise");
    this.rule = rules[kind];
    this.reps = 0;
    this.last = -1;
    this.reset();
  }
  reset() {
    this.phase = "waiting";
    this.side = null;
    this.since = null;
    this.lastValid = null;
  }
  sample(ms, p) {
    if (!Number.isFinite(ms) || ms < 0 || ms <= this.last) return false;
    this.last = ms;
    if (this.lastValid !== null && ms - this.lastValid > 500) this.reset();
    if (
      !p ||
      !Number.isFinite(p.angle) ||
      p.angle < 0 ||
      p.angle > 180 ||
      ![0, 1].includes(p.side)
    ) {
      this.since = null;
      return false;
    }
    if (this.side !== null && p.side !== this.side) this.reset();
    this.side = p.side;
    this.lastValid = ms;
    const flex = this.phase === "extended";
    if (flex ? p.angle > this.rule.low : p.angle < this.rule.high) {
      this.since = null;
      return false;
    }
    this.since ??= ms;
    if (ms - this.since < 110) return false;
    this.since = null;
    const done = this.phase === "flexed";
    if (done) this.reps++;
    this.phase = flex ? "flexed" : "extended";
    return done;
  }
}

const cues = {
  squat: {
    start: "Stand tall to start.",
    bend: "Bend your knees to start the squat.",
    return: "Stand tall to finish the squat.",
  },
  curl: {
    start: "Start with your working arm extended.",
    bend: "Bend your elbow to curl.",
    return: "Lower back to the starting position.",
  },
  pushup: {
    start: "Start with your arms extended.",
    bend: "Bend your elbows to lower.",
    return: "Press back to the starting position.",
  },
};

export class Coach {
  constructor(kind) {
    this.cues = cues[kind];
    this.reset();
  }
  reset() {
    this.last = null;
    this.side = null;
    this.started = null;
    this.notice = null;
  }
  update(ms, pose, counter, counted, goal) {
    if (counter.reps >= goal) return "Goal reached.";
    if (!pose) {
      this.reset();
      return "Move into view.";
    }
    if (pose.side !== this.side || this.last === null || ms - this.last > 500)
      this.reset();
    this.last = ms;
    this.side = pose.side;
    if (counter.phase === "waiting") {
      this.started = null;
      return this.cues.start;
    }
    if (counted) {
      this.notice = {
        until: ms + 1100,
        text: this.started !== null && ms - this.started < 750
          ? "Rep counted. Try a slower next repetition."
          : "Rep counted.",
      };
      this.started = null;
    }
    if (counter.phase === "extended") {
      if (pose.angle < counter.rule.high - 15) {
        this.started ??= ms;
        this.notice = null;
      } else if (this.started !== null && pose.angle >= counter.rule.high) {
        this.started = null;
        this.notice = {
          until: ms + 1100,
          text: "Rep skipped. The tracker did not see a full bend.",
        };
      }
      return this.notice && ms < this.notice.until
        ? this.notice.text
        : this.cues.bend;
    }
    this.started ??= ms;
    return this.cues.return;
  }
}
