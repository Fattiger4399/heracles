import {
  DEFAULT_PLAN,
  buildSetSchedule,
  formatClock,
  formatDateTimeLocalValue,
  formatDuration,
  parseMarkdownPlan,
  summarizeExercise,
} from "./logic.js";

const STORAGE_KEY = "heracles-rest-timer-v1";
const LOG_LIMIT = 16;
const RING_PROFILES = {
  short: { label: "短铃 1 次", cycles: 1, repeatMs: 0, vibrationPattern: [180] },
  standard: { label: "连续提醒 6 秒", cycles: 5, repeatMs: 1200, vibrationPattern: [250, 120, 250] },
  intense: { label: "强提醒 12 秒", cycles: 10, repeatMs: 1100, vibrationPattern: [350, 120, 350, 120, 350] },
};

const elements = {
  planInput: document.querySelector("#planInput"),
  parsePlanButton: document.querySelector("#parsePlanButton"),
  loadSampleButton: document.querySelector("#loadSampleButton"),
  planStatus: document.querySelector("#planStatus"),
  exerciseList: document.querySelector("#exerciseList"),
  selectedExerciseSummary: document.querySelector("#selectedExerciseSummary"),
  startTimeInput: document.querySelector("#startTimeInput"),
  restMinutesInput: document.querySelector("#restMinutesInput"),
  notificationToggle: document.querySelector("#notificationToggle"),
  ringModeSelect: document.querySelector("#ringModeSelect"),
  vibrationToggle: document.querySelector("#vibrationToggle"),
  startButton: document.querySelector("#startButton"),
  pauseButton: document.querySelector("#pauseButton"),
  resumeButton: document.querySelector("#resumeButton"),
  nextSetButton: document.querySelector("#nextSetButton"),
  delayButton: document.querySelector("#delayButton"),
  ringButton: document.querySelector("#ringButton"),
  stopRingButton: document.querySelector("#stopRingButton"),
  resetButton: document.querySelector("#resetButton"),
  metricExercise: document.querySelector("#metricExercise"),
  metricStatus: document.querySelector("#metricStatus"),
  metricNextSet: document.querySelector("#metricNextSet"),
  metricCountdown: document.querySelector("#metricCountdown"),
  metricNextRing: document.querySelector("#metricNextRing"),
  timelineList: document.querySelector("#timelineList"),
  eventLog: document.querySelector("#eventLog"),
};

const state = {
  exercises: [],
  selectedExerciseId: null,
  session: null,
  tickHandle: null,
  audioContext: null,
  ringHandle: null,
  isRinging: false,
};

bootstrap();

function bootstrap() {
  hydrateFormState();
  bindEvents();
  parseAndRenderPlan();
  renderSession();
  syncControls();
  registerServiceWorker();
}

function bindEvents() {
  elements.parsePlanButton.addEventListener("click", () => parseAndRenderPlan());
  elements.loadSampleButton.addEventListener("click", () => {
    elements.planInput.value = DEFAULT_PLAN;
    persistFormState();
    parseAndRenderPlan();
  });

  elements.planInput.addEventListener(
    "input",
    debounce(() => {
      persistFormState();
      parseAndRenderPlan();
    }, 250),
  );

  elements.startTimeInput.addEventListener("change", onSettingsChange);
  elements.restMinutesInput.addEventListener("input", onSettingsChange);
  elements.notificationToggle.addEventListener("change", onSettingsChange);
  elements.ringModeSelect.addEventListener("change", onSettingsChange);
  elements.vibrationToggle.addEventListener("change", onSettingsChange);

  elements.startButton.addEventListener("click", startSession);
  elements.pauseButton.addEventListener("click", pauseSession);
  elements.resumeButton.addEventListener("click", resumeSession);
  elements.nextSetButton.addEventListener("click", startNextSetImmediately);
  elements.delayButton.addEventListener("click", () => shiftFutureSetsBy(30_000));
  elements.ringButton.addEventListener("click", () => void triggerRing("试响铃", { preview: true }));
  elements.stopRingButton.addEventListener("click", () => stopActiveRing(true));
  elements.resetButton.addEventListener("click", resetSession);
}

function onSettingsChange() {
  persistFormState();
  renderSelectedExerciseSummary();
  renderTimeline();
}

function hydrateFormState() {
  const saved = readStorage();

  elements.planInput.value = saved.plan || DEFAULT_PLAN;
  elements.startTimeInput.value = saved.startTime || formatDateTimeLocalValue();
  elements.restMinutesInput.value = String(saved.restMinutes ?? 6);
  elements.notificationToggle.checked = saved.notifications ?? true;
  elements.ringModeSelect.value = saved.ringMode || "standard";
  elements.vibrationToggle.checked = saved.vibration ?? true;
  state.selectedExerciseId = saved.selectedExerciseId ?? null;
}

function parseAndRenderPlan() {
  const exercises = parseMarkdownPlan(elements.planInput.value);
  state.exercises = exercises;

  if (!exercises.length) {
    state.selectedExerciseId = null;
    elements.planStatus.textContent = "没有解析出任何动作，请确认输入的是 Markdown 表格。";
  } else {
    elements.planStatus.textContent = `已解析 ${exercises.length} 个动作，可选择其中一个进入计时。`;
    const activeExists = exercises.some((exercise) => exercise.id === state.selectedExerciseId);
    state.selectedExerciseId = activeExists ? state.selectedExerciseId : exercises[0].id;
  }

  renderExerciseCards();
  renderSelectedExerciseSummary();
  renderTimeline();
  syncControls();
  persistFormState();
}

function renderExerciseCards() {
  if (!state.exercises.length) {
    elements.exerciseList.innerHTML = '<p class="hint">等待训练计划输入。</p>';
    return;
  }

  elements.exerciseList.innerHTML = state.exercises
    .map((exercise) => {
      const isActive = exercise.id === state.selectedExerciseId;
      return `
        <button class="exercise-card ${isActive ? "active" : ""}" data-exercise-id="${exercise.id}" type="button">
          <h3>${escapeHtml(exercise.name)}</h3>
          <p class="exercise-meta">${exercise.setCount} 组${exercise.reps ? ` · ${escapeHtml(exercise.reps)} 次` : ""}${exercise.weight ? ` · ${escapeHtml(exercise.weight)} kg` : ""}</p>
          <p class="exercise-meta">${escapeHtml(exercise.trainingDayType || exercise.dayOfWeek || "未标记训练日")}</p>
        </button>
      `;
    })
    .join("");

  elements.exerciseList.querySelectorAll("[data-exercise-id]").forEach((button) => {
    button.addEventListener("click", () => {
      state.selectedExerciseId = button.dataset.exerciseId;
      persistFormState();
      renderExerciseCards();
      renderSelectedExerciseSummary();
      renderTimeline();
      syncControls();
    });
  });
}

function renderSelectedExerciseSummary() {
  const exercise = getSelectedExercise();
  const restMinutes = getRestMinutes();
  const startTime = elements.startTimeInput.value;

  if (!exercise) {
    elements.selectedExerciseSummary.textContent = "请先粘贴训练计划并选择一个动作。";
    return;
  }

  const parts = [summarizeExercise(exercise)];
  if (startTime) {
    parts.push(`开始时间：${formatClock(new Date(startTime).getTime())}`);
  }
  parts.push(`组间歇：${restMinutes} 分钟`);
  parts.push(`响铃：${getRingProfile().label}`);
  if (elements.vibrationToggle.checked) {
    parts.push("含振动");
  }
  elements.selectedExerciseSummary.textContent = parts.join(" ｜ ");
}

function renderTimeline() {
  const session = state.session;
  const exercise = session?.exercise ?? getSelectedExercise();
  const schedule = session?.schedule ?? buildPreviewSchedule();

  if (!exercise || !schedule.length) {
    elements.timelineList.innerHTML = '<li class="timeline-item">选择动作后，这里会显示每一组的响铃时间。</li>';
    return;
  }

  const nextIndex = session ? session.nextEventIndex : 0;
  elements.timelineList.innerHTML = schedule
    .map((item, index) => {
      const isDone = Boolean(item.rungAt);
      const isActive = !isDone && index === nextIndex;
      const classes = ["timeline-item"];
      if (isDone) classes.push("done");
      if (isActive) classes.push("active");

      return `
        <li class="${classes.join(" ")}">
          <strong>第 ${item.setNumber} 组 · ${escapeHtml(exercise.name)}</strong>
          <div>${formatClock(item.timestamp)}</div>
          <small>${isDone ? `已响铃：${formatClock(item.rungAt)}` : isActive ? "下一次提醒" : "待执行"}</small>
        </li>
      `;
    })
    .join("");
}

function renderSession() {
  const session = state.session;

  if (!session) {
    const exercise = getSelectedExercise();
    elements.metricExercise.textContent = exercise ? exercise.name : "未选择";
    elements.metricStatus.textContent = "未开始";
    elements.metricNextSet.textContent = exercise ? "第 1 组" : "—";
    elements.metricCountdown.textContent = "00:00";
    const preview = buildPreviewSchedule();
    elements.metricNextRing.textContent = preview[0] ? formatClock(preview[0].timestamp) : "—";
    renderLog([]);
    return;
  }

  const nextEvent = session.schedule[session.nextEventIndex] ?? null;
  const countdownReference = session.status === "paused" ? session.pausedAt : Date.now();
  const countdown = nextEvent ? formatDuration(nextEvent.timestamp - countdownReference) : "00:00";
  const statusMap = {
    running: "进行中",
    paused: "已暂停",
    completed: "已完成",
  };

  elements.metricExercise.textContent = session.exercise.name;
  elements.metricStatus.textContent = statusMap[session.status] ?? "未开始";
  elements.metricNextSet.textContent = nextEvent ? `第 ${nextEvent.setNumber} 组` : "全部完成";
  elements.metricCountdown.textContent = nextEvent ? countdown : "00:00";
  elements.metricNextRing.textContent = nextEvent ? formatClock(nextEvent.timestamp) : "—";
  renderLog(session.log);
}

function renderLog(logEntries) {
  if (!logEntries.length) {
    elements.eventLog.innerHTML = '<li>训练开始后，这里会记录每次响铃、暂停与手动调整。</li>';
    return;
  }

  elements.eventLog.innerHTML = logEntries.map((entry) => `<li>${escapeHtml(entry)}</li>`).join("");
}

async function startSession() {
  const exercise = getSelectedExercise();
  const startTime = elements.startTimeInput.value;
  const restMinutes = getRestMinutes();

  if (!exercise) {
    elements.planStatus.textContent = "开始前请先解析训练计划并选择一个动作。";
    return;
  }

  const schedule = buildSetSchedule({ exercise, startTime, restMinutes }).map((item) => ({
    ...item,
    rungAt: null,
  }));

  if (!schedule.length) {
    elements.planStatus.textContent = "开始时间无效，请重新选择开始训练时间。";
    return;
  }

  if (elements.notificationToggle.checked && "Notification" in window && Notification.permission === "default") {
    try {
      await Notification.requestPermission();
    } catch {
      appendLog("浏览器拒绝了通知权限请求，将仅使用页面内响铃。", true);
    }
  }

  await ensureAudioContext();

  state.session = {
    exercise,
    restMinutes,
    schedule,
    nextEventIndex: 0,
    status: "running",
    log: [],
  };

  appendLog(`已创建训练会话：${exercise.name}，共 ${exercise.setCount} 组，组间歇 ${restMinutes} 分钟。`);
  runTicker();
  processDueEvents();
  renderTimeline();
  renderSession();
  syncControls();
}

function pauseSession() {
  const session = state.session;
  if (!session || session.status !== "running") {
    return;
  }

  session.status = "paused";
  session.pausedAt = Date.now();
  stopActiveRing(false);
  if (state.tickHandle) {
    window.clearInterval(state.tickHandle);
    state.tickHandle = null;
  }
  appendLog("训练会话已暂停。", true);
  renderSession();
  syncControls();
}

function resumeSession() {
  const session = state.session;
  if (!session || session.status !== "paused") {
    return;
  }

  const shiftMs = Date.now() - session.pausedAt;
  session.status = "running";
  session.pausedAt = null;
  for (let index = session.nextEventIndex; index < session.schedule.length; index += 1) {
    session.schedule[index].timestamp += shiftMs;
  }
  appendLog(`训练会话已继续，后续时间顺延 ${Math.round(shiftMs / 1000)} 秒。`, true);
  runTicker();
  renderTimeline();
  renderSession();
  syncControls();
}

function startNextSetImmediately() {
  const session = state.session;
  if (!session || session.status === "completed") {
    return;
  }

  const nextEvent = session.schedule[session.nextEventIndex];
  if (!nextEvent) {
    return;
  }

  const shiftMs = Date.now() - nextEvent.timestamp;
  for (let index = session.nextEventIndex; index < session.schedule.length; index += 1) {
    session.schedule[index].timestamp += shiftMs;
  }

  appendLog(`手动触发：${session.exercise.name} 第 ${nextEvent.setNumber} 组立即开始。`, true);
  if (session.status === "paused") {
    session.status = "running";
  }
  processDueEvents();
  renderTimeline();
  renderSession();
  syncControls();
}

function shiftFutureSetsBy(shiftMs) {
  const session = state.session;
  if (!session || session.status === "completed") {
    return;
  }

  for (let index = session.nextEventIndex; index < session.schedule.length; index += 1) {
    session.schedule[index].timestamp += shiftMs;
  }

  appendLog(`已将后续提醒整体顺延 ${Math.round(shiftMs / 1000)} 秒。`, true);
  renderTimeline();
  renderSession();
}

function resetSession() {
  stopActiveRing(false);
  if (state.tickHandle) {
    window.clearInterval(state.tickHandle);
    state.tickHandle = null;
  }

  state.session = null;
  renderTimeline();
  renderSession();
  syncControls();
}

function runTicker() {
  if (state.tickHandle) {
    window.clearInterval(state.tickHandle);
  }

  state.tickHandle = window.setInterval(() => {
    processDueEvents();
    renderSession();
    renderTimeline();
  }, 250);
}

function processDueEvents() {
  const session = state.session;
  if (!session || session.status !== "running") {
    return;
  }

  const now = Date.now();
  let processed = false;

  while (session.nextEventIndex < session.schedule.length) {
    const nextEvent = session.schedule[session.nextEventIndex];
    if (nextEvent.timestamp > now) {
      break;
    }

    nextEvent.rungAt = now;
    appendLog(`${session.exercise.name} 第 ${nextEvent.setNumber} 组开始。`, true);
    void triggerRing(`${session.exercise.name} 第 ${nextEvent.setNumber} 组开始`);
    showNotification(session.exercise.name, nextEvent.setNumber);
    session.nextEventIndex += 1;
    processed = true;
  }

  if (processed) {
    renderTimeline();
  }

  if (session.nextEventIndex >= session.schedule.length) {
    session.status = "completed";
    appendLog(`${session.exercise.name} 的 ${session.schedule.length} 组已全部完成。`, true);
    if (state.tickHandle) {
      window.clearInterval(state.tickHandle);
      state.tickHandle = null;
    }
    syncControls();
  }
}

function showNotification(exerciseName, setNumber) {
  const enabled = elements.notificationToggle.checked;
  if (!enabled || !("Notification" in window) || Notification.permission !== "granted") {
    return;
  }

  new Notification("海格力斯提醒", {
    body: `${exerciseName} 第 ${setNumber} 组开始`,
    tag: `heracles-${exerciseName}-${setNumber}`,
    renotify: true,
  });
}

async function ensureAudioContext() {
  if (!state.audioContext) {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) {
      return;
    }
    state.audioContext = new Context();
  }

  if (state.audioContext.state === "suspended") {
    await state.audioContext.resume();
  }
}

async function triggerRing(label = "试响铃", { preview = false } = {}) {
  const profile = getRingProfile();
  stopActiveRing(false);

  state.isRinging = true;
  syncControls();

  let cyclesRun = 0;
  const runCycle = () => {
    cyclesRun += 1;
    void playBellSequence(label);
    triggerVibration(profile);
    if (cyclesRun >= profile.cycles) {
      stopActiveRing(false);
    }
  };

  runCycle();

  if (profile.cycles > 1) {
    state.ringHandle = window.setInterval(() => {
      if (!state.isRinging) {
        return;
      }
      if (cyclesRun >= profile.cycles) {
        stopActiveRing(false);
        return;
      }
      runCycle();
    }, profile.repeatMs);
  }

  if (!preview) {
    appendLog(`已触发响铃：${label}（${profile.label}）。`, true);
  }
}

function stopActiveRing(shouldLog) {
  if (state.ringHandle) {
    window.clearInterval(state.ringHandle);
    state.ringHandle = null;
  }

  if (typeof navigator !== "undefined" && "vibrate" in navigator) {
    navigator.vibrate(0);
  }

  const wasRinging = state.isRinging;
  state.isRinging = false;
  syncControls();

  if (shouldLog && wasRinging) {
    appendLog("已手动停止响铃。", true);
  }
}

function triggerVibration(profile) {
  if (!elements.vibrationToggle.checked) {
    return;
  }

  if (typeof navigator !== "undefined" && "vibrate" in navigator) {
    navigator.vibrate(profile.vibrationPattern);
  }
}

async function playBellSequence(label = "试响铃") {
  await ensureAudioContext();
  const context = state.audioContext;
  if (!context) {
    appendLog(`设备不支持 Web Audio，无法播放“${label}”铃声。`, true);
    return;
  }

  const sequence = [880, 1174, 1567];
  sequence.forEach((frequency, index) => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const start = context.currentTime + index * 0.18;
    const end = start + 0.14;
    oscillator.type = "triangle";
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(start);
    oscillator.stop(end);
  });
}

function syncControls() {
  const session = state.session;
  const hasExercise = Boolean(getSelectedExercise());
  const isRunning = session?.status === "running";
  const isPaused = session?.status === "paused";
  const isCompleted = session?.status === "completed";

  elements.startButton.disabled = !hasExercise || isRunning;
  elements.pauseButton.disabled = !isRunning;
  elements.resumeButton.disabled = !isPaused;
  elements.nextSetButton.disabled = !session || isCompleted;
  elements.delayButton.disabled = !session || isCompleted;
  elements.stopRingButton.disabled = !state.isRinging;
  elements.resetButton.disabled = !session;
}

function getRingProfile() {
  return RING_PROFILES[elements.ringModeSelect.value] ?? RING_PROFILES.standard;
}

function buildPreviewSchedule() {
  const exercise = getSelectedExercise();
  if (!exercise) {
    return [];
  }

  return buildSetSchedule({
    exercise,
    startTime: elements.startTimeInput.value,
    restMinutes: getRestMinutes(),
  });
}

function getSelectedExercise() {
  return state.exercises.find((exercise) => exercise.id === state.selectedExerciseId) ?? null;
}

function getRestMinutes() {
  const restMinutes = Number.parseFloat(elements.restMinutesInput.value);
  return Number.isFinite(restMinutes) && restMinutes > 0 ? restMinutes : 6;
}

function appendLog(message, includeTimestamp = false) {
  const session = state.session;
  const entry = includeTimestamp ? `${formatClock(Date.now())} · ${message}` : message;

  if (!session) {
    elements.eventLog.innerHTML = `<li>${escapeHtml(entry)}</li>`;
    return;
  }

  session.log.unshift(entry);
  session.log = session.log.slice(0, LOG_LIMIT);
  renderLog(session.log);
}

function persistFormState() {
  const payload = {
    plan: elements.planInput.value,
    selectedExerciseId: state.selectedExerciseId,
    startTime: elements.startTimeInput.value,
    restMinutes: getRestMinutes(),
    notifications: elements.notificationToggle.checked,
    ringMode: elements.ringModeSelect.value,
    vibration: elements.vibrationToggle.checked,
  };

  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
}

function readStorage() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator) || window.location.protocol === "file:") {
    return;
  }

  navigator.serviceWorker.register("./sw.js").catch(() => {
    appendLog("Service Worker 注册失败，离线缓存不可用。", true);
  });
}

function debounce(callback, wait) {
  let timeoutId = null;
  return (...args) => {
    window.clearTimeout(timeoutId);
    timeoutId = window.setTimeout(() => callback(...args), wait);
  };
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
