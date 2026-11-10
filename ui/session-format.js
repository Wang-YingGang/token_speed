export function isActive(session) { return ["running", "active"].includes(session.status); }

export function statusLabel(status) {
  return { running: "运行中", active: "近期活动", completed: "已完成", unknown: "状态未知" }[status] || "状态未知";
}

export function durationLabel(start, now = Date.now()) {
  if (!Number.isFinite(start) || start <= 0) return "";
  const seconds = Math.max(0, Math.floor((now - start) / 1000));
  const minutes = Math.floor(seconds / 60);
  return minutes >= 60 ? `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}` : `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

export function sessionCandidates(sessions, appType, seconds = 15, now = Date.now()) {
  const matching = sessions.filter((s) => s.appType === appType);
  const byId = new Map(matching.map((s) => [s.id, s]));
  const recent = (s) => now >= s.lastActiveAt && now - s.lastActiveAt < seconds * 1000;
  const groups = new Map();
  for (const session of matching) {
    let root = session;
    const seen = new Set([root.id]);
    while (root.parentId && !seen.has(root.parentId)) {
      seen.add(root.parentId);
      const parent = byId.get(root.parentId);
      if (!parent) { root = { id: root.parentId }; break; }
      root = parent;
    }
    if (!groups.has(root.id)) groups.set(root.id, []);
    groups.get(root.id).push(session);
  }
  const grouped = [...groups].map(([id, members]) => {
    if (members.length === 1 && !members[0].parentId) return members[0];
    const parent = byId.get(id);
    // A new main turn must not resurrect output from an earlier delegation.
    const current = members.filter((s) => s === parent || !parent?.startedAt || s.lastActiveAt >= parent.startedAt);
    const children = current.filter((s) => s !== parent && (isActive(s) || recent(s)))
      .map((s) => parent?.startedAt ? { ...s, startedAt: Math.max(s.startedAt || 0, parent.startedAt) } : s);
    const choices = [parent, ...children].filter(Boolean);
    const withOutput = choices.filter((s) => currentEntries(s).length);
    const source = withOutput.sort((a, b) => currentEntries(b).at(-1).timestamp - currentEntries(a).at(-1).timestamp)[0]
      || children.find(isActive) || parent || current[0];
    const base = parent || source;
    const running = current.find(isActive);
    return { ...base, id, parentId: null,
      status: running?.status || base.status,
      lastActiveAt: Math.max(...current.map((s) => s.lastActiveAt)),
      outputSession: source !== parent ? source : undefined };
  });
  const active = grouped.filter(isActive);
  if (active.length) return active;
  return grouped.filter(recent)
    .sort((a, b) => b.lastActiveAt - a.lastActiveAt).slice(0, 1);
}

function currentEntries(session) {
  return session.entries.filter((e) => !session.startedAt || e.timestamp >= session.startedAt);
}

export function sessionOutput(session) {
  if (session.outputSession) {
    const source = session.outputSession;
    return `子代理 ${source.agentName || source.id} · ${sessionOutput(source)}`;
  }
  const current = currentEntries(session);
  const entry = current.at(-1);
  if (!entry) return (!session.startedAt && session.preview) || "等待输出…";
  return entry.kind === "assistant" ? entry.text : `${entry.title} · ${entry.text}`;
}

export class SessionRotation {
  constructor() { this.selected = new Map(); }
  current(appType, sessions) {
    const selected = sessions.find((s) => s.id === this.selected.get(appType)) || sessions[0];
    if (selected) this.selected.set(appType, selected.id);
    else this.selected.delete(appType);
    return selected || null;
  }
  next(appType, sessions, direction = 1) {
    const selected = this.current(appType, sessions);
    if (!selected) return null;
    const index = sessions.indexOf(selected);
    const next = sessions[(index + direction % sessions.length + sessions.length) % sessions.length];
    this.selected.set(appType, next.id);
    return next;
  }
}
