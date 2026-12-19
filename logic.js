(function attachManmanLogic(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.ManmanLogic = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function createManmanLogic() {
  "use strict";

  const CHECK_IN_TYPES = new Set(["action", "routine", "rest"]);
  const IDEA_STATUSES = ["seed", "exploring", "settled"];
  const MIN_WEIGHT = 20;
  const MAX_WEIGHT = 300;
  const MIN_LIFT = 0;
  const MAX_LIFT = 500;
  const TASK_REPEAT_TYPES = ["none", "daily", "weekly", "monthly"];
  const MAX_TASKS = 1000;

  /* 动作库：编辑计划时只能从这里勾选，不能随手瞎填 */
  const EXERCISE_LIBRARY = [
    "卧推", "上斜卧推", "夹胸", "飞鸟", "俯卧撑", "双杠臂屈伸", "绳索下压", "过顶臂屈伸",
    "硬拉", "罗马尼亚硬拉", "划船", "高位下拉", "引体向上", "面拉",
    "深蹲", "腿举", "弓步", "臀桥", "腿弯举", "提踵",
    "肩推", "侧平举", "前平举", "耸肩",
    "弯举", "锤式弯举", "农夫行走", "卷腹", "平板支撑"
  ];
  const EXERCISE_PRESETS = EXERCISE_LIBRARY;

  /* 首次打开时写进 state.actions 的默认动作库；之后一切以 state.actions 为准 */
  const DEFAULT_ACTIONS = EXERCISE_LIBRARY.slice();
  const MAX_ACTIONS = 80;

  /* 默认的三套计划：动作只留名字，重量按天记 */
  const DEFAULT_PLAN_DEFS = {
    A: {
      title: "胸 / 三头",
      items: [
        { name: "卧推" },
        { name: "上斜卧推" },
        { name: "夹胸" }
      ]
    },
    B: {
      title: "背 / 二头",
      items: [
        { name: "硬拉" },
        { name: "划船" },
        { name: "引体向上" }
      ]
    },
    C: {
      title: "腿 / 肩",
      items: [
        { name: "深蹲" },
        { name: "肩推" },
        { name: "臀桥" }
      ]
    }
  };
  const PLAN_TEMPLATES = DEFAULT_PLAN_DEFS;
  const PLAN_ORDER = ["A", "B", "C"];
  const PLAN_DAY_POOL = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"];
  const MAX_PLAN_DAYS = PLAN_DAY_POOL.length;
  const MAX_PLAN_ITEMS = 12;

  function clonePlanDefs(defs) {
    return JSON.parse(JSON.stringify(defs || DEFAULT_PLAN_DEFS));
  }

  /* 有哪几天：按 A B C D… 的顺序，用户建了 Day D 就多一天 */
  function planDays(defs) {
    const refs = defs && typeof defs === "object" ? defs : DEFAULT_PLAN_DEFS;
    const days = PLAN_DAY_POOL.filter((day) => refs[day]);
    return days.length ? days : PLAN_ORDER.slice();
  }

  function nextPlanDay(day, defs) {
    const days = planDays(defs);
    const index = days.indexOf(day);
    return days[(index < 0 ? 0 : index + 1) % days.length];
  }

  function planKey(name) {
    return String(name || "").replace(/\s+/g, "").toLowerCase();
  }

  /* 计划里的一个动作只留名字；旧数据里的组数、次数目标会被丢掉 */
  function normalisePlanItem(value) {
    const source = typeof value === "string"
      ? { name: value }
      : value && typeof value === "object" && !Array.isArray(value) ? value : {};
    const name = cleanText(source.name, 20);
    return name ? { name } : null;
  }

  function normalisePlanItems(value) {
    const list = [];
    const seen = new Set();
    (Array.isArray(value) ? value : []).forEach((raw) => {
      const item = normalisePlanItem(raw);
      if (!item) {
        return;
      }
      const key = planKey(item.name);
      if (seen.has(key) || list.length >= MAX_PLAN_ITEMS) {
        return;
      }
      seen.add(key);
      list.push(item);
    });
    return list;
  }

  function planItemName(item) {
    const ready = normalisePlanItem(item);
    return ready ? ready.name : "";
  }

  /* 这个动作今天算不算完成：整套点过了，或者已经记下今天这一次重量 */
  function planItemDone(record, item) {
    const ready = normalisePlanItem(item);
    if (!ready) {
      return false;
    }
    if (record && record.done === true) {
      return true;
    }
    return planSets(record, ready.name).length > 0;
  }

  function planDefFor(day, defs) {
    const refs = defs && typeof defs === "object" ? defs : DEFAULT_PLAN_DEFS;
    return refs[day] || DEFAULT_PLAN_DEFS[day] || null;
  }

  /* 校验/补全用户的计划定义：A B C 默认都在，用户加的 Day D… 也保留，最多 10 套 */
  function normalisePlanDefs(value) {
    const defs = {};
    const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
    let count = 0;
    PLAN_DAY_POOL.forEach((day) => {
      const fallback = DEFAULT_PLAN_DEFS[day] || null;
      const raw = source[day];
      if (!fallback && !raw) {
        return;
      }
      if (count >= MAX_PLAN_DAYS) {
        return;
      }
      const title = raw && typeof raw.title === "string" && raw.title.trim()
        ? raw.title.trim().slice(0, 16)
        : fallback ? fallback.title : `第 ${day} 套`;
      let items;
      if (raw && Array.isArray(raw.items)) {
        items = normalisePlanItems(raw.items);
      } else {
        items = normalisePlanItems(fallback ? fallback.items : []);
      }
      defs[day] = { title, items };
      count += 1;
    });
    return defs;
  }

  /* 自定义动作：去空白、去重（跟预设重名也算重复）、最多 MAX_ACTIONS 个 */
  function normaliseCustomExercises(value) {
    if (!Array.isArray(value)) {
      return [];
    }
    const seen = new Set(EXERCISE_LIBRARY.map(planKey));
    const list = [];
    value.forEach((item) => {
      const name = cleanText(item, 20);
      const key = planKey(name);
      if (!key || seen.has(key) || list.length >= MAX_ACTIONS) {
        return;
      }
      seen.add(key);
      list.push(name);
    });
    return list;
  }

  /* 整份动作库：存在 state.actions 里，用户可以删到只剩一个动作，甚至删空 */
  function normaliseActions(value, legacyCustom) {
    const list = [];
    const seen = new Set();
    const push = (item) => {
      const name = cleanText(item, 20);
      const key = planKey(name);
      if (!key || seen.has(key) || list.length >= MAX_ACTIONS) {
        return;
      }
      seen.add(key);
      list.push(name);
    };
    if (Array.isArray(value)) {
      value.forEach(push);
      return list;
    }
    DEFAULT_ACTIONS.forEach(push);
    if (Array.isArray(legacyCustom)) {
      legacyCustom.forEach(push);
    }
    return list;
  }

  /* 兼容旧接口：默认动作 + 自己加的动作 */
  function exerciseLibrary(custom) {
    return normaliseActions(DEFAULT_ACTIONS.concat(Array.isArray(custom) ? custom : []));
  }

  /* 把用户输入的动作名对到某一天的某一条上：先找同名，再找互相包含 */
  function matchPlanItem(day, exercise, defs) {
    const plan = planDefFor(day, defs);
    const target = planKey(exercise);
    if (!plan || !target) {
      return "";
    }
    const names = plan.items.map(planItemName).filter(Boolean);
    const exact = names.find((name) => planKey(name) === target);
    if (exact) {
      return exact;
    }
    const partial = names.find((name) => {
      const key = planKey(name);
      return target.indexOf(key) >= 0 || key.indexOf(target) >= 0;
    });
    return partial || "";
  }

  function normaliseSet(set) {
    if (!set || typeof set !== "object" || Array.isArray(set)) {
      return null;
    }
    const weight = isValidLift(set.weight) ? round1(set.weight) : null;
    if (weight === null || weight <= 0) {
      return null;
    }
    const reps = Number.isInteger(set.reps) && set.reps > 0 && set.reps <= 200 ? set.reps : null;
    return {
      weight,
      reps,
      workoutId: typeof set.workoutId === "string" ? set.workoutId.slice(0, 60) : ""
    };
  }

  /* 一天的训练记录：{ day, rest, sets: { 卧推: [{weight,reps,workoutId}] } }
     一个动作一天只留最后一次重量；旧数据里同一天的多组只取最后一条 */
  function normalisePlan(value, defs) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return null;
    }
    const day = planDays(defs).indexOf(value.day) >= 0 ? value.day : null;
    if (!day) {
      return null;
    }
    const source = value.sets && typeof value.sets === "object" && !Array.isArray(value.sets)
      ? value.sets
      : value.done && typeof value.done === "object" && !Array.isArray(value.done)
        ? value.done
        : {};
    const sets = {};
    Object.keys(source).forEach((name) => {
      const item = matchPlanItem(day, name, defs);
      if (!item) {
        return;
      }
      const entry = source[name];
      const list = Array.isArray(entry) ? entry : [entry];
      let latest = null;
      list.forEach((raw) => {
        const set = normaliseSet(raw);
        if (set) {
          latest = set;
        }
      });
      if (latest) {
        sets[item] = [latest];
      }
    });
    const doneAt = value.done === true && typeof value.doneAt === "string" && Number.isFinite(Date.parse(value.doneAt))
      ? new Date(value.doneAt).toISOString()
      : null;
    return { day, rest: value.rest === true, done: value.done === true, doneAt, sets };
  }

  function normalisePlans(value, defs) {
    const plans = {};
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return plans;
    }
    Object.keys(value).forEach((date) => {
      if (!isISODate(date)) {
        return;
      }
      const clean = normalisePlan(value[date], defs);
      if (clean) {
        plans[date] = clean;
      }
    });
    return plans;
  }

  function planSets(record, item) {
    const name = typeof item === "string" ? item : planItemName(item);
    if (!record || !record.sets || !name) {
      return [];
    }
    return Array.isArray(record.sets[name]) ? record.sets[name] : [];
  }

  /* 今天该练哪一天：有今天的记录就用它；否则看上一份记录，
     全部做完才轮到下一天，请假或没做完都顺延同一天 */
  function resolveTrainingDay(plans, today, defs) {
    const clean = normalisePlans(plans, defs);
    const date = isISODate(today) ? today : todayISO();
    if (clean[date]) {
      return { day: clean[date].day, record: clean[date] };
    }
    const earlier = Object.keys(clean).filter((key) => key < date).sort();
    if (!earlier.length) {
      return { day: planDays(defs)[0], record: null };
    }
    const last = clean[earlier[earlier.length - 1]];
    const plan = planDefFor(last.day, defs);
    const complete = plan ? plan.items.length > 0 && plan.items.every((item) => planItemDone(last, item)) : false;
    return { day: complete ? nextPlanDay(last.day, defs) : last.day, record: null };
  }

  function planProgress(record, defs) {
    const plan = record ? planDefFor(record.day, defs) : null;
    if (!plan || !plan.items.length) {
      return { done: 0, total: plan ? plan.items.length : 0 };
    }
    return {
      done: plan.items.filter((item) => planItemDone(record, item)).length,
      total: plan.items.length
    };
  }

  /* 明天该练哪一天：今天这套动作记满了才换下一天，没记满（或者请假）就还是今天这套 */
  function previewNextTrainingDay(plans, today, defs) {
    const context = resolveTrainingDay(plans, today, defs);
    const plan = planDefFor(context.day, defs);
    const items = plan && Array.isArray(plan.items) ? plan.items : [];
    const record = context.record;
    const rest = Boolean(record && record.rest);
    const done = record && !rest ? items.filter((item) => planItemDone(record, item)).length : 0;
    const complete = items.length > 0 && done >= items.length;
    return {
      today: context.day,
      day: complete ? nextPlanDay(context.day, defs) : context.day,
      complete,
      rest,
      remaining: Math.max(items.length - done, 0),
      total: items.length
    };
  }
  const EXP_RULES = {
    weightDay: 10,
    checkIn: 12,
    rest: 8,
    workout: 15,
    idea: 10,
    settled: 8
  };

  const LEVEL_TITLES = [
    "初醒", "探出爪子", "稳步", "扎根", "向阳",
    "舒展", "从容", "开阔", "沉淀", "自在"
  ];

  const ACCESSORIES = [
    { id: "scarf", name: "小围巾", level: 2, note: "起风的时候 替你挡一挡" },
    { id: "leaf", name: "叶子帽", level: 3, note: "像刚发芽的那天" },
    { id: "star", name: "星星项圈", level: 5, note: "你走过的每一步都算数" },
    { id: "bag", name: "小背包", level: 7, note: "装得下好奇 也装得下休息" },
    { id: "cloak", name: "月光披风", level: 9, note: "夜里也有人在" }
  ];

  const BADGES = [
    { id: "first-weight", name: "正视自己", desc: "第一次记下体重", check: (s) => countWeightDays(s.entries) >= 1 },
    { id: "weight-20", name: "二十次照面", desc: "累计记录体重 20 天", check: (s) => countWeightDays(s.entries) >= 20 },
    { id: "first-checkin", name: "今天也在", desc: "完成第一次打卡", check: (s) => Object.values(s.entries).some((e) => e && e.checkIn) },
    { id: "rest-1", name: "请假的权利", desc: "第一次主动请假 不打断陪伴", check: (s) => Object.values(s.entries).some((e) => e && e.checkIn === "rest") },
    { id: "streak-7", name: "七日微光", desc: "连续相伴 7 天", check: (s) => getStreak(s.entries) >= 7 },
    { id: "streak-30", name: "三十日", desc: "连续相伴 30 天", check: (s) => getStreak(s.entries) >= 30 },
    { id: "first-workout", name: "身体开机", desc: "记录第一次力量练习", check: (s) => s.workouts.length >= 1 },
    { id: "workout-10", name: "十次练习", desc: "累计 10 次力量练习", check: (s) => s.workouts.length >= 10 },
    { id: "first-breakthrough", name: "力量突破", desc: "某个动作超过了自己的最好成绩", check: (s) => getBreakthroughs(s.workouts).length >= 1 },
    { id: "idea-1", name: "灵感初现", desc: "往瓶子里放进第一颗种子", check: (s) => s.inspirations.length >= 1 },
    { id: "idea-settled-5", name: "五句沉淀", desc: "5 条灵感沉淀下来", check: (s) => s.inspirations.filter((i) => i.status === "settled").length >= 5 },
    { id: "level-5", name: "从容", desc: "慢慢长到 5 级", check: (s) => levelFromExp(computeExp(s).total).level >= 5 }
  ];

  function isValidWeight(value) {
    return typeof value === "number" && Number.isFinite(value) && value >= MIN_WEIGHT && value <= MAX_WEIGHT;
  }

  function isValidLift(value) {
    return typeof value === "number" && Number.isFinite(value) && value >= MIN_LIFT && value <= MAX_LIFT;
  }

  function toLocalISODate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function todayISO(now) {
    return toLocalISODate(now || new Date());
  }

  function isISODate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return false;
    }
    const [year, month, day] = value.split("-").map(Number);
    const parsed = new Date(year, month - 1, day, 12);
    return parsed.getFullYear() === year && parsed.getMonth() === month - 1 && parsed.getDate() === day;
  }

  function isClockTime(value) {
    return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
  }

  function normaliseReminder(value) {
    const raw = value && typeof value === "object" && !Array.isArray(value) ? value : {};
    return {
      on: raw.on === true,
      time: isClockTime(raw.time) ? raw.time : "21:30",
      last: isISODate(raw.last) ? raw.last : ""
    };
  }

  function shiftDate(isoDate, amount) {
    if (!isISODate(isoDate)) {
      throw new TypeError("shiftDate expects a valid YYYY-MM-DD date");
    }
    const [year, month, day] = isoDate.split("-").map(Number);
    return toLocalISODate(new Date(year, month - 1, day + amount, 12));
  }

  function round1(value) {
    return Math.round(value * 10) / 10;
  }

  function createDefaultState() {
    return {
      version: 2,
      settings: {
        startWeight: null,
        goalWeight: null,
        showNumbers: false,
        equipped: [],
        reminder: {
          on: false,
          time: "21:30",
          last: ""
        }
      },
      entries: {},
      workouts: [],
      inspirations: [],
      planDefs: clonePlanDefs(),
      actions: DEFAULT_ACTIONS.slice(),
      plans: {},
      tasks: [],
      taskDone: {}
    };
  }

  function normaliseEntry(entry) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return null;
    }
    const weight = isValidWeight(entry.weight) ? round1(entry.weight) : null;
    const checkIn = CHECK_IN_TYPES.has(entry.checkIn) ? entry.checkIn : null;
    if (weight === null && checkIn === null) {
      return null;
    }
    return {
      weight,
      checkIn,
      updatedAt: typeof entry.updatedAt === "string" ? entry.updatedAt : null
    };
  }

  function cleanText(value, maxLength) {
    if (typeof value !== "string") {
      return "";
    }
    return value.replace(/\s+/g, " ").trim().slice(0, maxLength || 200);
  }

  function makeId(prefix, seed) {
    const base = typeof seed === "string" && seed ? seed : String(Math.random()).slice(2, 10);
    return `${prefix}-${base}`;
  }

  function normaliseWorkout(workout) {
    if (!workout || typeof workout !== "object" || Array.isArray(workout)) {
      return null;
    }
    const exercise = cleanText(workout.exercise, 20);
    const weight = isValidLift(workout.weight) ? round1(workout.weight) : null;
    const reps = Number.isInteger(workout.reps) && workout.reps > 0 && workout.reps <= 200 ? workout.reps : null;
    if (!exercise || weight === null) {
      return null;
    }
    const date = isISODate(workout.date) ? workout.date : null;
    if (!date) {
      return null;
    }
    const createdAt = typeof workout.createdAt === "string" ? workout.createdAt : `${date}T12:00:00.000Z`;
    /* 没有 id 的老记录按内容生成一个稳定的 id：
       同一天几组不同重量 / 不同时间不会撞成同一个，重新读一遍也还是原来的 id。 */
    const seed = `${date}${String(weight).replace(".", "_")}${createdAt}`.replace(/[^0-9A-Za-z_]/g, "").slice(0, 40);
    return {
      id: typeof workout.id === "string" && workout.id ? workout.id.slice(0, 60) : makeId("w", seed),
      date,
      exercise,
      weight,
      reps,
      note: cleanText(workout.note, 80),
      createdAt
    };
  }

  function normaliseInspiration(idea) {
    if (!idea || typeof idea !== "object" || Array.isArray(idea)) {
      return null;
    }
    const title = cleanText(idea.title, 80);
    if (!title) {
      return null;
    }
    const status = IDEA_STATUSES.includes(idea.status) ? idea.status : "seed";
    const date = isISODate(idea.date) ? idea.date : todayISO();
    return {
      id: typeof idea.id === "string" && idea.id ? idea.id.slice(0, 60) : makeId("i"),
      title,
      note: cleanText(idea.note, 400),
      status,
      date,
      createdAt: typeof idea.createdAt === "string" ? idea.createdAt : `${date}T12:00:00.000Z`,
      updatedAt: typeof idea.updatedAt === "string" ? idea.updatedAt : `${date}T12:00:00.000Z`
    };
  }

  function normaliseEquipped(value) {
    if (!Array.isArray(value)) {
      return [];
    }
    const known = new Set(ACCESSORIES.map((item) => item.id));
    return [...new Set(value.filter((id) => typeof id === "string" && known.has(id)))];
  }

  function normaliseState(raw) {
    const state = createDefaultState();
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return state;
    }

    const settings = raw.settings && typeof raw.settings === "object" ? raw.settings : {};
    state.settings.startWeight = isValidWeight(settings.startWeight) ? round1(settings.startWeight) : null;
    state.settings.goalWeight = isValidWeight(settings.goalWeight) ? round1(settings.goalWeight) : null;
    state.settings.showNumbers = settings.showNumbers === true || settings.showWeights === true;
    state.settings.equipped = normaliseEquipped(settings.equipped);
    state.settings.reminder = normaliseReminder(settings.reminder);

    const entries = raw.entries && typeof raw.entries === "object" && !Array.isArray(raw.entries) ? raw.entries : {};
    Object.entries(entries).forEach(([date, entry]) => {
      if (!isISODate(date)) {
        return;
      }
      const cleanEntry = normaliseEntry(entry);
      if (cleanEntry) {
        state.entries[date] = cleanEntry;
      }
    });

    const workouts = Array.isArray(raw.workouts) ? raw.workouts : [];
    const seenWorkouts = new Set();
    workouts.forEach((workout) => {
      const cleanWorkout = normaliseWorkout(workout);
      if (!cleanWorkout) {
        return;
      }
      /* 老备份里没有 id：不能按 id 去重，同一天的几组会被并成一组。
         有 id 的按 id 去重；没有 id 的按「日期+动作+重量+时间」认。 */
      const rawId = workout && typeof workout.id === "string" && workout.id ? workout.id : "";
      const key = rawId
        ? `id:${cleanWorkout.id}`
        : `c:${cleanWorkout.date}|${cleanWorkout.exercise}|${cleanWorkout.weight}|${cleanWorkout.reps || ""}|${cleanWorkout.createdAt}`;
      if (seenWorkouts.has(key)) {
        return;
      }
      seenWorkouts.add(key);
      state.workouts.push(cleanWorkout);
    });
    state.workouts.sort((a, b) => compareWorkoutOrder(a, b));

    const inspirations = Array.isArray(raw.inspirations) ? raw.inspirations : [];
    const seenIdeas = new Set();
    inspirations.forEach((idea) => {
      const cleanIdea = normaliseInspiration(idea);
      if (cleanIdea && !seenIdeas.has(cleanIdea.id)) {
        seenIdeas.add(cleanIdea.id);
        state.inspirations.push(cleanIdea);
      }
    });
    state.inspirations.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));

    state.planDefs = normalisePlanDefs(raw.planDefs);
    state.actions = normaliseActions(raw.actions, raw.customExercises);
    state.plans = normalisePlans(raw.plans, state.planDefs);
    state.tasks = normaliseTasks(raw.tasks);
    state.taskDone = normaliseTaskDone(raw.taskDone);

    return state;
  }

  function compareWorkoutOrder(a, b) {
    if (a.date !== b.date) {
      return a.date < b.date ? -1 : 1;
    }
    return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0;
  }

  function normaliseBackup(payload) {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new TypeError("备份文件不是有效的 JSON 对象");
    }
    if (payload.app !== undefined && payload.app !== "manman") {
      throw new TypeError("这不是 Sprout App 的备份文件");
    }
    if (!payload.data && !payload.entries) {
      throw new TypeError("备份里没有找到记录");
    }
    return normaliseState(payload.data || payload);
  }

  function hasRecord(entry) {
    return Boolean(entry && (isValidWeight(entry.weight) || CHECK_IN_TYPES.has(entry.checkIn)));
  }

  function getRecordDates(entries) {
    return Object.keys(entries).filter((date) => isISODate(date) && hasRecord(entries[date])).sort();
  }

  function countWeightDays(entries) {
    return getRecordDates(entries).filter((date) => isValidWeight(entries[date].weight)).length;
  }

  function getLatestWeightEntry(entries, onOrBefore) {
    const dates = getRecordDates(entries).filter((date) => {
      return isValidWeight(entries[date].weight) && (!onOrBefore || date <= onOrBefore);
    });
    if (!dates.length) {
      return null;
    }
    const date = dates[dates.length - 1];
    return { date, weight: entries[date].weight };
  }

  function getPreviousWeightEntry(entries, date) {
    const dates = getRecordDates(entries).filter((entryDate) => entryDate < date && isValidWeight(entries[entryDate].weight));
    if (!dates.length) {
      return null;
    }
    const previousDate = dates[dates.length - 1];
    return { date: previousDate, weight: entries[previousDate].weight };
  }

  function getWeightFeedback(entries, date, goalWeight) {
    const entry = entries[date];
    if (!hasRecord(entry) || !isValidWeight(entry.weight)) {
      return {
        mood: "calm",
        message: "今天也慢慢来 我陪着你",
        subtext: "不需要满分 出现就已经很好"
      };
    }

    if (isValidWeight(goalWeight) && Math.abs(entry.weight - goalWeight) <= 0.25) {
      return {
        mood: "happy",
        message: "已经来到这盏小灯旁 真好",
        subtext: "接下来不用追赶什么 安心生活就很好"
      };
    }

    const previous = getPreviousWeightEntry(entries, date);
    if (!previous) {
      return {
        mood: "happy",
        message: "第一条记录 是很好的开始",
        subtext: "不用急着比较 我们先认识今天的自己"
      };
    }

    const difference = Math.round((entry.weight - previous.weight) * 10) / 10;
    const comparedWithYesterday = previous.date === shiftDate(date, -1);
    const comparisonText = comparedWithYesterday ? "和昨天相比" : "和上次记录相比";

    if (Math.abs(difference) <= 0.2) {
      return {
        mood: "calm",
        message: "今天节奏刚刚好 慢慢来就好",
        subtext: `${comparisonText}变化不大 平稳也是很棒的节奏`
      };
    }

    if (difference > 0) {
      return {
        mood: "calm",
        message: "体重有波动是正常的 不必责怪自己",
        subtext: `${comparisonText}轻轻起伏 可能只是水分 饮食或睡眠`
      };
    }

    return {
      mood: "happy",
      message: "你在按自己的节奏 轻轻向前走",
      subtext: `${comparisonText}轻了一点点 也记得好好吃饭 好好休息`
    };
  }

  function getStreak(entries, referenceDate) {
    const today = referenceDate || todayISO();
    let cursor = hasRecord(entries[today]) ? today : shiftDate(today, -1);
    let streak = 0;

    while (hasRecord(entries[cursor])) {
      streak += 1;
      cursor = shiftDate(cursor, -1);
    }
    return streak;
  }

  function getRecentDates(referenceDate, count) {
    const today = referenceDate || todayISO();
    const total = Number.isInteger(count) && count > 0 ? count : 7;
    const dates = [];
    for (let offset = total - 1; offset >= 0; offset -= 1) {
      dates.push(shiftDate(today, -offset));
    }
    return dates;
  }

  function calculateGoalProgress(settings, entries) {
    const goal = isValidWeight(settings.goalWeight) ? settings.goalWeight : null;
    const latest = getLatestWeightEntry(entries);
    if (goal === null || !latest) {
      return null;
    }

    const weightDates = getRecordDates(entries).filter((date) => isValidWeight(entries[date].weight));
    const firstWeightDate = weightDates[0];
    const firstWeight = firstWeightDate ? entries[firstWeightDate].weight : latest.weight;
    const start = isValidWeight(settings.startWeight) ? settings.startWeight : firstWeight;
    let progress;

    if (Math.abs(goal - start) < 0.05) {
      progress = Math.abs(latest.weight - goal) <= 0.25 ? 100 : 0;
    } else {
      progress = ((start - latest.weight) / (start - goal)) * 100;
    }

    const percent = Math.round(Math.max(0, Math.min(100, progress)));
    let message = "此刻也是旅程的一部分";
    if (percent >= 100) {
      message = "已经来到这盏小灯旁";
    } else if (percent >= 75) {
      message = "离喜欢的状态越来越近";
    } else if (percent >= 40) {
      message = "正在按自己的节奏靠近";
    } else if (percent > 0) {
      message = "每一小步 都算数";
    }

    return {
      percent,
      message,
      start,
      latest: latest.weight,
      goal
    };
  }

  function getWeightTrend(entries, days, referenceDate) {
    const window = Number.isInteger(days) && days > 0 ? days : 7;
    const dates = getRecentDates(referenceDate, window);
    const values = dates
      .map((date) => ({ date, weight: entries[date] && isValidWeight(entries[date].weight) ? entries[date].weight : null }))
      .filter((point) => point.weight !== null);

    if (!values.length) {
      return {
        points: dates.map((date) => ({ date, weight: null, ratio: 0 })),
        count: 0,
        state: "empty",
        note: "还没有体重记录等你想记的时候 再来看看"
      };
    }

    const weights = values.map((point) => point.weight);
    const min = Math.min(...weights);
    const max = Math.max(...weights);
    const span = Math.max(max - min, 0.6);
    const low = min - span * 0.25;

    const points = dates.map((date) => {
      const weight = entries[date] && isValidWeight(entries[date].weight) ? entries[date].weight : null;
      return {
        date,
        weight,
        ratio: weight === null ? 0 : Math.max(0.12, Math.min(1, (weight - low) / (span * 1.25)))
      };
    });

    let state = "steady";
    let note = "这几天的数字很平稳 保持自己的节奏就好";
    if (values.length >= 2) {
      const diff = Math.round((values[values.length - 1].weight - values[values.length - 2].weight) * 10) / 10;
      if (diff > 0.2) {
        state = "up";
        note = "有轻微起伏 多半是水分和作息 不用紧张";
      } else if (diff < -0.2) {
        state = "down";
        note = "趋势在缓缓往下 记得把饭吃好";
      }
    } else {
      state = "collecting";
      note = "再记一两次 就能看出自己的趋势了";
    }

    return { points, count: values.length, state, note, min, max };
  }

  function getLastWorkout(workouts, exercise) {
    const list = workouts
      .filter((item) => item.exercise === exercise)
      .sort((a, b) => compareWorkoutOrder(a, b));
    return list.length ? list[list.length - 1] : null;
  }

  function getExerciseSummary(workouts) {
    const map = new Map();
    workouts.forEach((workout) => {
      const current = map.get(workout.exercise) || { exercise: workout.exercise, count: 0, best: null, last: null };
      current.count += 1;
      if (current.best === null || workout.weight > current.best.weight) {
        current.best = { weight: workout.weight, date: workout.date };
      }
      if (!current.last || compareWorkoutOrder(workout, current.last) > 0) {
        current.last = workout;
      }
      map.set(workout.exercise, current);
    });
    return [...map.values()].sort((a, b) => compareWorkoutOrder(b.last, a.last));
  }

  function getBreakthroughs(workouts) {
    const best = new Map();
    const result = [];
    workouts
      .slice()
      .sort((a, b) => compareWorkoutOrder(a, b))
      .forEach((workout) => {
        const previous = best.get(workout.exercise);
        if (previous !== undefined && workout.weight > previous + 0.001) {
          result.push({
            id: workout.id,
            exercise: workout.exercise,
            weight: workout.weight,
            date: workout.date,
            from: previous
          });
        }
        if (previous === undefined || workout.weight > previous) {
          best.set(workout.exercise, workout.weight);
        }
      });
    return result;
  }

  /* 某个动作最近几次的重量：同一天只留最后一次，按日期从旧到新返回 */
  function getExerciseHistory(workouts, exercise, limit) {
    const key = planKey(exercise);
    const max = Number.isInteger(limit) && limit > 0 ? limit : 6;
    if (!key) {
      return [];
    }
    const byDate = new Map();
    (Array.isArray(workouts) ? workouts : []).forEach((raw) => {
      const item = normaliseWorkout(raw);
      if (!item || planKey(item.exercise) !== key) {
        return;
      }
      const current = byDate.get(item.date);
      if (!current || compareWorkoutOrder(item, current) > 0) {
        byDate.set(item.date, item);
      }
    });
    return [...byDate.values()]
      .sort((a, b) => compareWorkoutOrder(a, b))
      .slice(-max)
      .map((item) => ({ date: item.date, weight: item.weight }));
  }

  /* ---------------- 周复盘：只看，不写 ---------------- */

  function formatReviewWeight(value) {
    const rounded = round1(value);
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  }

  function formatMonthDay(dateISO) {
    const parts = String(dateISO).split("-");
    return `${Number(parts[1])}/${Number(parts[2])}`;
  }

  /* 一周从周一开始，周日算这一周的最后一天 */
  function weekStartISO(dateISO) {
    const date = isISODate(dateISO) ? dateISO : todayISO();
    const weekday = new Date(`${date}T00:00:00`).getDay();
    const offset = weekday === 0 ? 6 : weekday - 1;
    return shiftDate(date, -offset);
  }

  function weekDatesOf(startISO) {
    const start = weekStartISO(startISO);
    return Array.from({ length: 7 }, (value, index) => shiftDate(start, index));
  }

  function summariseWeek(state, startISO) {
    const start = weekStartISO(startISO);
    const end = shiftDate(start, 6);
    const dates = weekDatesOf(start);
    const inWeek = new Set(dates);
    const entries = (state && state.entries) || {};
    const workouts = ((state && state.workouts) || []).filter((item) => inWeek.has(item.date));
    const ideas = ((state && state.inspirations) || []).filter((item) => inWeek.has(item.date));

    const days = new Set(workouts.map((item) => item.date));
    /* 首页点「今天这套做完了」也算练过，哪怕一组重量都没记 */
    const plans = (state && state.plans) || {};
    dates.forEach((date) => {
      const plan = plans[date];
      if (plan && plan.done === true) {
        days.add(date);
      }
    });
    const byExercise = new Map();
    workouts.forEach((item) => {
      const current = byExercise.get(item.exercise) || { exercise: item.exercise, sets: 0, best: null };
      current.sets += 1;
      if (current.best === null || item.weight > current.best) {
        current.best = item.weight;
      }
      byExercise.set(item.exercise, current);
    });

    let heaviest = null;
    byExercise.forEach((item) => {
      if (!heaviest || item.best > heaviest.weight) {
        heaviest = { exercise: item.exercise, weight: item.best };
      }
    });

    const weights = dates
      .map((date) => (entries[date] && isValidWeight(entries[date].weight) ? { date, weight: entries[date].weight } : null))
      .filter(Boolean);
    const weight = weights.length
      ? {
          count: weights.length,
          first: weights[0].weight,
          last: weights[weights.length - 1].weight,
          delta: weights.length > 1 ? round1(weights[weights.length - 1].weight - weights[0].weight) : null
        }
      : null;

    let checkIns = 0;
    let restDays = 0;
    let recordDays = 0;
    dates.forEach((date) => {
      const entry = entries[date];
      if (!hasRecord(entry)) {
        return;
      }
      recordDays += 1;
      if (entry.checkIn === "rest") {
        restDays += 1;
      } else if (entry.checkIn === "action" || entry.checkIn === "routine") {
        checkIns += 1;
      }
    });

    const breakthroughs = getBreakthroughs(((state && state.workouts) || [])).filter((item) => inWeek.has(item.date));

    return {
      start,
      end,
      label: `${formatMonthDay(start)} – ${formatMonthDay(end)}`,
      days: days.size,
      sets: workouts.length,
      exerciseCount: byExercise.size,
      exercises: [...byExercise.values()],
      heaviest,
      weight,
      breakthroughs,
      checkIns,
      restDays,
      recordDays,
      ideaCount: ideas.length,
      ideas,
      hasAnything: workouts.length > 0 || days.size > 0 || recordDays > 0
    };
  }

  /* 自动写的那一句话：只陈述，不打分 */
  function describeWeek(review, options) {
    const hideWeight = Boolean(options && options.hideWeight);
    if (!review || !review.hasAnything) {
      return "这一周留白了，也没关系。";
    }
    const parts = [];
    if (review.days > 0) {
      parts.push(review.exerciseCount > 0
        ? `练了 ${review.days} 次、${review.exerciseCount} 个动作`
        : `练了 ${review.days} 次`);
    } else if (review.checkIns > 0) {
      parts.push(`打了 ${review.checkIns} 天卡`);
    }
    if (review.heaviest) {
      const best = `最重 ${review.heaviest.exercise} ${formatReviewWeight(review.heaviest.weight)}kg`;
      parts.push(review.breakthroughs.length ? `${best}，刷新了 ${review.breakthroughs.length} 次记录` : best);
    }
    if (review.weight) {
      parts.push(
        hideWeight || review.weight.delta === null || review.weight.delta === 0
          ? `体重记了 ${review.weight.count} 次`
          : `体重 ${formatReviewWeight(review.weight.first)} → ${formatReviewWeight(review.weight.last)}kg`
      );
    }
    return `${parts.slice(0, 3).join("；")}。`;
  }

  /* 从本周往前数，最近几周（索引 0 是本周） */
  function recentWeeks(state, count, referenceDate) {
    const total = Number.isInteger(count) && count > 0 ? count : 8;
    const current = weekStartISO(referenceDate || todayISO());
    const weeks = [];
    for (let index = 0; index < total; index += 1) {
      const review = summariseWeek(state, shiftDate(current, -7 * index));
      weeks.push(Object.assign(review, { isCurrent: index === 0 }));
    }
    return weeks;
  }

  /* ---------------- 任务：日期、重复与顺延 ---------------- */

  function isoWeekday(isoDate) {
    if (!isISODate(isoDate)) {
      return 0;
    }
    const [year, month, day] = isoDate.split("-").map(Number);
    const weekday = new Date(year, month - 1, day, 12).getDay();
    return weekday === 0 ? 7 : weekday;
  }

  function daysInMonth(year, month) {
    return new Date(year, month, 0).getDate();
  }

  function monthDates(year, month) {
    const total = daysInMonth(year, month);
    return Array.from({ length: total }, (value, index) => `${year}-${String(month).padStart(2, "0")}-${String(index + 1).padStart(2, "0")}`);
  }

  function normaliseTask(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return null;
    }
    const title = cleanText(raw.title, 60);
    if (!title) {
      return null;
    }
    if (raw.date !== undefined && !isISODate(raw.date)) {
      return null;
    }
    const date = isISODate(raw.date) ? raw.date : todayISO();
    const rawStars = Number(raw.stars);
    const stars = Number.isFinite(rawStars) ? Math.min(5, Math.max(1, Math.round(rawStars))) : 3;
    const repeatType = TASK_REPEAT_TYPES.indexOf(raw.repeatType) >= 0 ? raw.repeatType : "none";
    let weekdays = [];
    if (repeatType === "weekly") {
      const source = Array.isArray(raw.weekdays) ? raw.weekdays : [];
      weekdays = [...new Set(source.map(Number).filter((value) => Number.isInteger(value) && value >= 1 && value <= 7))].sort((a, b) => a - b);
      if (!weekdays.length) {
        weekdays = [isoWeekday(date)];
      }
    }
    let monthDay = null;
    if (repeatType === "monthly") {
      const value = Number(raw.monthDay);
      monthDay = Number.isInteger(value) && value >= 1 && value <= 31 ? value : Number(date.slice(8, 10));
    }
    const rollover = repeatType === "none" && raw.rollover === true;
    const fallback = `${date}T12:00:00.000Z`;
    return {
      id: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim().slice(0, 80) : makeId("task"),
      title,
      stars,
      date,
      repeatType,
      weekdays,
      monthDay,
      rollover,
      createdAt: typeof raw.createdAt === "string" && raw.createdAt ? raw.createdAt : fallback,
      updatedAt: typeof raw.updatedAt === "string" && raw.updatedAt ? raw.updatedAt : (typeof raw.createdAt === "string" && raw.createdAt ? raw.createdAt : fallback)
    };
  }

  function normaliseTasks(value) {
    const list = Array.isArray(value) ? value : [];
    const map = new Map();
    list.forEach((raw) => {
      const task = normaliseTask(raw);
      if (task && map.size < MAX_TASKS) {
        map.set(task.id, task);
      }
    });
    return [...map.values()];
  }

  function normaliseTaskDone(value) {
    const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
    const result = {};
    Object.entries(source).forEach(([taskId, dates]) => {
      if (typeof taskId !== "string" || !taskId.trim() || !dates || typeof dates !== "object" || Array.isArray(dates)) {
        return;
      }
      const clean = {};
      Object.entries(dates).forEach(([date, completedAt]) => {
        if (!isISODate(date)) {
          return;
        }
        clean[date] = typeof completedAt === "string" && completedAt ? completedAt : `${date}T12:00:00.000Z`;
      });
      if (Object.keys(clean).length) {
        result[taskId.trim().slice(0, 80)] = clean;
      }
    });
    return result;
  }

  function isTaskScheduledOn(task, isoDate) {
    if (!task || !isISODate(isoDate) || !isISODate(task.date) || isoDate < task.date) {
      return false;
    }
    if (task.repeatType === "daily") {
      return true;
    }
    if (task.repeatType === "weekly") {
      return Array.isArray(task.weekdays) && task.weekdays.indexOf(isoWeekday(isoDate)) >= 0;
    }
    if (task.repeatType === "monthly") {
      const [year, month] = isoDate.split("-").map(Number);
      const day = Number(isoDate.slice(8, 10));
      return day === Math.min(task.monthDay || 1, daysInMonth(year, month));
    }
    return isoDate === task.date;
  }

  function isTaskDoneOn(doneMap, taskId, isoDate) {
    const dates = doneMap && typeof doneMap === "object" ? doneMap[taskId] : null;
    return Boolean(dates && typeof dates === "object" && dates[isoDate]);
  }

  function taskCompletedOnOrAfter(task, doneMap) {
    const dates = doneMap && typeof doneMap === "object" ? doneMap[task.id] : null;
    if (!dates || typeof dates !== "object") {
      return false;
    }
    return Object.keys(dates).some((date) => isISODate(date) && date >= task.date);
  }

  function tasksForDate(state, isoDate) {
    if (!isISODate(isoDate)) {
      return [];
    }
    const tasks = state && Array.isArray(state.tasks) ? state.tasks : [];
    const doneMap = state && state.taskDone && typeof state.taskDone === "object" ? state.taskDone : {};
    const result = [];
    tasks.forEach((task) => {
      if (!task || !isISODate(task.date)) {
        return;
      }
      let due = isTaskScheduledOn(task, isoDate);
      let carriedFrom = "";
      if (task.repeatType === "none" && task.rollover === true && task.date < isoDate) {
        const doneToday = isTaskDoneOn(doneMap, task.id, isoDate);
        const completed = taskCompletedOnOrAfter(task, doneMap);
        if (doneToday || !completed) {
          due = true;
          carriedFrom = task.date;
        }
      }
      if (!due) {
        return;
      }
      const done = isTaskDoneOn(doneMap, task.id, isoDate);
      result.push({
        task,
        date: isoDate,
        carriedFrom,
        done,
        completedAt: done ? doneMap[task.id][isoDate] : ""
      });
    });
    result.sort((a, b) => {
      if (a.done !== b.done) {
        return a.done ? 1 : -1;
      }
      if (a.task.stars !== b.task.stars) {
        return b.task.stars - a.task.stars;
      }
      if (a.task.createdAt !== b.task.createdAt) {
        return a.task.createdAt < b.task.createdAt ? -1 : 1;
      }
      return a.task.id < b.task.id ? -1 : (a.task.id > b.task.id ? 1 : 0);
    });
    return result;
  }

  function computeExp(state) {
    const entries = state.entries || {};
    const weightDays = countWeightDays(entries);
    const checkInDays = Object.values(entries).filter((entry) => entry && (entry.checkIn === "action" || entry.checkIn === "routine")).length;
    const restDays = Object.values(entries).filter((entry) => entry && entry.checkIn === "rest").length;
    const workoutCount = (state.workouts || []).length;
    const ideaCount = (state.inspirations || []).length;
    const settledCount = (state.inspirations || []).filter((idea) => idea.status === "settled").length;

    const total = weightDays * EXP_RULES.weightDay
      + checkInDays * EXP_RULES.checkIn
      + restDays * EXP_RULES.rest
      + workoutCount * EXP_RULES.workout
      + ideaCount * EXP_RULES.idea
      + settledCount * EXP_RULES.settled;

    return {
      total,
      breakdown: {
        weightDays,
        checkInDays,
        restDays,
        workouts: workoutCount,
        ideas: ideaCount,
        settled: settledCount
      }
    };
  }

  function expNeededForLevel(level) {
    const steps = Math.max(0, level - 1);
    return 50 * steps * steps + 30 * steps;
  }

  function levelFromExp(exp) {
    const safeExp = Number.isFinite(exp) && exp > 0 ? exp : 0;
    let level = 1;
    while (level < 30 && safeExp >= expNeededForLevel(level + 1)) {
      level += 1;
    }
    const base = expNeededForLevel(level);
    const next = expNeededForLevel(level + 1);
    const span = Math.max(1, next - base);
    return {
      level,
      title: LEVEL_TITLES[Math.min(level - 1, LEVEL_TITLES.length - 1)],
      exp: safeExp,
      current: safeExp - base,
      required: span,
      progress: Math.max(0, Math.min(1, (safeExp - base) / span))
    };
  }

  function unlockedAccessories(level) {
    return ACCESSORIES.filter((item) => item.level <= level);
  }

  function accessoriesForLevel(level) {
    return ACCESSORIES.filter((item) => item.level === level);
  }

  function evaluateBadges(state, referenceDate) {
    const enriched = {
      entries: state.entries || {},
      workouts: state.workouts || [],
      inspirations: state.inspirations || []
    };
    const streak = getStreak(enriched.entries, referenceDate);
    return BADGES.map((badge) => {
      let unlocked = false;
      try {
        unlocked = badge.check(enriched, streak);
      } catch (error) {
        unlocked = false;
      }
      return { id: badge.id, name: badge.name, desc: badge.desc, unlocked };
    });
  }

  function breakthroughBadges(workouts) {
    const map = new Map();
    getBreakthroughs(workouts).forEach((item) => {
      const current = map.get(item.exercise);
      if (!current || item.weight > current.weight) {
        map.set(item.exercise, item);
      }
    });
    return [...map.values()].map((item) => ({
      id: `break-${item.exercise}`,
      exercise: item.exercise,
      name: `${item.exercise} 突破`,
      desc: "刷新了自己的最好成绩",
      unlocked: true
    }));
  }

  function mergeStates(current, backup) {
    const cleanCurrent = normaliseState(current);
    const cleanBackup = normaliseState(backup);

    const workouts = new Map();
    /* 同一天的几组在旧数据里可能共用一个 id，用「id+重量+时间」当键，
       这样既不会把不同的组并掉，重复导入同一份备份也不会翻倍。 */
    [...cleanCurrent.workouts, ...cleanBackup.workouts].forEach((item) => {
      workouts.set(`${item.id}|${item.weight}|${item.createdAt}`, item);
    });
    const inspirations = new Map();
    [...cleanCurrent.inspirations, ...cleanBackup.inspirations].forEach((item) => inspirations.set(item.id, item));
    const tasks = new Map();
    [...cleanCurrent.tasks, ...cleanBackup.tasks].forEach((item) => tasks.set(item.id, item));
    const taskDone = {};
    [cleanCurrent.taskDone, cleanBackup.taskDone].forEach((source) => {
      Object.entries(source).forEach(([taskId, dates]) => {
        taskDone[taskId] = Object.assign({}, taskDone[taskId], dates);
      });
    });

    return normaliseState({
      version: 2,
      settings: {
        startWeight: cleanBackup.settings.startWeight ?? cleanCurrent.settings.startWeight,
        goalWeight: cleanBackup.settings.goalWeight ?? cleanCurrent.settings.goalWeight,
        showNumbers: cleanBackup.settings.showNumbers || cleanCurrent.settings.showNumbers,
        equipped: cleanBackup.settings.equipped.length ? cleanBackup.settings.equipped : cleanCurrent.settings.equipped,
        reminder: cleanCurrent.settings.reminder
      },
      entries: {
        ...cleanCurrent.entries,
        ...cleanBackup.entries
      },
      workouts: [...workouts.values()],
      inspirations: [...inspirations.values()],
      planDefs: cleanBackup.planDefs || cleanCurrent.planDefs,
      actions: normaliseActions([...cleanCurrent.actions, ...cleanBackup.actions]),
      plans: {
        ...cleanBackup.plans,
        ...cleanCurrent.plans
      },
      tasks: [...tasks.values()],
      taskDone
    });
  }

  /* ---------------- 网页更新：比版本 ---------------- */

  // 更新包里的 builtAt 固定长这样 "2026-11-29 21:25:43"，按字符串比大小就够。
  function isNewerBuild(remoteBuiltAt, installedBuiltAt) {
    const remote = typeof remoteBuiltAt === "string" ? remoteBuiltAt.trim() : "";
    const installed = typeof installedBuiltAt === "string" ? installedBuiltAt.trim() : "";
    if (!remote) {
      return false;
    }
    if (!installed) {
      return true;
    }
    return remote > installed;
  }

  // 每次更新写到新的目录，不覆盖正在用的那一份；旧目录等新页面确认能打开后再清。
  let bundleSeq = 0;
  function bundleFolderName(builtAt) {
    const numbers = String(builtAt || "").replace(/\D/g, "").slice(0, 14);
    bundleSeq += 1;
    return "web-bundle-" + (numbers || "manual") + "-" + Date.now() + "-" + bundleSeq;
  }

  return {
    CHECK_IN_TYPES,
    IDEA_STATUSES,
    MIN_WEIGHT,
    MAX_WEIGHT,
    MIN_LIFT,
    MAX_LIFT,
    TASK_REPEAT_TYPES,
    MAX_TASKS,
    EXERCISE_PRESETS,
    EXERCISE_LIBRARY,
    PLAN_TEMPLATES,
    DEFAULT_PLAN_DEFS,
    PLAN_ORDER,
    MAX_PLAN_ITEMS,
    MAX_ACTIONS,
    DEFAULT_ACTIONS,
    clonePlanDefs,
    normalisePlanDefs,
    normalisePlanItem,
    normalisePlanItems,
    planItemName,
    planItemDone,
    normaliseActions,
    normaliseCustomExercises,
    exerciseLibrary,
    EXP_RULES,
    LEVEL_TITLES,
    ACCESSORIES,
    BADGES,
    isValidWeight,
    isValidLift,
    toLocalISODate,
    todayISO,
    isISODate,
    shiftDate,
    createDefaultState,
    normaliseState,
    normaliseBackup,
    normaliseWorkout,
    normaliseInspiration,
    normalisePlan,
    normalisePlans,
    planSets,
    nextPlanDay,
    planDays,
    PLAN_DAY_POOL,
    MAX_PLAN_DAYS,
    matchPlanItem,
    resolveTrainingDay,
    planProgress,
    previewNextTrainingDay,
    hasRecord,
    getRecordDates,
    countWeightDays,
    getLatestWeightEntry,
    getPreviousWeightEntry,
    getWeightFeedback,
    getStreak,
    getRecentDates,
    calculateGoalProgress,
    getWeightTrend,
    getLastWorkout,
    getExerciseSummary,
    getExerciseHistory,
    getBreakthroughs,
    weekStartISO,
    weekDatesOf,
    summariseWeek,
    describeWeek,
    recentWeeks,
    formatReviewWeight,
    isoWeekday,
    daysInMonth,
    monthDates,
    normaliseTask,
    normaliseTasks,
    normaliseTaskDone,
    isTaskScheduledOn,
    isTaskDoneOn,
    tasksForDate,
    computeExp,
    expNeededForLevel,
    levelFromExp,
    unlockedAccessories,
    accessoriesForLevel,
    evaluateBadges,
    breakthroughBadges,
    mergeStates,
    isNewerBuild,
    bundleFolderName
  };
});
