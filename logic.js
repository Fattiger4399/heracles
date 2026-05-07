export const DEFAULT_PLAN = `这个项目用于服务力量训练者

软件使用场景： 安卓/苹果手机

使用场景，在力量训练场景下，用于控制组间歇 时间

如我确定了我的计划

|      1 | 3练 | 周一 | 2026-04-13 | 容量日         | 1 | 深蹲         |    5 | 5                | 140.0 | 深蹲热身模板 | A | FALSE | TRUE | 本周主要下肢刺激 |
| -----: | --- | ---- | ---------: | -------------- | -: | ------------ | ---: | ---------------- | ----: | ------------ | - | :---: | :--: | ---------------- |
|      1 | 3练 | 周一 | 2026-04-13 | 容量日         | 2 | 卧推         |    5 | 5                | 120.0 | 卧推热身模板 | A | FALSE | TRUE | 本周主要上肢刺激 |
|      1 | 3练 | 周一 | 2026-04-13 | 容量日         | 3 | 力量翻       |      |                  |       |              |   |      |      |                  |
| / 高拉 | 5   | 3    |            | 爆发类动作热身 | B | FALSE        | TRUE | 不会奥举可换高拉 |       |              |   |      |      |                  |
|      1 | 3练 | 周一 | 2026-04-13 | 容量日         | 4 | 负重引体向上 |    4 | 6                |       | 上背自定热身 | B | FALSE | TRUE | 保持余力         |
|      1 | 3练 | 周一 | 2026-04-13 | 容量日         | 5 | 腹轮         |    4 | 8-12             |       | 无需固定模板 | C | FALSE | TRUE | 核心训练         |

并在 18:00开始训练,那么,就应该在 18:06响铃第二次 表示开始第二组了 18:12 第三次以此类推

此为该项目的第一个功能`;

const SEPARATOR_CELL_RE = /^:?-{2,}:?$/;
const HEADER_HINT_RE = /(动作|名称|组数|次数|重量|训练日|日期|计划)/;

export function parseMarkdownPlan(markdown) {
  const lines = String(markdown ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const exercises = [];

  for (const line of lines) {
    if (!line.startsWith("|")) {
      continue;
    }

    const cells = splitMarkdownRow(line);
    if (!cells.length || isSeparatorRow(cells) || isHeaderRow(cells)) {
      continue;
    }

    const exercise = rowToExercise(cells, exercises.length);
    if (exercise) {
      exercises.push(exercise);
    }
  }

  return exercises;
}

export function buildSetSchedule({ exercise, startTime, restMinutes }) {
  const startTimestamp = new Date(startTime).getTime();
  if (!Number.isFinite(startTimestamp)) {
    return [];
  }

  const totalSets = Math.max(1, toPositiveInt(exercise?.setCount) ?? 1);
  const intervalMs = Math.max(30, Number(restMinutes || 0) * 60) * 1000;

  return Array.from({ length: totalSets }, (_, index) => {
    const setNumber = index + 1;
    return {
      id: `${exercise.id}-set-${setNumber}`,
      setNumber,
      timestamp: startTimestamp + index * intervalMs,
      label: `${exercise.name} · 第 ${setNumber} 组`,
    };
  });
}

export function formatClock(timestamp) {
  if (!Number.isFinite(timestamp)) {
    return "—";
  }

  return new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(timestamp);
}

export function formatDateTimeLocalValue(date = new Date()) {
  const next = new Date(date.getTime());
  next.setSeconds(0, 0);
  const offsetMinutes = next.getTimezoneOffset();
  const local = new Date(next.getTime() - offsetMinutes * 60_000);
  return local.toISOString().slice(0, 16);
}

export function formatDuration(ms) {
  if (!Number.isFinite(ms)) {
    return "00:00";
  }

  const safeMs = Math.max(0, ms);
  const totalSeconds = Math.ceil(safeMs / 1000);
  const minutes = Math.floor(totalSeconds / 60)
    .toString()
    .padStart(2, "0");
  const seconds = (totalSeconds % 60).toString().padStart(2, "0");
  return `${minutes}:${seconds}`;
}

export function summarizeExercise(exercise) {
  if (!exercise) {
    return "请先从训练计划中选择一个动作。";
  }

  const details = [
    `${exercise.name}`,
    `${exercise.setCount || 1} 组`,
    exercise.reps ? `${exercise.reps} 次` : null,
    exercise.weight ? `${exercise.weight} kg` : null,
    exercise.trainingDayType ? exercise.trainingDayType : null,
    exercise.notes ? `备注：${exercise.notes}` : null,
  ].filter(Boolean);

  return details.join(" · ");
}

function splitMarkdownRow(line) {
  return line
    .split("|")
    .slice(1, -1)
    .map((cell) => cell.trim());
}

function isSeparatorRow(cells) {
  return cells.every((cell) => !cell || SEPARATOR_CELL_RE.test(cell.replace(/\s+/g, "")));
}

function isHeaderRow(cells) {
  if (!cells.length) {
    return false;
  }

  const joined = cells.join("|");
  return HEADER_HINT_RE.test(joined) && !/^\d+$/.test(cells[0] || "");
}

function rowToExercise(cells, index) {
  if (!/^\d+$/.test(cells[0] || "")) {
    return null;
  }

  const name = cleanCell(cells[6]);
  if (!name) {
    return null;
  }

  return {
    id: `exercise-${index + 1}`,
    cycle: cleanCell(cells[0]),
    weeklyFrequency: cleanCell(cells[1]),
    dayOfWeek: cleanCell(cells[2]),
    date: cleanCell(cells[3]),
    trainingDayType: cleanCell(cells[4]),
    order: toPositiveInt(cells[5]) ?? index + 1,
    name,
    setCount: toPositiveInt(cells[7]) ?? 1,
    reps: cleanCell(cells[8]),
    weight: cleanCell(cells[9]),
    warmupTemplate: cleanCell(cells[10]),
    group: cleanCell(cells[11]),
    isOptional: parseBoolean(cells[12]),
    isEnabled: parseBoolean(cells[13], true),
    notes: cleanCell(cells[14]),
    rawCells: cells,
  };
}

function cleanCell(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function toPositiveInt(value) {
  const parsed = Number.parseInt(String(value ?? "").trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function parseBoolean(value, fallback = false) {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (["true", "1", "yes", "y"].includes(normalized)) {
    return true;
  }
  if (["false", "0", "no", "n"].includes(normalized)) {
    return false;
  }
  return fallback;
}
