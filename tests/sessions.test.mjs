import assert from "node:assert/strict";
import { isActive, statusLabel, durationLabel, sessionCandidates, sessionOutput, SessionRotation } from "../ui/session-format.js";

assert.equal(isActive({status:"running"}), true);
assert.equal(isActive({status:"active"}), true);
assert.equal(isActive({status:"unknown"}), false);
assert.equal(isActive({status:"completed"}), false);
assert.equal(statusLabel("active"), "近期活动");
assert.equal(statusLabel("unexpected"), "状态未知");
const now = 1_800_000_000_000;
assert.equal(durationLabel(now - 88_000, now), "01:28");
assert.equal(durationLabel(now - 3_661_000, now), "1:01:01");
assert.equal(durationLabel(now + 1000, now), "00:00");
assert.equal(durationLabel(null, now), "");
const active = {id:"one",appType:"codex",status:"running",lastActiveAt:now,startedAt:now,entries:[{kind:"assistant",text:"上一轮",timestamp:now-1000},{kind:"assistant",text:"你好",timestamp:now}]};
const second = {...active,id:"two"};
const complete = {...active,id:"done",status:"completed",lastActiveAt:now-5000};
assert.deepEqual(sessionCandidates([complete,active], "codex", 15, now), [active]);
assert.deepEqual(sessionCandidates([complete], "codex", 15, now), [complete]);
assert.deepEqual(sessionCandidates([complete], "codex", 15, now+10_000), []);
assert.deepEqual(sessionCandidates([active], "claude", 15, now), []);
assert.equal(sessionOutput(active), "你好");
assert.equal(sessionOutput({...active,startedAt:now+1}), "等待输出…");
assert.equal(sessionOutput({...active,entries:[{kind:"tool",title:"Bash",text:"ok",timestamp:now}]}), "Bash · ok");
const rotation = new SessionRotation();
assert.equal(rotation.current("codex", [active,second]).id, "one");
assert.equal(rotation.current("codex", [second,active]).id, "one");
assert.equal(rotation.next("codex", [active,second]).id, "two");
assert.equal(rotation.next("codex", [active,second],-1).id, "one");
assert.equal(rotation.current("codex", [second]).id, "two");
assert.equal(rotation.next("codex", []), null);
for (const appType of ["claude", "codex"]) {
  const parent = {...active, appType, id:"parent", status:"completed", lastActiveAt:now-60_000,
    startedAt:now-90_000, entries:[]};
  const child = {...active, appType, id:"child", parentId:"parent", agentName:"worker",
    entries:[{kind:"assistant",text:"子任务正在验证",timestamp:now}]};
  let candidates = sessionCandidates([parent,child], appType, 15, now);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].id, "parent");
  assert.equal(candidates[0].status, "running");
  assert.equal(sessionOutput(candidates[0]), "子代理 worker · 子任务正在验证");
  // A new child update takes over from an older main message.
  const quiet = {...parent,status:"running",entries:[{kind:"assistant",text:"正在委派",timestamp:now-1000}]};
  assert.equal(sessionOutput(sessionCandidates([quiet,child],appType,15,now)[0]), "子代理 worker · 子任务正在验证");
  const resumed = {...quiet, entries:[{kind:"assistant",text:"主会话已恢复",timestamp:now+1}]};
  assert.equal(sessionOutput(sessionCandidates([resumed,child],appType,15,now+1)[0]), "主会话已恢复");
  // Multiple and nested agents share one slot; the latest visible output wins.
  const nested = {...child,id:"nested",parentId:"child",agentName:"nested-worker",
    entries:[{kind:"assistant",text:"嵌套任务输出",timestamp:now+2}]};
  candidates = sessionCandidates([parent,child,nested],appType,15,now+2);
  assert.equal(candidates.length, 1);
  assert.equal(sessionOutput(candidates[0]), "子代理 nested-worker · 嵌套任务输出");
  // A child remains usable if the parent's file is missing or outside retention.
  assert.equal(sessionOutput(sessionCandidates([child],appType,15,now)[0]), "子代理 worker · 子任务正在验证");
  const newTurn = {...parent,status:"running",startedAt:now+1};
  assert.equal(sessionOutput(sessionCandidates([newTurn,child],appType,15,now+1)[0]), "等待输出…");
  const oldOutputNewHeartbeat = {...child,lastActiveAt:now+2,preview:"旧的子任务输出"};
  assert.equal(sessionOutput(sessionCandidates([newTurn,oldOutputNewHeartbeat],appType,15,now+2)[0]), "子代理 worker · 等待输出…");
  const oldChild = {...child,status:"completed",lastActiveAt:now-30_000};
  assert.equal(sessionOutput(sessionCandidates([quiet,oldChild],appType,15,now)[0]), "正在委派");
}
console.log("会话筛选、轮播、计时与本轮输出测试通过");
