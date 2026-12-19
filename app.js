(function () {
  "use strict";

  const L = window.ManmanLogic;
  if (!L) {
    console.error("Sprout：逻辑模块没有加载成功");
    return;
  }

  const STORAGE_KEY = "manman.local.v2";
  const LEGACY_KEY = "manman.local.v1";
  const TABS = ["home", "body", "tasks", "data"];
  const TAB_TITLES = {
    home: "Sprout 不着急 慢慢来",
    body: "身体 Sprout",
    tasks: "任务 Sprout",
    data: "设置 Sprout"
  };
  const CHECK_IN_LABELS = { action: "小小行动", routine: "如常生活", rest: "主动请假" };
  const STATUS_LABELS = { seed: "种子", exploring: "探索", settled: "沉淀" };
  const ACCESSORY_GLYPHS = { scarf: "⌇", leaf: "❧", star: "✦", bag: "▣", cloak: "☾" };
  const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  const TASK_WEEKDAY_SHORT = ["一", "二", "三", "四", "五", "六", "日"];
  const MOBILE_QUERY = window.matchMedia("(max-width: 900px)");
  const REDUCED_MOTION_QUERY = window.matchMedia("(prefers-reduced-motion: reduce)");
  const isMobileLayout = () => MOBILE_QUERY.matches;
  const prefersReducedMotion = () => REDUCED_MOTION_QUERY.matches;

  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));

  let state = loadState();
  let currentTab = "home";
  let ideaFilter = "all";
  let homePlanOpen = false;
  let reviewOpen = false;
  let taskMonthCursor = { year: Number(L.todayISO().slice(0, 4)), month: Number(L.todayISO().slice(5, 7)) };
  let taskSelectedDate = L.todayISO();
  let taskEditorId = null;
  let taskDraftStars = 3;
  let taskDraftRepeat = "none";
  let taskDraftWeekdays = [];
  let toastTimer = null;
  let confirmHandler = null;
  let storageWarned = false;
  let baseCatMood = "calm";
  const motionTimers = new WeakMap();

  /* ---------------- 存储 ---------------- */

  function loadState() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        return L.normaliseState(JSON.parse(saved));
      }
      const legacy = localStorage.getItem(LEGACY_KEY);
      if (legacy) {
        const migrated = L.normaliseState(JSON.parse(legacy));
        localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
        return migrated;
      }
    } catch (error) {
      console.warn("Sprout：本地数据读取失败 已使用新的空白记录", error);
    }
    return L.createDefaultState();
  }

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (error) {
      console.warn("Sprout：本地数据保存失败", error);
      if (!storageWarned) {
        storageWarned = true;
        showToast("浏览器没有允许保存可以先去「设置」页备份一份");
      }
    }
  }

  /* ---------------- 小工具 ---------------- */

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) {
      node.className = className;
    }
    if (text !== undefined && text !== null) {
      node.textContent = text;
    }
    return node;
  }

  function svgIcon(pathData, viewBox) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", viewBox || "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    pathData.forEach((item) => {
      const path = document.createElementNS("http://www.w3.org/2000/svg", item.tag || "path");
      Object.entries(item.attrs).forEach(([key, value]) => path.setAttribute(key, value));
      svg.appendChild(path);
    });
    return svg;
  }

  function svgNode(name, attrs) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", name);
    Object.entries(attrs || {}).forEach(([key, value]) => node.setAttribute(key, String(value)));
    return node;
  }

  function formatNumber(value) {
    if (!Number.isFinite(value)) {
      return "—";
    }
    return Number.isInteger(value) ? String(value) : value.toFixed(1);
  }

  function formatWeight(value) {
    return `${formatNumber(value)} kg`;
  }

  function formatDate(isoDate) {
    if (!L.isISODate(isoDate)) {
      return isoDate;
    }
    const [year, month, day] = isoDate.split("-").map(Number);
    return `${month}月${day}日 ${WEEKDAYS[new Date(year, month - 1, day, 12).getDay()]}`;
  }

  function shortDate(isoDate) {
    if (!L.isISODate(isoDate)) {
      return isoDate;
    }
    const [, month, day] = isoDate.split("-").map(Number);
    return `${month}/${day}`;
  }

  function formatClockTime(isoDateTime) {
    if (!isoDateTime) {
      return "";
    }
    const date = new Date(isoDateTime);
    if (Number.isNaN(date.getTime())) {
      return "";
    }
    return date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
  }

  function isToday(isoDate) {
    return isoDate === L.todayISO();
  }

  function todayEntry() {
    return state.entries[L.todayISO()] || null;
  }

  function nudge(input) {
    if (!input) {
      return;
    }
    input.classList.remove("input-nudge");
    void input.offsetWidth;
    input.classList.add("input-nudge");
    input.focus();
  }

  function showToast(message, tone) {
    const toast = $("#toast");
    toast.textContent = message;
    toast.classList.remove("is-action", "is-rest");
    if (tone) {
      toast.classList.add(`is-${tone}`);
    }
    toast.classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("visible"), 3200);
  }

  function transientClass(node, className, duration) {
    if (!node) {
      return;
    }
    clearTimeout(motionTimers.get(node));
    node.classList.remove(className);
    if (prefersReducedMotion()) {
      return;
    }
    void node.offsetWidth;
    node.classList.add(className);
    motionTimers.set(node, window.setTimeout(() => {
      node.classList.remove(className);
      motionTimers.delete(node);
    }, duration));
  }

  function openDialogFrom(dialog, trigger) {
    if (!dialog) {
      return;
    }
    dialog.classList.remove("is-origin-opening");
    if (typeof dialog.showModal === "function") {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else {
      dialog.setAttribute("open", "");
    }

    if (!prefersReducedMotion()) {
      const source = trigger && trigger.isConnected ? trigger : null;
      const sourceRect = source && typeof source.getBoundingClientRect === "function"
        ? source.getBoundingClientRect()
        : null;
      const rect = dialog.getBoundingClientRect();
      if (sourceRect && sourceRect.width && sourceRect.height && rect.width && rect.height) {
        dialog.style.setProperty("--dialog-origin-x", `${sourceRect.left + sourceRect.width / 2 - rect.left}px`);
        dialog.style.setProperty("--dialog-origin-y", `${sourceRect.top + sourceRect.height / 2 - rect.top}px`);
      } else {
        dialog.style.setProperty("--dialog-origin-x", "50%");
        dialog.style.setProperty("--dialog-origin-y", "50%");
      }
      transientClass(dialog, "is-origin-opening", 220);
    }
  }

  function flyIdeaToCard(sourceRect, target, title) {
    if (prefersReducedMotion() || !sourceRect || !target || typeof target.getBoundingClientRect !== "function") {
      return;
    }
    const targetRect = target.getBoundingClientRect();
    if (!targetRect.width || !targetRect.height) {
      return;
    }
    const flight = el("div", "idea-flight");
    flight.setAttribute("aria-hidden", "true");
    flight.appendChild(el("span", "idea-flight__seed", "✦"));
    flight.appendChild(el("span", "idea-flight__label", title.slice(0, 32)));
    flight.style.left = `${sourceRect.left + sourceRect.width / 2}px`;
    flight.style.top = `${sourceRect.top + sourceRect.height / 2}px`;
    document.body.appendChild(flight);
    if (typeof flight.animate !== "function") {
      flight.remove();
      return;
    }

    const dx = targetRect.left + Math.min(targetRect.width / 2, 150) - (sourceRect.left + sourceRect.width / 2);
    const dy = targetRect.top + Math.min(targetRect.height / 2, 46) - (sourceRect.top + sourceRect.height / 2);
    const lift = Math.max(46, Math.min(110, Math.abs(dy) * .2 + 42));
    const animation = flight.animate([
      { transform: "translate(-50%, -50%) translate(0, 0) scale(.86)", opacity: 0 },
      { opacity: 1, offset: .12 },
      { transform: `translate(-50%, -50%) translate(${dx * .48}px, ${dy * .42 - lift}px) scale(1)`, opacity: .96, offset: .5 },
      { transform: `translate(-50%, -50%) translate(${dx}px, ${dy}px) scale(.48)`, opacity: 0 }
    ], { duration: 480, easing: "cubic-bezier(.2, .72, .2, 1)", fill: "forwards" });
    animation.onfinish = () => {
      flight.remove();
      transientClass(target, "is-arriving", 480);
    };
    animation.oncancel = () => flight.remove();
  }

  const CONFIRM_DEFAULTS = { title: "要把它拿走吗", yes: "拿走吧", no: "先留着" };

  function askConfirm(message, handler, options) {
    const config = Object.assign({}, CONFIRM_DEFAULTS, options || {});
    $("#confirmTitle").textContent = config.title;
    $("#confirmText").textContent = message;
    $("#confirmYes").textContent = config.yes;
    $("#confirmNo").textContent = config.no;
    confirmHandler = handler;
    openDialogFrom($("#confirmDialog"), document.activeElement);
  }

  function celebrate() {
    const scene = $("#catScene");
    scene.classList.remove("celebrate");
    void scene.offsetWidth;
    scene.classList.add("celebrate");
    setTimeout(() => scene.classList.remove("celebrate"), 2300);
  }

  async function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (error) {
        /* 继续尝试兼容方式 */
      }
    }
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "readonly");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (error) {
      ok = false;
    }
    area.remove();
    return ok;
  }

  /* ---------------- 标签切换 ---------------- */

  /* 老链接里的 #growth 现在并进设置里的复盘子页，#ideas 去掉了 */
  function normaliseTab(tab) {
    if (tab === "growth" || tab === "review") {
      return "data";
    }
    if (tab === "ideas") {
      return "home";
    }
    return tab;
  }

  function setTab(tab, options) {
    const settings = options || {};
    tab = normaliseTab(tab);
    if (!TABS.includes(tab)) {
      tab = "home";
    }
    if (tab !== currentTab) {
      currentTab = tab;
    }
    reviewOpen = false;
    const reviewPanel = $("#panel-review");
    if (reviewPanel) {
      reviewPanel.hidden = true;
      reviewPanel.classList.remove("is-entering");
    }
    TABS.forEach((name) => {
      const button = $(`#tab-${name}`);
      const panel = $(`#panel-${name}`);
      const active = name === tab;
      if (!button || !panel) {
        return;
      }
      button.setAttribute("aria-selected", active ? "true" : "false");
      button.tabIndex = active ? 0 : -1;
      panel.hidden = !active;
      panel.classList.remove("is-entering");
      if (active) {
        void panel.offsetWidth;
        panel.classList.add("is-entering");
      }
    });
    document.title = TAB_TITLES[tab];
    if (settings.focus) {
      $(`#tab-${tab}`).focus();
    }
    if (settings.updateHash !== false) {
      const nextHash = `#${tab}`;
      if (window.location.hash !== nextHash) {
        try {
          history.replaceState(null, "", nextHash);
        } catch (error) {
          // file:// 文档的 origin 是 null replaceState 会被拒绝 退回改 hash
          window.location.hash = nextHash;
        }
      }
    }
    if (settings.scroll !== false) {
      /* 手机上整页不滚，滚动条在 .panels 里——切页面时把它拉回顶部 */
      const panels = $(".panels");
      if (panels && window.getComputedStyle(panels).overflowY === "auto") {
        panels.scrollTop = 0;
      }
      const tabs = $(".tabs");
      const fixedTabs = tabs && window.getComputedStyle(tabs).position === "fixed";
      const anchor = fixedTabs ? $(`#panel-${tab}`) : tabs;
      const top = anchor ? anchor.getBoundingClientRect().top + window.scrollY : 0;
      if (window.scrollY > top + 4) {
        window.scrollTo({ top: Math.max(0, top - 8), behavior: "auto" });
      }
    }
    renderTab(tab);
  }

  function openReview(options) {
    const settings = options || {};
    reviewOpen = true;
    currentTab = "data";
    TABS.forEach((name) => {
      const button = $(`#tab-${name}`);
      const panel = $(`#panel-${name}`);
      if (button) {
        button.setAttribute("aria-selected", name === "data" ? "true" : "false");
        button.tabIndex = name === "data" ? 0 : -1;
      }
      if (panel) {
        panel.hidden = true;
        panel.classList.remove("is-entering");
      }
    });
    const reviewPanel = $("#panel-review");
    if (reviewPanel) {
      reviewPanel.hidden = false;
      reviewPanel.classList.remove("is-entering");
      void reviewPanel.offsetWidth;
      reviewPanel.classList.add("is-entering");
    }
    document.title = "复盘 Sprout";
    if (settings.updateHash !== false && window.location.hash !== "#review") {
      try {
        history.replaceState(null, "", "#review");
      } catch (error) {
        window.location.hash = "#review";
      }
    }
    if (settings.scroll !== false) {
      const panels = $(".panels");
      if (panels && window.getComputedStyle(panels).overflowY === "auto") {
        panels.scrollTop = 0;
      }
      const tabs = $(".tabs");
      const fixedTabs = tabs && window.getComputedStyle(tabs).position === "fixed";
      const anchor = fixedTabs ? reviewPanel : tabs;
      const top = anchor ? anchor.getBoundingClientRect().top + window.scrollY : 0;
      if (window.scrollY > top + 4) {
        window.scrollTo({ top: Math.max(0, top - 8), behavior: "auto" });
      }
    }
    renderReview();
    if (settings.focus) {
      const back = $("#reviewBackButton");
      if (back) {
        back.focus();
      }
    }
  }

  function renderTab(tab) {
    if (tab === "home") {
      renderHome();
    } else if (tab === "body") {
      renderBody();
    } else if (tab === "tasks") {
      renderTasks();
    } else if (tab === "data") {
      renderSettings();
    }
  }

  /* ---------------- 渲染：顶栏 ---------------- */

  function renderHeader() {
    const exp = L.computeExp(state);
    const level = L.levelFromExp(exp.total);
    $("#headerLevelText").textContent = `Lv.${level.level} ${level.title}`;
    const showNumbers = state.settings.showNumbers;
    const toggle = $("#numbersToggle");
    toggle.setAttribute("aria-pressed", showNumbers ? "true" : "false");
    toggle.title = showNumbers ? "隐藏具体数字" : "显示具体数字";
    $("#numbersToggleText").textContent = showNumbers ? "藏数字" : "看数字";
    $("#showNumbersInput").checked = showNumbers;
    $("#showNumbersDialogInput").checked = showNumbers;
  }

  /* ---------------- 渲染：首页 ---------------- */

  function renderHome() {
    const today = L.todayISO();
    const entry = todayEntry();
    const exp = L.computeExp(state);
    const level = L.levelFromExp(exp.total);
    const showNumbers = state.settings.showNumbers;

    $("#todayLabel").textContent = formatDate(today);
    $("#streakCount").textContent = String(L.getStreak(state.entries));

    $("#homeLevel").textContent = `Lv.${level.level}`;
    $("#homeLevelTitle").textContent = level.title;
    $("#homeExpFill").style.width = `${Math.round(level.progress * 100)}%`;
    $("#homeExpTrack").setAttribute("aria-valuenow", String(Math.round(level.progress * 100)));
    $("#homeExpText").textContent = `${level.current} / ${level.required} EXP`;

    syncCheckinForm(entry);

    const todayWorkouts = state.workouts.filter((item) => item.date === today);
    const todayIdeas = state.inspirations.filter((item) => item.date === today);

    renderCompanion(entry, todayWorkouts, todayIdeas, level);
    renderAccessories();
    renderHomePlan();
    renderHomeTasks();
  }


  /* 首页的今日训练清单：纯文字 + 发丝线，只看不动，点了也不跳页 */
  function renderHomePlan() {
    const section = $("#homePlan");
    if (!section) {
      return;
    }
    const context = currentPlanContext();
    const def = state.planDefs[context.day] || L.DEFAULT_PLAN_DEFS[context.day];
    const items = def && Array.isArray(def.items) ? def.items : [];
    if (!items.length) {
      section.hidden = true;
      return;
    }
    const entry = todayEntry();
    const record = context.record;
    const resting = Boolean((entry && entry.checkIn === "rest") || (record && record.rest));
    const finishedDay = Boolean(record && record.done && !resting);
    const completedAt = finishedDay ? formatClockTime(record.doneAt) : "";
    section.hidden = false;
    section.classList.toggle("is-rest", resting);
    $("#homePlanDay").textContent = `Day ${context.day}`;
    $("#homePlanNote").textContent = resting ? "⏸ 留到明天" : planTitle(context.day);
    $("#homePlanNote").classList.toggle("is-rest", resting);

    const card = $("#homePlanCard");
    if (card) {
      card.classList.toggle("is-done", finishedDay);
      card.setAttribute("aria-pressed", finishedDay ? "true" : "false");
      card.setAttribute("aria-label", resting
        ? `今天请假了 点一下改成做过`
        : finishedDay
          ? `Day ${context.day} ${completedAt ? `${completedAt} 完成` : "今天这套做完了"} 点一下取消`
          : `Day ${context.day} 点一下就算今天这套做完`);
    }

    const list = $("#homePlanList");
    list.textContent = "";
    let doneCount = 0;
    items.forEach((planItem, index) => {
      const name = L.planItemName(planItem);
      const sets = (record && record.sets && record.sets[name]) || [];
      const last = sets.length ? sets[sets.length - 1] : null;
      const finished = finishedDay || sets.length > 0;
      if (finished) {
        doneCount += 1;
      }
      const row = el("div", "home-plan-item");
      row.dataset.item = name;
      row.appendChild(el("span", "home-plan-index", `${index + 1}.`));
      row.appendChild(el("span", "home-plan-name", name));
      const status = el("span", "home-plan-state");
      if (finished) {
        status.classList.add("is-done");
        const mark = el("span", "home-plan-check");
        mark.appendChild(svgIcon([{ attrs: { d: "m5 12.5 4.5 4.5L19 7" } }], "0 0 24 24"));
        status.appendChild(mark);
        status.appendChild(document.createTextNode(last ? `已记录 ${formatNumber(last.weight)}kg` : "今天做过"));
      } else {
        status.appendChild(el("span", "home-plan-ring"));
      }
      row.appendChild(status);
      row.setAttribute("aria-label", finished
        ? (last ? `${name} 已记录 ${formatNumber(last.weight)}kg` : `${name} 今天做过`)
        : `${name} 还没记录`);
      list.appendChild(row);
    });
    syncHomePlanOpen();

    const stateTag = $("#homePlanState");
    if (stateTag) {
      stateTag.textContent = finishedDay ? `✓ ${completedAt ? `${completedAt} 完成` : "今天做过了"}` : `${doneCount} / ${items.length}`;
      stateTag.classList.toggle("is-done", finishedDay);
      stateTag.classList.toggle("has-timestamp", Boolean(completedAt));
      stateTag.title = completedAt ? `今天 ${completedAt} 完成` : "";
    }
    renderHomePlanNext(resting);
  }

  function syncHomePlanOpen() {
    const toggle = $("#homePlanToggle");
    const list = $("#homePlanList");
    if (list) {
      list.hidden = !homePlanOpen;
    }
    if (toggle) {
      toggle.setAttribute("aria-expanded", homePlanOpen ? "true" : "false");
      toggle.setAttribute("aria-label", homePlanOpen ? "收起今日动作" : "展开今日动作");
      toggle.classList.toggle("is-open", homePlanOpen);
    }
    const text = $("#homePlanToggleText");
    if (text) {
      text.textContent = homePlanOpen ? "收起动作" : "今日动作";
    }
  }

  /* 清单底下说清楚明天练哪套：这套全部记过才换，没记完或请假都还是同一天 */
  function renderHomePlanNext(resting) {
    const node = $("#homePlanNext");
    if (!node) {
      return;
    }
    const next = L.previewNextTrainingDay(state.plans, L.todayISO(), state.planDefs);
    if (resting) {
      node.textContent = `今天请假 · 明天还是 Day ${next.day}`;
    } else if (next.complete) {
      node.textContent = `明天换 Day ${next.day} · ${planTitle(next.day)}`;
    } else if (!next.total) {
      node.textContent = `明天还是 Day ${next.day}`;
    } else {
      node.textContent = `明天还是 Day ${next.day} · 点一下上面那张卡 这套就算过了`;
    }
  }

  /* 两个状态直接点、再点取消，没有提交按钮 */
  function syncCheckinForm(entry) {
    const kind = entry && entry.checkIn ? entry.checkIn : "";
    const group = $("#checkinOptions");
    if (group) {
      group.querySelectorAll(".checkin-option").forEach((chip) => {
        const on = chip.dataset.checkin === kind;
        chip.classList.toggle("is-selected", on);
        chip.setAttribute("aria-pressed", on ? "true" : "false");
      });
    }
    applyCatMood();
  }

  function computeCompanion(entry, todayWorkouts, todayIdeas) {
    const today = L.todayISO();

    if (entry && entry.checkIn === "rest" && !todayWorkouts.length && !todayIdeas.length) {
      return { mood: "rest", message: "我在睡觉 也在陪你" };
    }

    if (todayWorkouts.length) {
      const last = todayWorkouts[todayWorkouts.length - 1];
      return {
        mood: "happy",
        message: state.settings.showNumbers
          ? `今天${last.exercise}记到了 ${formatWeight(last.weight)}`
          : `今天${last.exercise}已记下`
      };
    }

    if (todayIdeas.length) {
      return { mood: "happy", message: "又多了一颗想知道的种子" };
    }

    if (entry && L.isValidWeight(entry.weight)) {
      const feedback = L.getWeightFeedback(state.entries, today, state.settings.goalWeight);
      return { mood: feedback.mood, message: feedback.message };
    }

    if (entry && entry.checkIn === "action") {
      return { mood: "happy", message: "小小行动也算数 我记下了" };
    }

    if (entry && entry.checkIn) {
      return {
        mood: "calm",
        message: entry.checkIn === "rest" ? "今天请假 也是一种照顾自己" : "如常的一天"
      };
    }

    return { mood: "calm", message: "今天也慢慢来 我陪着你" };
  }

  function renderCompanion(entry, todayWorkouts, todayIdeas) {
    const mood = computeCompanion(entry, todayWorkouts, todayIdeas);
    baseCatMood = mood.mood;
    $("#catMessage").textContent = mood.message;
    applyCatMood();
  }

  // 猫咪的样子跟着今天的状态走：小小行动=战斗 主动请假=睡觉 其余原样
  function previewMood() {
    const group = $("#checkinOptions");
    const chip = group ? group.querySelector(".checkin-option.is-selected") : null;
    if (!chip) return "";
    if (chip.dataset.checkin === "action") return "combat";
    if (chip.dataset.checkin === "rest") return "rest";
    return "";
  }

  function applyCatMood() {
    const scene = $("#catScene");
    if (!scene) return;
    scene.dataset.mood = previewMood() || baseCatMood;
  }

  /* ---------------- 渲染：身体 ---------------- */

  function renderBody() {
    const showNumbers = state.settings.showNumbers;
    const count = L.countWeightDays(state.entries);
    $("#weightCount").textContent = `${count} 次`;

    const latest = L.getLatestWeightEntry(state.entries);
    if (latest) {
      $("#weightHeadline").textContent = `最近一次是 ${formatDate(latest.date)}${showNumbers ? ` ${formatWeight(latest.weight)}` : ""}`;
    } else {
      $("#weightHeadline").textContent = "";
    }

    renderTrend();
    renderGoal();
    renderTraining();
  }

  function renderTrend() {
    const trend = L.getWeightTrend(state.entries, 7);
    const chart = $("#trendChart");
    chart.textContent = "";

    const stateLabels = {
      empty: "还没有记录",
      collecting: "还在收集",
      steady: "很平稳",
      down: "缓缓向下",
      up: "轻轻起伏"
    };
    const stateEl = $("#trendState");
    stateEl.textContent = stateLabels[trend.state] || "还在收集";
    stateEl.className = `trend-state ${trend.state}`;

    const dates = $("#trendDates");
    dates.textContent = "";
    trend.points.forEach((point) => dates.appendChild(el("span", "", shortDate(point.date))));

    const recorded = trend.points.filter((point) => point.weight !== null);
    if (!recorded.length) {
      return;
    }

    const width = 640;
    const height = 200;
    const padX = 22;
    const top = 26;
    const bottom = height - 4;
    const stepX = (width - padX * 2) / Math.max(1, trend.points.length - 1);
    const xFor = (index) => padX + index * stepX;
    const yFor = (ratio) => bottom - Math.max(0.06, Math.min(1, ratio)) * (bottom - top);

    const drawn = [];
    trend.points.forEach((point, index) => {
      if (point.weight === null) {
        return;
      }
      drawn.push({ x: xFor(index), y: yFor(point.ratio), today: isToday(point.date) });
    });

    let linePath;
    if (drawn.length === 1) {
      linePath = `M${(drawn[0].x - 10).toFixed(1)} ${drawn[0].y.toFixed(1)} L${(drawn[0].x + 10).toFixed(1)} ${drawn[0].y.toFixed(1)}`;
    } else {
      linePath = drawn
        .map((node, index) => `${index === 0 ? "M" : "L"}${node.x.toFixed(1)} ${node.y.toFixed(1)}`)
        .join(" ");
    }

    const firstX = drawn[0].x - 10;
    const lastX = drawn[drawn.length - 1].x + 10;
    const areaPath = `${linePath} L${lastX.toFixed(1)} ${bottom} L${firstX.toFixed(1)} ${bottom} Z`;

    const svg = svgNode("svg", {
      class: "trend-svg",
      viewBox: `0 0 ${width} ${height}`,
      preserveAspectRatio: "none",
      "aria-hidden": "true",
      focusable: "false"
    });

    const defs = svgNode("defs", {});
    const gradient = svgNode("linearGradient", { id: "trendFill", x1: "0", y1: "0", x2: "0", y2: "1" });
    gradient.appendChild(svgNode("stop", { offset: "0%", "stop-color": "#8f9e8c", "stop-opacity": "0.22" }));
    gradient.appendChild(svgNode("stop", { offset: "100%", "stop-color": "#8f9e8c", "stop-opacity": "0" }));
    defs.appendChild(gradient);
    svg.appendChild(defs);

    svg.appendChild(svgNode("path", { class: "trend-area", d: areaPath }));
    svg.appendChild(svgNode("path", { class: "trend-line", d: linePath }));

    drawn.forEach((node) => {
      const size = node.today ? 9 : 6.5;
      svg.appendChild(
        svgNode("rect", {
          class: `trend-dot${node.today ? " today" : ""}`,
          x: (node.x - size / 2).toFixed(1),
          y: (node.y - size / 2).toFixed(1),
          width: size,
          height: size,
          rx: 1.2
        })
      );
    });

    chart.appendChild(svg);
  }

  function renderGoal() {
    const progress = L.calculateGoalProgress(state.settings, state.entries);
    const block = $("#goalBlock");
    if (!progress) {
      block.hidden = true;
      return;
    }
    block.hidden = false;
    $("#goalPercent").textContent = `${progress.percent}%`;
    $("#goalProgress").style.width = `${progress.percent}%`;
    $("#goalProgressTrack").setAttribute("aria-valuenow", String(progress.percent));

    const numbers = $("#goalNumbers");
    numbers.hidden = !state.settings.showNumbers;
    numbers.textContent = `起点 ${formatWeight(progress.start)} 现在 ${formatWeight(progress.latest)} 方向 ${formatWeight(progress.goal)}`;
  }

  /* ---------------- 渲染：训练计划 ---------------- */

  function currentPlanContext() {
    const today = L.todayISO();
    const resolved = L.resolveTrainingDay(state.plans, today, state.planDefs);
    return { today, day: resolved.day, record: state.plans[today] || null };
  }

  function planTitle(day) {
    const def = state.planDefs && state.planDefs[day];
    return def ? def.title : L.DEFAULT_PLAN_DEFS[day].title;
  }

  function todayRecord(day) {
    const today = L.todayISO();
    const chosen = day || currentPlanContext().day;
    if (!state.plans[today]) {
      state.plans[today] = { day: chosen, rest: false, done: false, doneAt: null, sets: {} };
    } else {
      state.plans[today].day = chosen;
    }
    return state.plans[today];
  }

  function renderPlanBanner(record) {
    const banner = $("#planBanner");
    if (!banner) {
      return;
    }
    const entry = todayEntry();
    const resting = Boolean((record && record.rest) || (entry && entry.checkIn === "rest"));
    const action = Boolean(entry && entry.checkIn === "action");
    banner.classList.remove("is-rest", "is-action");
    if (resting) {
      banner.hidden = false;
      banner.classList.add("is-rest");
      banner.textContent = "⏸ 今日已请假 计划顺延";
    } else if (action) {
      banner.hidden = false;
      banner.classList.add("is-action");
      banner.textContent = "✓ 小小行动 今天动过了";
    } else {
      banner.hidden = true;
      banner.textContent = "";
    }
  }
  function planDays() {
    return L.planDays(state.planDefs);
  }

  function nextFreeDay() {
    const used = planDays();
    return L.PLAN_DAY_POOL.find((day) => used.indexOf(day) < 0) || "";
  }

  function openNewDayDialog() {
    const next = nextFreeDay();
    if (!next) {
      showToast(`最多 ${L.MAX_PLAN_DAYS} 套计划 已经满了`);
      return;
    }
    newDayPending = next;
    $("#newDayHint").textContent = `会新建一套 Day ${next} 动作等下有动作库可以挑`;
    $("#newDayInput").value = "";
    const dialog = $("#newDayDialog");
    openDialogFrom(dialog, document.activeElement);
    setTimeout(() => $("#newDayInput").focus(), 30);
  }

  function createPlanDay(event) {
    event.preventDefault();
    const day = newDayPending || nextFreeDay();
    if (!day) {
      showToast(`最多 ${L.MAX_PLAN_DAYS} 套计划 已经满了`);
      return;
    }
    const title = ($("#newDayInput").value || "").replace(/\s+/g, " ").trim().slice(0, 16);
    state.planDefs[day] = { title: title || `第 ${day} 套`, items: [] };
    newDayPending = "";
    const dialog = $("#newDayDialog");
    if (dialog && typeof dialog.close === "function") {
      dialog.close();
    }
    todayRecord(day);
    persist();
    renderBody();
    renderHome();
    showToast(`Day ${day} 建好了 从「编辑计划」挑几个动作`);
  }

  function renderPlanSwitch(context) {
    const bar = $("#planSwitch");
    bar.textContent = "";
    planDays().forEach((day) => {
      const button = el("button", "plan-tab", `Day ${day}`);
      button.type = "button";
      button.dataset.plan = day;
      button.setAttribute("role", "tab");
      const active = day === context.day;
      button.setAttribute("aria-selected", active ? "true" : "false");
      button.classList.toggle("is-active", active);
      button.title = planTitle(day);
      button.addEventListener("click", () => switchPlan(day));
      bar.appendChild(button);
    });
    const add = el("button", "plan-add", "+");
    add.type = "button";
    add.title = "加一套自己的计划";
    add.setAttribute("aria-label", "加一套自己的计划");
    add.addEventListener("click", openNewDayDialog);
    bar.appendChild(add);

    const edit = el("button", "plan-edit", "编辑计划");
    edit.type = "button";
    edit.title = "增删动作 调整顺序";
    edit.addEventListener("click", openPlanEditor);
    bar.appendChild(edit);
  }

  function switchPlan(day) {
    if (planDays().indexOf(day) < 0) {
      return;
    }
    if (currentPlanContext().day === day) {
      return;
    }
    todayRecord(day);
    persist();
    renderBody();
    renderHome();
    showToast(`换成 Day ${day} 了`);
  }

  /* 记完之后那句话：今天这一次的重量 */
  function setSummaryText(sets) {
    if (!sets || !sets.length) return "";
    const last = sets[sets.length - 1];
    const value = Number(last && last.weight);
    return Number.isFinite(value) ? `今天 ${formatNumber(value)}kg` : "";
  }

  /* 动作卡片旁边的小折线：只画近几次的重量，不显示坐标数字 */
  function renderExerciseSpark(container, points) {
    if (!container) {
      return;
    }
    container.textContent = "";
    const width = 72;
    const height = 26;
    const padX = 4;
    const padY = 5;
    const svg = svgNode("svg", {
      viewBox: `0 0 ${width} ${height}`,
      class: "ex-spark-svg",
      "aria-hidden": "true",
      focusable: "false"
    });
    const values = (Array.isArray(points) ? points : [])
      .map((point) => Number(point && point.weight))
      .filter((value) => Number.isFinite(value));
    if (!values.length) {
      svg.appendChild(svgNode("line", {
        x1: padX,
        y1: height / 2,
        x2: width - padX,
        y2: height / 2,
        class: "ex-spark-empty"
      }));
      container.appendChild(svg);
      return;
    }
    if (values.length === 1) {
      svg.appendChild(svgNode("circle", {
        cx: width / 2,
        cy: height / 2,
        r: 2.3,
        class: "ex-spark-dot is-last"
      }));
      container.appendChild(svg);
      return;
    }
    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min;
    const coords = values.map((value, index) => ({
      x: padX + (index * (width - padX * 2)) / (values.length - 1),
      y: range > 0 ? padY + ((max - value) / range) * (height - padY * 2) : height / 2
    }));
    svg.appendChild(svgNode("path", {
      d: coords.map((point, index) => `${index ? "L" : "M"}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(" "),
      class: "ex-spark-line"
    }));
    coords.forEach((point, index) => {
      svg.appendChild(svgNode("circle", {
        cx: point.x.toFixed(1),
        cy: point.y.toFixed(1),
        r: index === coords.length - 1 ? 2.2 : 1.6,
        class: index === coords.length - 1 ? "ex-spark-dot is-last" : "ex-spark-dot"
      }));
    });
    container.appendChild(svg);
  }

  let openExerciseName = "";
  let openExerciseDay = "";

  function setExerciseCardOpen(node, open) {
    node.classList.toggle("is-open", open);
    const body = $(".exercise-body", node);
    const head = $(".exercise-head", node);
    if (body) {
      body.inert = !open;
      body.setAttribute("aria-hidden", open ? "false" : "true");
      $$("input, button", body).forEach((control) => {
        control.tabIndex = open ? 0 : -1;
      });
    }
    if (head) {
      head.setAttribute("aria-expanded", open ? "true" : "false");
    }
  }

  function renderTraining() {
    const context = currentPlanContext();
    const record = context.record || { day: context.day, rest: false, sets: {} };
    const def = state.planDefs[context.day];
    const progress = L.planProgress(record, state.planDefs);

    if (openExerciseDay !== context.day) {
      openExerciseName = "";
      openExerciseDay = context.day;
    }
    if (openExerciseName && !(def.items || []).some((item) => L.planItemName(item) === openExerciseName)) {
      openExerciseName = "";
    }

    $("#workoutCount").textContent = `${progress.done} / ${progress.total}`;
    $("#liftCard").classList.toggle("is-rest", record.rest === true);
    /* 请假入口在首页的「主动请假」，这里只在请假时留一个「回到今天的计划」 */

    renderPlanBanner(record);
    renderPlanSwitch(context);

    const list = $("#exerciseList");
    list.textContent = "";

    def.items.forEach((item, index) => {
      const name = L.planItemName(item);
      const sets = L.planSets(record, name);
      const isOpen = openExerciseName === name;
      const bodyId = `exBody-${context.day}-${index}`;

      const block = el("section", "exercise");
      block.dataset.item = name;
      block.classList.toggle("is-recorded", sets.length > 0);

      const head = el("button", "exercise-head");
      head.type = "button";
      head.setAttribute("aria-expanded", isOpen ? "true" : "false");
      head.setAttribute("aria-controls", bodyId);
      head.appendChild(el("span", "ex-name", name));
      const latestHistory = L.getExerciseHistory(state.workouts, name, 1);
      const latestLift = latestHistory[latestHistory.length - 1] || null;
      const headWeight = el("span", "ex-head-weight");
      headWeight.textContent = latestLift ? formatWeight(latestLift.weight) : "—";
      headWeight.classList.toggle("is-empty", !latestLift);
      head.appendChild(headWeight);
      block.appendChild(head);

      const body = el("div", "exercise-body");
      body.id = bodyId;
      body.setAttribute("aria-hidden", isOpen ? "false" : "true");
      const inner = el("div", "exercise-body-inner");
      const row = el("div", "exercise-row");
      const form = el("form", "exercise-form");
      const weightInput = el("input", "ex-input ex-weight");
      weightInput.type = "number";
      weightInput.inputMode = "decimal";
      weightInput.min = "0";
      weightInput.max = "500";
      weightInput.step = "0.5";
      weightInput.placeholder = "重量";
      weightInput.setAttribute("enterkeyhint", "done");
      weightInput.setAttribute("autocomplete", "off");
      weightInput.setAttribute("aria-label", `${name} 重量 kg`);
      const weightWrap = el("div", "ex-input-wrap");
      const weightUnit = el("span", "ex-unit", "kg");
      weightWrap.append(weightInput, weightUnit);

      const check = el("button", "ex-check");
      check.type = "submit";
      check.setAttribute("aria-label", `记下 ${name} 今天的重量`);
      check.appendChild(svgIcon([{ tag: "path", attrs: { d: "m5 12.5 4.5 4.5L19 7" } }], "0 0 24 24"));

      form.append(weightWrap, check);
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        handleSetSubmit({ exercise: name, form, weightInput, block });
      });
      const spark = el("div", "ex-spark");
      spark.setAttribute("aria-hidden", "true");
      renderExerciseSpark(spark, L.getExerciseHistory(state.workouts, name, 6));
      row.append(form, spark);
      inner.appendChild(row);

      /* 记完之后原地留一句：今天这一次多重 */
      const log = el("p", "ex-log", setSummaryText(sets));
      log.hidden = !sets.length;
      inner.appendChild(log);
      body.appendChild(inner);
      block.appendChild(body);

      head.addEventListener("click", () => {
        const willOpen = !block.classList.contains("is-open");
        $$("#exerciseList .exercise").forEach((node) => {
          setExerciseCardOpen(node, willOpen && node === block);
        });
        openExerciseName = willOpen ? name : "";
        openExerciseDay = context.day;
      });

      list.appendChild(block);
      setExerciseCardOpen(block, isOpen);
    });

    if (!def.items.length) {
      list.appendChild(el("p", "order-empty", "这个计划还没有动作 点「编辑计划」从动作库挑几个"));
    }
  }
  /* ---------------- 渲染：灵感瓶 ---------------- */

  function renderIdeas() {
    const counts = { seed: 0, exploring: 0, settled: 0 };
    state.inspirations.forEach((item) => {
      counts[item.status] = (counts[item.status] || 0) + 1;
    });

    const tabCount = $("#ideaTabCount");
    const open = counts.seed + counts.exploring;
    tabCount.hidden = open === 0;
    tabCount.textContent = String(open);

    $$(".pill").forEach((button) => {
      button.classList.toggle("is-active", button.dataset.filter === ideaFilter);
    });

    const list = $("#ideaList");
    list.textContent = "";
    const items = state.inspirations.filter((item) => ideaFilter === "all" || item.status === ideaFilter);

    if (!items.length) {
      const empty = el("div", "idea-empty");
      empty.setAttribute("role", "img");
      empty.setAttribute("aria-label", "瓶子还是空的");
      const bottle = svgIcon([
        { tag: "rect", attrs: { x: 19, y: 2, width: 12, height: 6, rx: 1.5, fill: "currentColor", opacity: ".5" } },
        { tag: "path", attrs: { d: "M21 9h8v9", fill: "none", stroke: "currentColor", "stroke-width": 2 } },
        { tag: "rect", attrs: { x: 10, y: 18, width: 30, height: 50, rx: 8, fill: "none", stroke: "currentColor", "stroke-width": 2 } },
        { tag: "rect", attrs: { x: 17, y: 47, width: 4, height: 4, fill: "currentColor", opacity: ".55" } },
        { tag: "rect", attrs: { x: 24, y: 39, width: 4, height: 4, fill: "currentColor", opacity: ".32" } },
        { tag: "rect", attrs: { x: 28, y: 53, width: 4, height: 4, fill: "currentColor", opacity: ".55" } }
      ], "0 0 48 72");
      bottle.classList.add("empty-bottle");
      empty.appendChild(bottle);
      list.appendChild(empty);
      return;
    }

    items.forEach((item) => {
      const card = el("article", "idea-card");
      card.dataset.status = item.status;
      card.dataset.ideaId = item.id;

      const top = el("div", "idea-card-top");
      top.appendChild(el("span", "idea-status", STATUS_LABELS[item.status]));
      top.appendChild(el("span", "idea-date", shortDate(item.date)));
      card.appendChild(top);

      card.appendChild(el("h3", "idea-title", item.title));
      if (item.note) {
        card.appendChild(el("p", "idea-note", item.note));
      }

      const actions = el("div", "idea-actions");

      if (item.status === "seed") {
        const next = el("button", "idea-action", "开始探索");
        next.type = "button";
        next.addEventListener("click", () => advanceIdea(item.id, "exploring"));
        actions.appendChild(next);
      } else if (item.status === "exploring") {
        const next = el("button", "idea-action", "沉淀下来");
        next.type = "button";
        next.addEventListener("click", () => advanceIdea(item.id, "settled"));
        actions.appendChild(next);
      }

      const remove = el("button", "idea-action ghost", "拿走");
      remove.type = "button";
      remove.addEventListener("click", () => removeIdea(item.id));
      actions.appendChild(remove);

      card.appendChild(actions);
      list.appendChild(card);
    });
  }

  function advanceIdea(id, status) {
    const item = state.inspirations.find((idea) => idea.id === id);
    if (!item) {
      return;
    }
    item.status = status;
    item.updatedAt = new Date().toISOString();
    persist();
    renderIdeas();
    renderHome();
    renderReview();
    renderSettings();
    showToast(status === "settled" ? "沉淀下来了 随时可以再回来" : "开始探索吧 不着急有结果");
  }

  function removeIdea(id) {
    const item = state.inspirations.find((idea) => idea.id === id);
    if (!item) {
      return;
    }
    askConfirm(`「${item.title}」会从瓶子里拿走 之后可以从备份里找回`, () => {
      state.inspirations = state.inspirations.filter((idea) => idea.id !== id);
      persist();
      renderIdeas();
      renderHome();
      renderReview();
      renderSettings();
      showToast("已经拿走了");
    });
  }

  /* ---------------- 渲染：任务 ---------------- */

  function taskRepeatLabel(task) {
    if (!task) {
      return "";
    }
    if (task.repeatType === "daily") {
      return "每天";
    }
    if (task.repeatType === "weekly") {
      const days = (task.weekdays || []).map((value) => `周${TASK_WEEKDAY_SHORT[value - 1] || ""}`).join("、");
      return days ? `每${days}` : "每周";
    }
    if (task.repeatType === "monthly") {
      return `每月 ${task.monthDay} 号`;
    }
    return "";
  }

  function createTaskStars(stars) {
    const wrap = el("span", "task-stars");
    wrap.setAttribute("aria-label", `执行强度 ${stars} 星`);
    for (let index = 1; index <= 5; index += 1) {
      const star = el("span", index <= stars ? "task-star is-on" : "task-star", "★");
      star.setAttribute("aria-hidden", "true");
      wrap.appendChild(star);
    }
    return wrap;
  }

  function buildTaskCard(info, options) {
    const task = info.task;
    const card = el("button", "task-card");
    card.type = "button";
    if (info.done) {
      card.classList.add("is-done");
    }
    if (options && options.compact) {
      card.classList.add("is-compact");
    }
    card.dataset.taskId = task.id;
    card.dataset.taskToggle = task.id;
    card.dataset.date = info.date || L.todayISO();
    card.setAttribute("aria-pressed", info.done ? "true" : "false");
    card.setAttribute("aria-label", `${info.done ? "取消完成" : "完成"}：${task.title}`);
    card.title = "点一下完成 · 长按编辑";

    const text = el("span", "task-card-text");
    const titleLine = el("span", "task-title-line");
    titleLine.appendChild(createTaskStars(task.stars));
    titleLine.appendChild(el("span", "task-title", task.title));
    text.appendChild(titleLine);
    const metaParts = [];
    if (info.carriedFrom) {
      metaParts.push(`顺延自 ${shortDate(info.carriedFrom)}`);
    }
    const repeat = taskRepeatLabel(task);
    if (repeat) {
      metaParts.push(repeat);
    }
    if (metaParts.length) {
      text.appendChild(el("span", "task-meta", metaParts.join(" · ")));
    }

    const status = el("span", "task-state", info.done ? "✓ 完成" : "未完成");

    card.appendChild(text);
    card.appendChild(status);
    return card;
  }

  function renderHomeTasks() {
    const listNode = $("#homeTaskList");
    if (!listNode) {
      return;
    }
    const items = L.tasksForDate(state, L.todayISO());
    listNode.textContent = "";
    items.forEach((item) => listNode.appendChild(buildTaskCard(item, { compact: true })));
    const empty = $("#homeTaskEmpty");
    if (empty) {
      empty.hidden = items.length > 0;
    }
  }

  function renderTasks() {
    const listNode = $("#taskList");
    if (!listNode) {
      return;
    }
    const items = L.tasksForDate(state, taskSelectedDate);
    listNode.textContent = "";
    items.forEach((item) => listNode.appendChild(buildTaskCard(item)));
    const empty = $("#taskEmpty");
    if (empty) {
      empty.hidden = items.length > 0;
    }
    const heading = $("#taskSelectedDate");
    if (heading) {
      heading.textContent = taskSelectedDate === L.todayISO() ? "今天" : formatDate(taskSelectedDate);
    }
    const sub = $("#taskSelectedSub");
    if (sub) {
      const doneCount = items.filter((item) => item.done).length;
      const summary = items.length ? `${doneCount} / ${items.length} 完成` : "这一天还没有任务";
      sub.textContent = taskSelectedDate === L.todayISO() ? `${formatDate(taskSelectedDate)} · ${summary}` : summary;
    }
    renderTaskCalendar();
  }

  function renderTaskCalendar() {
    const grid = $("#taskCalendarGrid");
    if (!grid) {
      return;
    }
    const year = taskMonthCursor.year;
    const month = taskMonthCursor.month;
    const label = $("#taskMonthLabel");
    if (label) {
      label.textContent = `${year} 年 ${month} 月`;
    }
    grid.textContent = "";
    const firstDate = `${year}-${String(month).padStart(2, "0")}-01`;
    const offset = Math.max(0, L.isoWeekday(firstDate) - 1);
    for (let index = 0; index < offset; index += 1) {
      const blank = el("span", "task-day is-blank");
      blank.setAttribute("aria-hidden", "true");
      grid.appendChild(blank);
    }
    const today = L.todayISO();
    L.monthDates(year, month).forEach((date) => {
      const items = L.tasksForDate(state, date);
      const doneCount = items.filter((item) => item.done).length;
      const button = el("button", "task-day");
      button.type = "button";
      button.dataset.date = date;
      if (date === today) {
        button.classList.add("is-today");
      }
      if (date === taskSelectedDate) {
        button.classList.add("is-selected");
      }
      if (items.length) {
        button.classList.add("has-tasks");
        if (doneCount === items.length) {
          button.classList.add("is-complete");
        }
      }
      button.setAttribute("aria-pressed", date === taskSelectedDate ? "true" : "false");
      button.setAttribute("aria-label", `${formatDate(date)}${items.length ? `，${items.length} 个任务，已完成 ${doneCount} 个` : "，没有任务"}`);
      button.appendChild(el("span", "task-day-number", String(Number(date.slice(8, 10)))));
      if (items.length) {
        const dot = el("span", "task-day-dot");
        dot.setAttribute("aria-hidden", "true");
        button.appendChild(dot);
      }
      grid.appendChild(button);
    });
  }

  function setTaskMonth(year, month) {
    if (month < 1) {
      month = 12;
      year -= 1;
    } else if (month > 12) {
      month = 1;
      year += 1;
    }
    taskMonthCursor = { year, month };
    const prefix = `${year}-${String(month).padStart(2, "0")}-`;
    if (!taskSelectedDate.startsWith(prefix)) {
      taskSelectedDate = `${prefix}01`;
    }
    renderTasks();
  }

  function syncTaskDialog() {
    $$("#taskStarPicker button").forEach((button) => {
      const active = Number(button.dataset.star) <= taskDraftStars;
      button.classList.toggle("is-on", active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
    });
    const starCaption = $("#taskStarCaption");
    if (starCaption) {
      starCaption.textContent = `${taskDraftStars} 星`;
    }
    $$("#taskRepeatPicker button").forEach((button) => {
      const active = button.dataset.repeat === taskDraftRepeat;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
    });
    const weekdayRow = $("#taskWeekdaysRow");
    if (weekdayRow) {
      weekdayRow.hidden = taskDraftRepeat !== "weekly";
    }
    $$("#taskWeekdayPicker button").forEach((button) => {
      const active = taskDraftWeekdays.includes(Number(button.dataset.weekday));
      button.classList.toggle("is-on", active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
    });
    const monthDayRow = $("#taskMonthDayRow");
    if (monthDayRow) {
      monthDayRow.hidden = taskDraftRepeat !== "monthly";
    }
    const rolloverRow = $("#taskRolloverRow");
    if (rolloverRow) {
      rolloverRow.hidden = taskDraftRepeat !== "none";
    }
  }

  function openTaskDialog(task, trigger) {
    taskEditorId = task ? task.id : null;
    const targetDate = task ? task.date : (L.isISODate(taskSelectedDate) ? taskSelectedDate : L.todayISO());
    taskDraftStars = task ? task.stars : 3;
    taskDraftRepeat = task ? task.repeatType : "none";
    taskDraftWeekdays = task && Array.isArray(task.weekdays) && task.weekdays.length
      ? task.weekdays.slice()
      : [L.isoWeekday(targetDate)];
    $("#taskDialogTitle").textContent = task ? "编辑任务" : "新任务";
    $("#taskTitleInput").value = task ? task.title : "";
    $("#taskDateInput").value = targetDate;
    $("#taskMonthDayInput").value = String(task && task.monthDay ? task.monthDay : Number(targetDate.slice(8, 10)));
    $("#taskRolloverInput").checked = Boolean(task && task.rollover);
    $("#taskDeleteButton").hidden = !task;
    syncTaskDialog();
    openDialogFrom($("#taskDialog"), trigger);
  }

  function saveTask(event) {
    event.preventDefault();
    const titleInput = $("#taskTitleInput");
    const title = titleInput.value.replace(/\s+/g, " ").trim().slice(0, 60);
    if (!title) {
      showToast("给这个任务写个名字");
      nudge(titleInput);
      return;
    }
    const dateValue = $("#taskDateInput").value;
    const date = L.isISODate(dateValue) ? dateValue : L.todayISO();
    const repeatType = L.TASK_REPEAT_TYPES.includes(taskDraftRepeat) ? taskDraftRepeat : "none";
    let weekdays = [];
    if (repeatType === "weekly") {
      weekdays = taskDraftWeekdays.filter((value) => Number.isInteger(value) && value >= 1 && value <= 7).sort((a, b) => a - b);
      if (!weekdays.length) {
        weekdays = [L.isoWeekday(date)];
      }
    }
    let monthDay = null;
    if (repeatType === "monthly") {
      const value = parseInt($("#taskMonthDayInput").value, 10);
      monthDay = Number.isInteger(value) && value >= 1 && value <= 31 ? value : Number(date.slice(8, 10));
    }
    const rollover = repeatType === "none" && $("#taskRolloverInput").checked;
    const now = new Date().toISOString();
    const editing = Boolean(taskEditorId);
    if (editing) {
      const task = state.tasks.find((item) => item.id === taskEditorId);
      if (task) {
        Object.assign(task, {
          title,
          stars: taskDraftStars,
          date,
          repeatType,
          weekdays,
          monthDay,
          rollover,
          updatedAt: now
        });
      }
    } else {
      const task = L.normaliseTask({
        id: makeId("task"),
        title,
        stars: taskDraftStars,
        date,
        repeatType,
        weekdays,
        monthDay,
        rollover,
        createdAt: now,
        updatedAt: now
      });
      if (task) {
        state.tasks.push(task);
      }
    }
    state = L.normaliseState(state);
    persist();
    const dialog = $("#taskDialog");
    if (dialog && typeof dialog.close === "function") {
      dialog.close();
    } else if (dialog) {
      dialog.removeAttribute("open");
    }
    taskSelectedDate = date;
    taskMonthCursor = { year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)) };
    renderHome();
    renderTasks();
    renderReview();
    renderSettings();
    showToast(editing ? "任务改好了" : "任务记下了");
    taskEditorId = null;
  }

  function deleteTask() {
    if (!taskEditorId) {
      return;
    }
    const task = state.tasks.find((item) => item.id === taskEditorId);
    if (!task) {
      return;
    }
    const taskId = task.id;
    const dialog = $("#taskDialog");
    if (dialog && typeof dialog.close === "function") {
      dialog.close();
    } else if (dialog) {
      dialog.removeAttribute("open");
    }
    askConfirm(`「${task.title}」和它的勾选记录会一起删掉`, () => {
      state.tasks = state.tasks.filter((item) => item.id !== taskId);
      if (state.taskDone && state.taskDone[taskId]) {
        delete state.taskDone[taskId];
      }
      persist();
      renderHome();
      renderTasks();
      renderReview();
      showToast("任务删掉了");
    }, { title: "删除这个任务吗", yes: "删除", no: "先留着" });
    taskEditorId = null;
  }

  function toggleTaskDone(taskId, date) {
    const task = state.tasks.find((item) => item.id === taskId);
    if (!task || !L.isISODate(date)) {
      return;
    }
    const dates = state.taskDone[taskId] || {};
    const wasDone = Boolean(dates[date]);
    if (wasDone) {
      delete dates[date];
      if (!Object.keys(dates).length) {
        delete state.taskDone[taskId];
      }
    } else {
      state.taskDone[taskId] = Object.assign({}, dates, { [date]: new Date().toISOString() });
    }
    persist();
    renderHomeTasks();
    renderTasks();
    renderReview();
    showToast(wasDone ? "任务还没做完" : "任务做好啦");
  }

  /* ---------------- 渲染：复盘 ---------------- */

  function renderReview() {
    const exp = L.computeExp(state);
    const level = L.levelFromExp(exp.total);
    const hideWeight = !state.settings.showNumbers;
    const weeks = L.recentWeeks(state, 7);
    const current = weeks[0];

    $("#reviewWeekTag").textContent = "本周";
    $("#reviewRange").textContent = current.label;
    $("#reviewSentence").textContent = L.describeWeek(current, { hideWeight });
    renderReviewStats(current, hideWeight);
    renderReviewHistory(weeks.slice(1), hideWeight);

    $("#growthLevel").textContent = `Lv.${level.level}`;
    $("#growthTitle").textContent = level.title;
    $("#growthExpFill").style.width = `${Math.round(level.progress * 100)}%`;
    $("#growthExpTrack").setAttribute("aria-valuenow", String(Math.round(level.progress * 100)));
    $("#growthExpText").textContent = `${level.current} / ${level.required} EXP`;
    $("#traceNote").textContent = `Lv.${level.level} ${level.title} · ${exp.total} EXP`;

    renderAccessories(level.level);
    renderBadges();
    renderSettings();
  }

  /* 这一周的几个数字：只放已经有的，别用「总吨位」这种要次数才算得出来的东西 */
  function renderReviewStats(review, hideWeight) {
    const wrap = $("#reviewStats");
    if (!wrap) {
      return;
    }
    wrap.textContent = "";

    const tiles = [];
    if (review.days > 0) {
      tiles.push({ value: String(review.days), unit: "次", label: "训练" });
    }
    if (review.sets > 0) {
      tiles.push({ value: String(review.sets), unit: "次", label: "重量记录" });
    }
    if (review.heaviest) {
      tiles.push({ value: L.formatReviewWeight(review.heaviest.weight), unit: "kg", label: `最重 ${review.heaviest.exercise}` });
    }
    if (review.weight) {
      if (hideWeight || review.weight.delta === null || review.weight.delta === 0) {
        tiles.push({ value: String(review.weight.count), unit: "次", label: "体重记录" });
      } else {
        const sign = review.weight.delta > 0 ? "+" : "";
        tiles.push({ value: `${sign}${review.weight.delta.toFixed(1)}`, unit: "kg", label: "体重变化" });
      }
    }
    if (review.restDays > 0) {
      tiles.push({ value: String(review.restDays), unit: "天", label: "给自己放假" });
    }

    if (!tiles.length) {
      wrap.appendChild(el("p", "review-stats-empty", "这一周还没有数字，等有一两条记录，这里就有东西了。"));
      return;
    }

    tiles.forEach((tile) => {
      const item = el("div", "review-stat");
      const value = el("span", "review-stat-value", tile.value);
      value.appendChild(el("span", "review-stat-unit", tile.unit));
      item.appendChild(value);
      item.appendChild(el("span", "review-stat-label", tile.label));
      wrap.appendChild(item);
    });
  }

  /* 往周：只列真的有东西的那几周，留白的不铺满一屏 */
  function renderReviewHistory(weeks, hideWeight) {
    const list = $("#reviewList");
    const empty = $("#reviewEmpty");
    if (!list) {
      return;
    }
    const past = weeks.filter((week) => week.hasAnything);

    $("#reviewHistoryCount").textContent = `${past.length} 周`;
    list.textContent = "";
    list.hidden = past.length === 0;
    if (empty) {
      empty.hidden = past.length > 0;
    }

    past.forEach((week) => {
      const row = el("li", "review-week");
      row.appendChild(el("span", "review-week-range", week.label));
      row.appendChild(el("span", "review-week-text", L.describeWeek(week, { hideWeight })));
      list.appendChild(row);
    });
  }

  function renderAccessories(level) {
    const current = level || L.levelFromExp(L.computeExp(state).total).level;
    const wrap = $("#accessoryList");
    if (!wrap) {
      return;
    }
    wrap.textContent = "";
    const equipped = new Set(state.settings.equipped);
    const scene = $(".cat-illustration");

    L.ACCESSORIES.forEach((item) => {
      const unlocked = item.level <= current;
      const isOn = equipped.has(item.id);
      const row = el("div", `accessory-item${unlocked ? "" : " locked"}${isOn ? " equipped" : ""}`);

      const swatch = el("span", "accessory-swatch", unlocked ? (ACCESSORY_GLYPHS[item.id] || "✦") : "?");
      row.appendChild(swatch);

      const text = el("div");
      text.appendChild(el("span", "accessory-name", item.name));
      if (!unlocked) {
        text.appendChild(el("span", "accessory-note", `Lv.${item.level} 解锁`));
      }
      row.appendChild(text);

      const button = el("button", "equip-button", unlocked ? (isOn ? "已戴上" : "戴上") : "未解锁");
      button.type = "button";
      button.disabled = !unlocked;
      if (isOn) {
        button.classList.add("is-on");
      }
      button.addEventListener("click", () => toggleAccessory(item.id));
      row.appendChild(button);

      wrap.appendChild(row);
    });

    if (scene) {
      scene.dataset.acc = state.settings.equipped.filter((id) => {
        const item = L.ACCESSORIES.find((entry) => entry.id === id);
        return item && item.level <= current;
      }).join(" ");
    }
  }

  function toggleAccessory(id) {
    const level = L.levelFromExp(L.computeExp(state).total).level;
    const item = L.ACCESSORIES.find((entry) => entry.id === id);
    if (!item || item.level > level) {
      showToast(`到 Lv.${item ? item.level : "?"} 才会解锁`);
      return;
    }
    const equipped = new Set(state.settings.equipped);
    if (equipped.has(id)) {
      equipped.delete(id);
      showToast(`${item.name}已经收回衣柜`);
    } else {
      equipped.add(id);
      showToast(`慢慢戴上了${item.name}`);
    }
    state.settings.equipped = [...equipped];
    persist();
    renderAccessories(level);
    renderHome();
  }

  function renderBadges() {
    const badges = L.evaluateBadges(state).concat(L.breakthroughBadges(state.workouts));
    const unlocked = badges.filter((badge) => badge.unlocked);
    $("#badgeCount").textContent = `${unlocked.length} / ${badges.length}`;

    const grid = $("#badgeGrid");
    grid.textContent = "";
    badges.forEach((badge) => {
      const item = el("div", `badge-item${badge.unlocked ? "" : " locked"}`);
      item.appendChild(el("span", "badge-mark", badge.unlocked ? "✦" : ""));
      const text = el("div");
      text.appendChild(el("span", "badge-name", badge.name));
      text.appendChild(el("span", "badge-desc", badge.desc));
      item.appendChild(text);
      grid.appendChild(item);
    });

    const breakthroughs = L.breakthroughBadges(state.workouts);
    $("#breakthroughBlock").hidden = breakthroughs.length === 0;
    const list = $("#breakthroughList");
    list.textContent = "";
    breakthroughs.forEach((badge) => {
      const chip = el("span", "breakthrough-chip");
      chip.appendChild(el("strong", "", badge.exercise));
      chip.appendChild(document.createTextNode("突破"));
      list.appendChild(chip);
    });
  }

  /* ---------------- 渲染：设置 ---------------- */

  function renderSettings() {
    const reminder = state.settings.reminder;
    $("#reminderInput").checked = reminder.on;
    $("#reminderTimeInput").value = reminder.time;
    $("#reminderTimeRow").hidden = !reminder.on;
    syncBundleRow();
  }

  /* ---------------- 每日提醒 ---------------- */

  const FEEDBACK_EMAIL = "lxy730237961@outlook.com";
  const REMINDER_TEXT = "该休息一下了 今天也辛苦了";

  function notificationSupported() {
    return typeof window.Notification === "function";
  }

  async function ensureNotificationPermission() {
    if (!notificationSupported()) {
      return false;
    }
    if (Notification.permission === "granted") {
      return true;
    }
    if (Notification.permission === "denied") {
      return false;
    }
    try {
      const result = await Notification.requestPermission();
      return result === "granted";
    } catch (error) {
      return false;
    }
  }

  function currentClock() {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  }

  function fireReminder() {
    const today = L.todayISO();
    const reminder = state.settings.reminder;
    if (!reminder.on || reminder.last === today) {
      return;
    }
    reminder.last = today;
    persist();
    if (notificationSupported() && Notification.permission === "granted") {
      try {
        new Notification("Sprout", { body: REMINDER_TEXT, tag: "manman-reminder" });
        return;
      } catch (error) {
        /* 退回页面内提醒 */
      }
    }
    showToast(REMINDER_TEXT);
  }

  function checkReminder() {
    if (!state.settings.reminder.on) {
      return;
    }
    if (currentClock() === state.settings.reminder.time) {
      fireReminder();
    }
  }

  async function toggleReminder(event) {
    const on = event.target.checked;
    state.settings.reminder.on = on;
    if (!on) {
      state.settings.reminder.last = "";
    }
    persist();
    renderSettings();
    if (!on) {
      showToast("提醒先关掉了");
      return;
    }
    const granted = await ensureNotificationPermission();
    showToast(granted ? "到点我会来喊你一声" : "系统没有给通知权限 会改成页面里的提醒");
  }

  function saveReminderTime(event) {
    const value = event.target.value;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
      return;
    }
    state.settings.reminder.time = value;
    persist();
    showToast(`明天 ${value} 见`);
  }

  function copyFeedbackEmail() {
    copyText(FEEDBACK_EMAIL).then((ok) => {
      showToast(ok ? "邮箱已复制，感谢你的反馈" : FEEDBACK_EMAIL);
    });
  }

  function clearAllRecords() {
    askConfirm(
      "体重 打卡 练习和任务都会一起清空 这一步不能撤销",
      () => {
        const previous = state.settings;
        const fresh = L.createDefaultState();
        fresh.settings.startWeight = previous.startWeight;
        fresh.settings.goalWeight = previous.goalWeight;
        fresh.settings.showNumbers = previous.showNumbers;
        fresh.settings.reminder = previous.reminder;
        /* 动作库是资产，不算记录，清空时留着 */
        fresh.actions = state.actions.slice();
        state = fresh;
        persist();
        renderAll();
        showToast("记录已经清空");
      },
      { title: "清空所有记录吗", yes: "清空", no: "先留着" }
    );
  }

  /* ---------------- 动作：打卡与体重 ---------------- */

  /* 再点一次同一个状态就取消 回到「还没记」 */
  function setCheckin(kind) {
    if (kind !== "action" && kind !== "rest") {
      return;
    }
    const today = L.todayISO();
    const entry = state.entries[today] || { weight: null, checkIn: null, updatedAt: null };
    const current = entry.checkIn === "action" || entry.checkIn === "rest" ? entry.checkIn : "";
    const next = current === kind ? null : kind;
    entry.checkIn = next;
    entry.updatedAt = new Date().toISOString();
    state.entries[today] = entry;
    // 状态互斥 只有主动请假才顺延 改选其它状态时立刻撤销顺延
    todayRecord().rest = next === "rest";
    persist();
    renderHome();
    renderBody();
    renderReview();
    renderSettings();

    if (next === "action") {
      // 猫会说话 右边也会变绿 不再叠一条 toast
      celebrate();
    } else if (next === "rest") {
      celebrate();
      showToast("请假已生效 连续天数没有断", "rest");
    } else {
      showToast("取消了 今天先不算");
    }
  }

  /* 点一下 Day 卡：今天这套算做完了，再点一下取消；重量想记再去身体页记 */
  function toggleDayDone() {
    const context = currentPlanContext();
    const today = context.today;
    const record = todayRecord(context.day);
    const entry = state.entries[today] || { weight: null, checkIn: null, updatedAt: null };
    const wantDone = !record.done;
    const now = new Date().toISOString();

    record.done = wantDone;
    record.doneAt = wantDone ? now : null;
    if (wantDone) {
      record.rest = false;
      entry.checkIn = "action";
    } else if (entry.checkIn === "action" && !state.workouts.some((item) => item.date === today)) {
      entry.checkIn = null;
    }
    entry.updatedAt = now;
    state.entries[today] = entry;
    persist();
    renderHome();
    renderBody();
    renderReview();
    renderSettings();

    if (wantDone) {
      transientClass($("#homePlanCard"), "is-celebrating", 920);
      celebrate();
      showToast("记下了 今天这套做完了");
    } else {
      showToast("取消了 今天先不算");
    }
  }

  function handleWeight(event) {
    event.preventDefault();
    const input = $("#weightInput");
    const value = Number.parseFloat(input.value);
    if (!Number.isFinite(value) || !L.isValidWeight(value)) {
      showToast("体重记录支持 20–300 kg 之间的小数 慢慢填就好");
      nudge(input);
      return;
    }

    const today = L.todayISO();
    const before = state.entries[today] || { weight: null, checkIn: null };
    state.entries[today] = {
      weight: Math.round(value * 10) / 10,
      checkIn: before.checkIn || null,
      updatedAt: new Date().toISOString()
    };
    persist();
    input.value = "";
    renderHome();
    renderBody();
    renderReview();
    renderSettings();
    celebrate();
    showToast("记下了今天也辛苦了");
  }

  /* ---------------- 动作：健身 ---------------- */

  function handleSetSubmit({ exercise, form, weightInput, block }) {
    const weight = Number.parseFloat(weightInput.value);
    if (!Number.isFinite(weight) || !L.isValidLift(weight) || weight <= 0) {
      showToast("重量填 0.5–500 kg 之间的数字就好");
      nudge(weightInput);
      weightInput.focus();
      return;
    }

    const rounded = Math.round(weight * 10) / 10;
    const context = currentPlanContext();
    const record = todayRecord(context.day);
    const item = L.matchPlanItem(record.day, exercise, state.planDefs) || exercise;

    const previousBest = state.workouts
      .filter((entry) => entry.exercise === item && entry.date !== context.today)
      .reduce((best, entry) => (best === null || entry.weight > best ? entry.weight : best), null);
    const isBreakthrough = previousBest !== null && rounded > previousBest;

    const now = new Date().toISOString();
    let workout = state.workouts.find((entry) => entry.date === context.today && entry.exercise === item);
    if (workout) {
      workout.weight = rounded;
      workout.reps = null;
      workout.createdAt = now;
    } else {
      workout = {
        id: makeId("w"),
        date: context.today,
        exercise: item,
        weight: rounded,
        reps: null,
        note: "",
        createdAt: now
      };
      state.workouts.push(workout);
    }
    const sets = [{ weight: rounded, reps: null, workoutId: workout.id }];
    record.sets[item] = sets;
    persist();

      weightInput.value = "";
      weightInput.blur();
    block.classList.add("is-flash");
    window.setTimeout(() => block.classList.remove("is-flash"), 460);

    const log = $(".ex-log", block);
    if (log) {
      log.textContent = setSummaryText(sets);
      log.hidden = false;
    }
    block.classList.add("is-recorded");
    const spark = $(".ex-spark", block);
    if (spark) {
      renderExerciseSpark(spark, L.getExerciseHistory(state.workouts, item, 6));
    }
    const headWeight = $(".ex-head-weight", block);
    if (headWeight) {
      const latestHistory = L.getExerciseHistory(state.workouts, item, 1);
      const latestLift = latestHistory[latestHistory.length - 1] || null;
      headWeight.textContent = latestLift ? formatWeight(latestLift.weight) : "—";
      headWeight.classList.toggle("is-empty", !latestLift);
    }

    const progress = L.planProgress(record, state.planDefs);
    $("#workoutCount").textContent = `${progress.done} / ${progress.total}`;

    renderHome();
    renderReview();
    renderHeader();
    celebrate();
    if (isBreakthrough) {
      showToast("力量突破了 给你一枚新的徽章");
    } else {
      showToast(`记下了 ${item} ${formatNumber(rounded)}kg`);
    }
  }


  /* ---------------- 动作：编辑计划 ---------------- */

  let editorDay = "A";
  let newDayPending = "";

  function openPlanEditor() {
    editorDay = currentPlanContext().day;
    renderPlanEditor();
    const dialog = $("#planDialog");
    openDialogFrom(dialog, document.activeElement);
  }

  function orderButton(label, title, handler, disabled) {
    const button = el("button", "order-button", label);
    button.type = "button";
    button.title = title;
    button.setAttribute("aria-label", title);
    button.disabled = Boolean(disabled);
    button.addEventListener("click", handler);
    return button;
  }

  function renderPlanEditor() {
    $("#planDialogTitle").textContent = `编辑 Day ${editorDay}`;

    const tabs = $("#editorTabs");
    tabs.textContent = "";
    planDays().forEach((day) => {
      const button = el("button", "editor-tab", `Day ${day}`);
      button.type = "button";
      button.classList.toggle("is-active", day === editorDay);
      button.addEventListener("click", () => {
        savePlanTitle();
        editorDay = day;
        renderPlanEditor();
      });
      tabs.appendChild(button);
    });

    const def = state.planDefs[editorDay];
    $("#planTitleInput").value = def.title;

    const order = $("#planItemList");
    order.textContent = "";
    if (!def.items.length) {
      order.appendChild(el("p", "order-empty", "还没有动作 从下面的动作库挑几个"));
    }
    def.items.forEach((item, index) => {
      const name = L.planItemName(item);
      const row = el("div", "order-row");
      row.dataset.item = name;
      row.appendChild(el("span", "order-name", name));
      row.appendChild(orderButton("↑", "上移", () => movePlanItem(index, -1), index === 0));
      row.appendChild(orderButton("↓", "下移", () => movePlanItem(index, 1), index === def.items.length - 1));
      row.appendChild(orderButton("✕", "移出计划", () => removePlanItem(index)));
      order.appendChild(row);
    });

    const library = $("#planLibrary");
    library.textContent = "";
    const hint = $("#libraryHint");
    if (hint) {
      hint.hidden = false;
    }
    state.actions.forEach((name) => {
      const picked = def.items.some((item) => L.planItemName(item) === name);
      const isCustom = L.DEFAULT_ACTIONS.indexOf(name) < 0;
      const chip = el("button", "library-chip", name);
      chip.type = "button";
      chip.classList.toggle("is-picked", picked);
      chip.classList.toggle("is-custom", isCustom);
      chip.setAttribute("aria-pressed", picked ? "true" : "false");
      chip.dataset.action = "1";
      chip.title = "点一下加入计划 长按可以删掉";
      chip.setAttribute("aria-description", `长按把「${name}」从动作库删掉`);
      bindLibraryChip(chip, name);
      chip.addEventListener("click", () => toggleLibraryItem(name));
      library.appendChild(chip);
    });

    const addChip = el("button", "library-chip library-chip-add", "+ 自定义");
    addChip.type = "button";
    addChip.title = "加一个动作库以外的动作";
    addChip.setAttribute("aria-label", "添加自定义动作");
    addChip.addEventListener("click", openCustomExerciseDialog);
    library.appendChild(addChip);
  }

  function savePlanTitle() {
    const input = $("#planTitleInput");
    if (!input) {
      return;
    }
    const def = state.planDefs[editorDay];
    const value = input.value.replace(/\s+/g, " ").trim().slice(0, 16);
    if (!value) {
      input.value = def.title;
      return;
    }
    if (value === def.title) {
      return;
    }
    def.title = value;
    persist();
    renderBody();
  }

  function movePlanItem(index, delta) {
    const items = state.planDefs[editorDay].items;
    const next = index + delta;
    if (next < 0 || next >= items.length) {
      return;
    }
    const name = items.splice(index, 1)[0];
    items.splice(next, 0, name);
    persist();
    renderPlanEditor();
    renderBody();
  }

  function removePlanItem(index) {
    const def = state.planDefs[editorDay];
    const removed = def.items.splice(index, 1)[0];
    const name = L.planItemName(removed);
    persist();
    renderPlanEditor();
    renderBody();
    if (name) {
      showToast(`${name} 已经挪出计划`);
    }
  }

  /* 动作库勾选：加进计划时只记名字 */
  function toggleLibraryItem(name) {
    const def = state.planDefs[editorDay];
    const index = def.items.findIndex((item) => L.planItemName(item) === name);
    if (index >= 0) {
      def.items.splice(index, 1);
    } else {
      if (def.items.length >= L.MAX_PLAN_ITEMS) {
        showToast(`一个计划最多 ${L.MAX_PLAN_ITEMS} 个动作`);
        return;
      }
      def.items.push({ name });
    }
    persist();
    renderPlanEditor();
    renderBody();
  }

  /* ---------------- 动作：自定义动作 ---------------- */

  let pressTimer = null;
  let pressConsumedAt = 0;

  function libraryKey(name) {
    return String(name || "").replace(/\s+/g, "").toLowerCase();
  }

  /* 动作胶囊：点一下加入计划，按满 560ms（或右键）问要不要从动作库删掉 */
  function bindLibraryChip(chip, name) {
    const stopPress = () => {
      clearTimeout(pressTimer);
      pressTimer = null;
      chip.classList.remove("is-pressing");
    };
    chip.addEventListener("pointerdown", () => {
      stopPress();
      chip.classList.add("is-pressing");
      pressTimer = setTimeout(() => {
        pressTimer = null;
        pressConsumedAt = Date.now();
        chip.classList.remove("is-pressing");
        askRemoveAction(name);
      }, 560);
    });
    ["pointerup", "pointerleave", "pointercancel"].forEach((type) => {
      chip.addEventListener(type, stopPress);
    });
    chip.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      stopPress();
      pressConsumedAt = Date.now();
      askRemoveAction(name);
    });
    chip.addEventListener("click", (event) => {
      if (Date.now() - pressConsumedAt < 800) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    });
  }

  function askRemoveAction(name) {
    const usedBy = planDays().filter((day) =>
      (state.planDefs[day].items || []).some((item) => L.planItemName(item) === name)
    );
    const message = usedBy.length
      ? `「${name}」会从动作库和 Day ${usedBy.join(" / Day ")} 里一起拿掉 已经记下的记录不受影响`
      : `「${name}」会从动作库里拿掉 已经记下的记录不受影响`;
    askConfirm(message, () => {
      state.actions = state.actions.filter((item) => item !== name);
      planDays().forEach((day) => {
        const items = state.planDefs[day].items;
        const index = items.findIndex((item) => L.planItemName(item) === name);
        if (index >= 0) {
          items.splice(index, 1);
        }
      });
      persist();
      renderPlanEditor();
      renderBody();
      renderHome();
      showToast(`「${name}」已经从动作库拿掉了`);
    }, { title: "要把这个动作从动作库彻底删除吗", yes: "删掉", no: "先留着" });
  }

  function openCustomExerciseDialog() {
    const input = $("#customExerciseInput");
    input.value = "";
    const dialog = $("#customExerciseDialog");
    openDialogFrom(dialog, document.activeElement);
    setTimeout(() => input.focus(), 40);
  }

  function submitCustomExercise(event) {
    event.preventDefault();
    const input = $("#customExerciseInput");
    const name = input.value.replace(/\s+/g, " ").trim();
    if (!name) {
      nudge(input);
      showToast("写个动作名字就好");
      return;
    }
    const key = libraryKey(name);
    const known = state.actions.find((item) => libraryKey(item) === key);
    if (known) {
      nudge(input);
      showToast(`动作库里已经有「${known}」了`);
      input.select();
      return;
    }
    if (state.actions.length >= L.MAX_ACTIONS) {
      showToast(`动作库最多 ${L.MAX_ACTIONS} 个动作`);
      return;
    }
    const clean = name.slice(0, 20);
    state.actions.push(clean);
    persist();
    const dialog = $("#customExerciseDialog");
    if (dialog && typeof dialog.close === "function") {
      dialog.close();
    }
    renderPlanEditor();
    renderBody();
    showToast(`「${clean}」加进动作库了 点一下就能用`);
  }

  function makeId(prefix) {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return `${prefix}-${window.crypto.randomUUID().slice(0, 18)}`;
    }
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  }

  /* ---------------- 动作：灵感 ---------------- */

  function handleIdea(event) {
    event.preventDefault();
    const titleInput = $("#ideaTitle");
    const title = titleInput.value.replace(/\s+/g, " ").trim();
    if (!title) {
      showToast("写一句话就好 哪怕只有三个字");
      nudge(titleInput);
      return;
    }
    const sourceRect = titleInput.getBoundingClientRect();
    const today = L.todayISO();
    const now = new Date().toISOString();
    const id = makeId("i");
    const noteInput = $("#ideaNote");
    state.inspirations.unshift({
      id,
      title: title.slice(0, 80),
      note: noteInput ? noteInput.value.trim().slice(0, 400) : "",
      status: "seed",
      date: today,
      createdAt: now,
      updatedAt: now
    });
    persist();
    titleInput.value = "";
    if (noteInput) {
      noteInput.value = "";
    }
    renderIdeas();
    renderHome();
    renderReview();
    renderSettings();
    const target = $$("#ideaList .idea-card").find((card) => card.dataset.ideaId === id);
    flyIdeaToCard(sourceRect, target, title);
    celebrate();
    showToast("种子已经放进瓶子");
  }

  /* ---------------- 设置 ---------------- */

  function openSettings() {
    $("#startWeightInput").value = state.settings.startWeight === null ? "" : String(state.settings.startWeight);
    $("#goalWeightInput").value = state.settings.goalWeight === null ? "" : String(state.settings.goalWeight);
    $("#showNumbersDialogInput").checked = state.settings.showNumbers;
    openDialogFrom($("#settingsDialog"), document.activeElement);
  }

  function saveSettings(event) {
    event.preventDefault();
    const startRaw = $("#startWeightInput").value.trim();
    const goalRaw = $("#goalWeightInput").value.trim();
    const start = startRaw === "" ? null : Number.parseFloat(startRaw);
    const goal = goalRaw === "" ? null : Number.parseFloat(goalRaw);

    if (startRaw !== "" && (!Number.isFinite(start) || !L.isValidWeight(start))) {
      showToast("开始体重要在 20–300 kg 之间 或者留空");
      nudge($("#startWeightInput"));
      return;
    }
    if (goalRaw !== "" && (!Number.isFinite(goal) || !L.isValidWeight(goal))) {
      showToast("目标体重要在 20–300 kg 之间 或者留空");
      nudge($("#goalWeightInput"));
      return;
    }

    state.settings.startWeight = start === null ? null : Math.round(start * 10) / 10;
    state.settings.goalWeight = goal === null ? null : Math.round(goal * 10) / 10;
    state.settings.showNumbers = $("#showNumbersDialogInput").checked;
    persist();
    $("#settingsDialog").close();
    renderAll();
    showToast("设定已保存 随时可以再改");
  }

  function toggleNumbers() {
    state.settings.showNumbers = !state.settings.showNumbers;
    persist();
    renderAll();
    showToast(state.settings.showNumbers ? "数字可以看见了" : "数字藏起来了 只看趋势就好");
  }

  /* ---------------- 导出与导入 ---------------- */

  function dailyStamp() {
    return L.todayISO();
  }

  function download(filename, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  // 装进安卓壳以后没有「下载文件夹」这一说：先写进 App 的缓存目录，
  // 再交给系统分享面板，让用户存到文件、发给自己或传给别人。
  function isNativeShell() {
    const cap = window.Capacitor;
    return Boolean(cap && typeof cap.isNativePlatform === "function" && cap.isNativePlatform());
  }

  async function saveInApp(filename, content) {
    const cap = window.Capacitor;
    const plugins = (cap && cap.Plugins) || {};
    const filesystem = plugins.Filesystem;
    const share = plugins.Share;
    if (!filesystem) {
      return false;
    }
    await filesystem.writeFile({
      path: filename,
      data: content,
      directory: "CACHE",
      encoding: "utf8"
    });
    const { uri } = await filesystem.getUri({ path: filename, directory: "CACHE" });
    if (share) {
      try {
        await share.share({ title: filename, files: [uri], dialogTitle: "保存或分享这份备份" });
      } catch (error) {
        await share.share({ title: filename, url: uri, dialogTitle: "保存或分享这份备份" });
      }
    }
    return true;
  }

  /* ---------------- 网页包热更新 ---------------- */

  // App 里点「导入网页更新」，我改完只发一个小 json，不用再装安装包。
  // 文件写进 App 私有目录，然后用 Capacitor 自带的 WebView 插件把页面切过去，
  // 源地址仍然是 https://localhost，所以 localStorage 里的数据不会丢。
  function webBundlePlugins() {
    const cap = window.Capacitor;
    if (!cap || typeof cap.isNativePlatform !== "function" || !cap.isNativePlatform()) {
      return null;
    }
    const plugins = cap.Plugins || {};
    if (!plugins.WebView || !plugins.Filesystem || !plugins.WebBundle) {
      return null;
    }
    return plugins;
  }

  const REMOTE_UPDATE_URL = "https://lxy123456lxy123.github.io/sprout/latest.json";
  const UPDATE_BUILT_KEY = "sprout.update.built";
  const UPDATE_URL_KEY = "sprout.update.url";

  // 远程更新：App 起来后先拉一个很小的清单，比 builtAt，只有新版本才下载更新包。
  // 走的是同一套 web-bundle 机制，源地址仍然是 https://localhost，数据不会丢。
  function remoteUpdateUrl() {
    try {
      const custom = localStorage.getItem(UPDATE_URL_KEY);
      if (custom && /^https?:\/\//i.test(custom)) {
        return custom;
      }
    } catch (error) {
      // 无痕模式下 localStorage 可能不可用
    }
    return REMOTE_UPDATE_URL;
  }

  function installedBundleBuilt() {
    try {
      return localStorage.getItem(UPDATE_BUILT_KEY) || "";
    } catch (error) {
      return "";
    }
  }

  function rememberBundleBuilt(builtAt) {
    if (!builtAt) {
      return;
    }
    try {
      localStorage.setItem(UPDATE_BUILT_KEY, String(builtAt));
    } catch (error) {
      // 记不住就算了，下次最多多下载一次
    }
  }

  function setUpdateStatus(text) {
    const node = $("#updateStatus");
    if (node) {
      node.textContent = text || "";
    }
  }

  async function applyWebBundle(file) {
    const plugins = webBundlePlugins();
    if (!plugins) {
      showToast("这个功能只在 App 里有用");
      return;
    }
    let payload = null;
    try {
      payload = JSON.parse(await file.text());
    } catch (error) {
      showToast("这个文件不是更新包");
      return;
    }
    if (await applyBundlePayload(payload, { reload: false })) {
      setUpdateStatus("换好了");
      showToast("换好了 关掉重开就生效");
    }
  }

  async function applyBundlePayload(payload, options) {
    const plugins = webBundlePlugins();
    if (!plugins) {
      return false;
    }
    const files = payload && payload.files;
    if (!files || typeof files !== "object" || !files["index.html"]) {
      showToast("更新包里缺了 index.html");
      return false;
    }
    const folder = L.bundleFolderName(payload && payload.builtAt);
    showToast("正在换上新版本 稍等一下");
    try {
      const names = Object.keys(files);
      for (const name of names) {
        if (name.indexOf("/") >= 0 || name.indexOf("\\") >= 0 || name.indexOf("..") >= 0) {
          continue;
        }
        await plugins.Filesystem.writeFile({
          path: folder + "/" + name,
          data: String(files[name]),
          directory: "DATA",
          encoding: "utf8",
          recursive: true
        });
      }
      const check = await plugins.Filesystem.stat({ path: folder + "/index.html", directory: "DATA" });
      if (!check || !(Number(check.size) > 0)) {
        throw new Error("index.html 没写进去");
      }
      const uri = await plugins.Filesystem.getUri({ path: folder, directory: "DATA" });
      const dir = String(uri.uri || "").replace(/^file:\/\//, "").replace(/\/+$/, "");
      if (!dir) {
        throw new Error("拿不到更新目录");
      }
      await plugins.WebBundle.markPending();
      await plugins.WebBundle.persist({ path: dir });
      await plugins.WebView.setServerBasePath({ path: dir });
      rememberBundleBuilt(payload && payload.builtAt);
      if (options && options.reload) {
        showToast("新版本换好了 马上重开");
        setTimeout(() => {
          location.reload();
        }, 900);
      }
      return true;
    } catch (error) {
      console.warn("网页更新失败", error);
      showToast("更新没成功 再试一次");
      return false;
    }
  }

  async function fetchUpdateJSON(url) {
    const response = await fetch(url + (url.indexOf("?") >= 0 ? "&" : "?") + "t=" + Date.now(), {
      cache: "no-store"
    });
    if (!response.ok) {
      throw new Error("HTTP " + response.status);
    }
    return response.json();
  }

  async function checkRemoteUpdate(options) {
    const silent = Boolean(options && options.silent);
    const plugins = webBundlePlugins();
    if (!plugins) {
      if (!silent) {
        showToast("这个功能只在 App 里有用");
      }
      return null;
    }
    const listUrl = remoteUpdateUrl();
    if (!silent) {
      setUpdateStatus("检查中");
    }
    let manifest = null;
    try {
      manifest = await fetchUpdateJSON(listUrl);
    } catch (error) {
      console.warn("检查更新失败", error);
      setUpdateStatus(silent ? "" : "没连上");
      if (!silent) {
        showToast("没连上更新地址 等会儿再试");
      }
      return null;
    }
    if (!manifest || manifest.app !== "sprout-web-bundle" || !manifest.builtAt) {
      setUpdateStatus(silent ? "" : "清单不对");
      if (!silent) {
        showToast("更新地址上放的不是更新清单");
      }
      return null;
    }
    if (!L.isNewerBuild(manifest.builtAt, installedBundleBuilt())) {
      setUpdateStatus("已是最新");
      if (!silent) {
        showToast("已经是最新的了");
      }
      return manifest;
    }
    const bundleUrl = new URL(manifest.bundle || "Sprout-更新包.json", listUrl).href;
    setUpdateStatus("下载新版本");
    let payload = null;
    try {
      payload = await fetchUpdateJSON(bundleUrl);
    } catch (error) {
      console.warn("下载更新包失败", error);
      setUpdateStatus("下载失败");
      if (!silent) {
        showToast("更新包没下下来");
      }
      return null;
    }
    const applied = await applyBundlePayload(payload, { reload: true });
    setUpdateStatus(applied ? "已换上" : "没换成");
    return manifest;
  }

  async function resetWebBundle() {
    const plugins = webBundlePlugins();
    if (!plugins) {
      return;
    }
    try {
      await plugins.WebBundle.clear();
      await plugins.WebView.setServerAssetPath({ path: "public" });
    } catch (error) {
      console.warn("切回内置版本失败", error);
      showToast("没能切回内置版本");
    }
  }

  async function confirmWebBundle() {
    const plugins = webBundlePlugins();
    if (!plugins || !plugins.WebBundle.confirm) {
      return;
    }
    try {
      await plugins.WebBundle.confirm();
    } catch (error) {
      // 老版本插件没有这个方法，忽略就好
    }
    await cleanupOldBundles();
  }

  async function cleanupOldBundles() {
    const plugins = webBundlePlugins();
    if (!plugins || !plugins.Filesystem.readdir) {
      return;
    }
    try {
      const current = await plugins.WebBundle.current();
      const currentDir = String((current && current.path) || "").split("/").filter(Boolean).pop() || "";
      const listing = await plugins.Filesystem.readdir({ path: "", directory: "DATA" });
      const entries = Array.isArray(listing && listing.files) ? listing.files : [];
      for (const entry of entries) {
        const name = typeof entry === "string" ? entry : entry && entry.name;
        if (!name || name === currentDir) {
          continue;
        }
        if (name !== "web-bundle" && name.indexOf("web-bundle-") !== 0) {
          continue;
        }
        try {
          await plugins.Filesystem.rmdir({ path: name, directory: "DATA", recursive: true });
        } catch (error) {
          // 清不掉旧目录不影响使用
        }
      }
    } catch (error) {
      // 读目录失败也不影响使用
    }
  }

  async function syncBundleRow() {
    const row = $("#updateGroup");
    const resetRow = $("#resetBundleButton");
    if (!row) {
      return;
    }
    const plugins = webBundlePlugins();
    if (!plugins) {
      row.hidden = true;
      return;
    }
    row.hidden = false;
    try {
      const current = await plugins.WebBundle.current();
      if (resetRow) {
        resetRow.hidden = !(current && current.path);
      }
    } catch (error) {
      if (resetRow) {
        resetRow.hidden = true;
      }
    }
  }
  async function exportJSON() {
    const payload = {
      app: "manman",
      version: 2,
      exportedAt: new Date().toISOString(),
      data: state
    };
    const name = `Sprout-备份-${dailyStamp()}.json`;
    const text = JSON.stringify(payload, null, 2);
    /* 顺手报一下备份里到底有什么，免得以为「重量也备了」其实没有 */
    const weightDays = L.countWeightDays(state.entries);
    const summary = `体重 ${weightDays} 天 重量记录 ${state.workouts.length} 条 任务 ${state.tasks.length} 条`;
    if (isNativeShell()) {
      try {
        if (await saveInApp(name, text)) {
          showToast(`备份好了 ${summary}`);
          return;
        }
      } catch (error) {
        console.warn("App 里导出失败 改用浏览器下载", error);
      }
    }
    download(name, text, "application/json");
    showToast(`备份好了 ${summary}`);
  }

  function csvCell(value) {
    const text = value === null || value === undefined ? "" : String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }

  async function exportCSV() {
    const rows = [["类型", "日期", "项目", "重量kg", "次数", "状态", "备注"]];
    Object.keys(state.entries).sort().forEach((date) => {
      const entry = state.entries[date];
      if (L.isValidWeight(entry.weight)) {
        rows.push(["体重", date, "体重", formatNumber(entry.weight), "", "已记录", ""]);
      }
      if (entry.checkIn) {
        rows.push(["打卡", date, CHECK_IN_LABELS[entry.checkIn], "", "", "已记录", ""]);
      }
    });
    state.workouts.forEach((item) => {
      rows.push(["力量", item.date, item.exercise, formatNumber(item.weight), item.reps || "", "已记录", item.note || ""]);
    });
    const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
    const name = `Sprout-记录-${dailyStamp()}.csv`;
    const text = `\ufeff${csv}`;
    if (isNativeShell()) {
      try {
        if (await saveInApp(name, text)) {
          return;
        }
      } catch (error) {
        console.warn("App 里导出失败 改用浏览器下载", error);
      }
    }
    download(name, text, "text/csv;charset=utf-8");
    showToast("表格已经导出 可以用 Excel 打开");
  }

  function importBackup(file) {
    if (!file) {
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      showToast("这个文件有点大 看起来不是慢慢的备份");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      let backup;
      try {
        backup = L.normaliseBackup(JSON.parse(String(reader.result)));
      } catch (error) {
        showToast(error.message || "备份文件读不出来 换一个再试试");
        return;
      }
      const counts = {
        days: L.getRecordDates(backup.entries).length,
        workouts: backup.workouts.length,
        tasks: backup.tasks.length
      };
      askConfirm(`备份里有 ${counts.days} 天记录 ${counts.workouts} 条重量记录 ${counts.tasks} 条任务会合并到现在的数据里`, () => {
        state = L.mergeStates(state, backup);
        persist();
        renderAll();
        showToast("备份已经合并进来");
      });
    };
    reader.onerror = () => showToast("读取文件时出了点问题 可以再试一次");
    reader.readAsText(file, "utf-8");
  }

  /* ---------------- 事件绑定 ---------------- */

  function bindPressFeedback() {
    $$("#panel-data .settings-row, .tabs .tab").forEach((node) => {
      if (node.classList.contains("settings-static") || node.classList.contains("settings-subrow")) {
        return;
      }
      const press = () => node.classList.add("is-pressed");
      const release = () => node.classList.remove("is-pressed");
      if (window.PointerEvent) {
        node.addEventListener("pointerdown", press, { passive: true });
        node.addEventListener("pointerup", release);
        node.addEventListener("pointercancel", release);
        node.addEventListener("pointerleave", release);
      } else {
        node.addEventListener("touchstart", press, { passive: true });
        node.addEventListener("touchend", release);
        node.addEventListener("touchcancel", release);
        node.addEventListener("mousedown", press);
        node.addEventListener("mouseup", release);
        node.addEventListener("mouseleave", release);
      }
      node.addEventListener("blur", release);
      node.addEventListener("click", release);
    });
  }

  function bindEvents() {
    $$(".tab").forEach((button) => {
      button.addEventListener("click", () => setTab(button.dataset.tab, { updateHash: true }));
    });

    bindPressFeedback();

    $(".tabs").addEventListener("keydown", (event) => {
      const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
      if (!keys.includes(event.key)) {
        return;
      }
      event.preventDefault();
      const tabs = TABS;
      const index = tabs.indexOf(currentTab);
      let next = index;
      if (event.key === "ArrowRight") {
        next = (index + 1) % tabs.length;
      } else if (event.key === "ArrowLeft") {
        next = (index - 1 + tabs.length) % tabs.length;
      } else if (event.key === "Home") {
        next = 0;
      } else if (event.key === "End") {
        next = tabs.length - 1;
      }
      setTab(tabs[next], { focus: true });
    });

    $$("[data-goto]").forEach((button) => {
      button.addEventListener("click", () => setTab(button.dataset.goto));
    });

    const checkinGroup = $("#checkinOptions");
    if (checkinGroup) {
      checkinGroup.addEventListener("click", (event) => {
        const chip = event.target.closest(".checkin-option");
        if (chip) {
          setCheckin(chip.dataset.checkin);
        }
      });
    }
    const planCard = $("#homePlanCard");
    if (planCard) {
      planCard.addEventListener("click", toggleDayDone);
    }
    const planToggle = $("#homePlanToggle");
    if (planToggle) {
      planToggle.addEventListener("click", () => {
        homePlanOpen = !homePlanOpen;
        syncHomePlanOpen();
      });
    }
    $("#weightForm").addEventListener("submit", handleWeight);

    $("#newDayForm").addEventListener("submit", createPlanDay);
    $("#planEditForm").addEventListener("submit", (event) => {
      event.preventDefault();
      savePlanTitle();
      const dialog = $("#planDialog");
      if (dialog && typeof dialog.close === "function") {
        dialog.close();
      }
      renderBody();
      showToast(`Day ${editorDay} 的计划存好了`);
    });
    $("#planTitleInput").addEventListener("change", savePlanTitle);
    $("#customExerciseForm").addEventListener("submit", submitCustomExercise);

    $("#numbersToggle").addEventListener("click", toggleNumbers);
    $("#showNumbersInput").addEventListener("change", toggleNumbers);
    $("#reminderInput").addEventListener("change", toggleReminder);
    document.addEventListener("change", (event) => {
      const input = event.target;
      if (!input || !input.matches || !input.matches(".settings-switch, [role='switch']")) {
        return;
      }
      input.style.setProperty("--drop-x", input.checked ? "18px" : "0px");
      transientClass(input, "is-toggling", 380);
    });
    $("#reminderTimeInput").addEventListener("change", saveReminderTime);
    $("#feedbackButton").addEventListener("click", copyFeedbackEmail);
    $("#clearAllButton").addEventListener("click", clearAllRecords);

    const webUpdateInput = $("#webUpdateFile");
    if (webUpdateInput) {
      webUpdateInput.addEventListener("change", (event) => {
        const file = event.target.files && event.target.files[0];
        if (file) {
          applyWebBundle(file);
        }
        event.target.value = "";
      });
    }

    const resetBundle = $("#resetBundleButton");
    if (resetBundle) {
      resetBundle.addEventListener("click", () => {
        askConfirm("切回内置版本 现在的数据都还在 只是页面回到安装包里的那一版", resetWebBundle, {
          title: "切回内置版本吗",
          yes: "切回",
          no: "先不用"
        });
      });
    }

    const checkUpdate = $("#checkUpdateButton");
    if (checkUpdate) {
      checkUpdate.addEventListener("click", () => {
        checkRemoteUpdate({ silent: false });
      });
    }
    $("#showNumbersDialogInput").addEventListener("change", (event) => {
      state.settings.showNumbers = event.target.checked;
      persist();
      renderAll();
    });

    $("#openSettings").addEventListener("click", openSettings);
    $("#settingsForm").addEventListener("submit", saveSettings);

    const openReviewButton = $("#openReviewButton");
    if (openReviewButton) {
      openReviewButton.addEventListener("click", () => openReview({ focus: true }));
    }
    const reviewBackButton = $("#reviewBackButton");
    if (reviewBackButton) {
      reviewBackButton.addEventListener("click", () => {
        setTab("data");
        const trigger = $("#openReviewButton");
        if (trigger) {
          trigger.focus();
        }
      });
    }

    let taskPressTimer = null;
    let taskPressCard = null;
    let taskPressStart = null;
    let suppressTaskClick = null;
    const clearTaskPress = () => {
      if (taskPressTimer) {
        clearTimeout(taskPressTimer);
        taskPressTimer = null;
      }
      taskPressCard = null;
    };
    document.addEventListener("pointerdown", (event) => {
      const card = event.target && typeof event.target.closest === "function"
        ? event.target.closest(".task-card[data-task-toggle]")
        : null;
      if (!card || (event.pointerType === "mouse" && event.button !== 0)) {
        return;
      }
      clearTaskPress();
      taskPressCard = card;
      taskPressStart = { x: event.clientX, y: event.clientY };
      taskPressTimer = setTimeout(() => {
        if (!taskPressCard) {
          return;
        }
        const task = state.tasks.find((item) => item.id === card.dataset.taskToggle);
        suppressTaskClick = { card, until: Date.now() + 1200 };
        clearTaskPress();
        const dialog = $("#taskDialog");
        if (task && (!dialog || !dialog.open)) {
          openTaskDialog(task, card);
        }
      }, 550);
    });
    document.addEventListener("pointermove", (event) => {
      if (!taskPressCard || !taskPressStart) {
        return;
      }
      if (Math.abs(event.clientX - taskPressStart.x) > 10 || Math.abs(event.clientY - taskPressStart.y) > 10) {
        clearTaskPress();
      }
    });
    document.addEventListener("pointerup", clearTaskPress);
    document.addEventListener("pointercancel", clearTaskPress);
    document.addEventListener("contextmenu", (event) => {
      const card = event.target && typeof event.target.closest === "function"
        ? event.target.closest(".task-card[data-task-toggle]")
        : null;
      if (!card) {
        return;
      }
      event.preventDefault();
      clearTaskPress();
      const task = state.tasks.find((item) => item.id === card.dataset.taskToggle);
      const dialog = $("#taskDialog");
      if (task && (!dialog || !dialog.open)) {
        openTaskDialog(task, card);
      }
    });
    document.addEventListener("keydown", (event) => {
      if (event.key !== "F2" && !(event.shiftKey && event.key === "Enter")) {
        return;
      }
      const card = event.target && typeof event.target.closest === "function"
        ? event.target.closest(".task-card[data-task-toggle]")
        : null;
      if (!card) {
        return;
      }
      event.preventDefault();
      const task = state.tasks.find((item) => item.id === card.dataset.taskToggle);
      if (task) {
        openTaskDialog(task, card);
      }
    });

    document.addEventListener("click", (event) => {
      const target = event.target;
      if (!target || typeof target.closest !== "function") {
        return;
      }
      const toggle = target.closest("[data-task-toggle]");
      if (toggle) {
        if (suppressTaskClick && suppressTaskClick.card === toggle && Date.now() < suppressTaskClick.until) {
          suppressTaskClick = null;
          event.preventDefault();
          return;
        }
        event.preventDefault();
        toggleTaskDone(toggle.dataset.taskToggle, toggle.dataset.date);
        return;
      }
    });

    const taskForm = $("#taskForm");
    if (taskForm) {
      taskForm.addEventListener("submit", saveTask);
    }
    const starPicker = $("#taskStarPicker");
    if (starPicker) {
      starPicker.addEventListener("click", (event) => {
        const button = event.target.closest("button[data-star]");
        if (!button) {
          return;
        }
        taskDraftStars = Number(button.dataset.star);
        syncTaskDialog();
      });
    }
    const repeatPicker = $("#taskRepeatPicker");
    if (repeatPicker) {
      repeatPicker.addEventListener("click", (event) => {
        const button = event.target.closest("button[data-repeat]");
        if (!button) {
          return;
        }
        taskDraftRepeat = button.dataset.repeat;
        const dateValue = $("#taskDateInput").value;
        const safeDate = L.isISODate(dateValue) ? dateValue : L.todayISO();
        if (taskDraftRepeat === "weekly" && !taskDraftWeekdays.length) {
          taskDraftWeekdays = [L.isoWeekday(safeDate)];
        }
        if (taskDraftRepeat === "monthly") {
          const monthInput = $("#taskMonthDayInput");
          if (monthInput && !monthInput.value) {
            monthInput.value = String(Number(safeDate.slice(8, 10)));
          }
        }
        syncTaskDialog();
      });
    }
    const weekdayPicker = $("#taskWeekdayPicker");
    if (weekdayPicker) {
      weekdayPicker.addEventListener("click", (event) => {
        const button = event.target.closest("button[data-weekday]");
        if (!button) {
          return;
        }
        const value = Number(button.dataset.weekday);
        if (taskDraftWeekdays.includes(value)) {
          if (taskDraftWeekdays.length === 1) {
            showToast("每周至少留一天");
            return;
          }
          taskDraftWeekdays = taskDraftWeekdays.filter((item) => item !== value);
        } else {
          taskDraftWeekdays = taskDraftWeekdays.concat(value);
        }
        syncTaskDialog();
      });
    }
    const taskDateInput = $("#taskDateInput");
    if (taskDateInput) {
      taskDateInput.addEventListener("change", () => {
        const value = taskDateInput.value;
        if (!L.isISODate(value)) {
          return;
        }
        if (taskDraftRepeat === "weekly" && !taskDraftWeekdays.length) {
          taskDraftWeekdays = [L.isoWeekday(value)];
        }
        const monthInput = $("#taskMonthDayInput");
        if (taskDraftRepeat === "monthly" && monthInput && !monthInput.value) {
          monthInput.value = String(Number(value.slice(8, 10)));
        }
        syncTaskDialog();
      });
    }
    const taskDateToday = $("#taskDateToday");
    if (taskDateToday) {
      taskDateToday.addEventListener("click", () => {
        $("#taskDateInput").value = L.todayISO();
        syncTaskDialog();
      });
    }
    const taskDateTomorrow = $("#taskDateTomorrow");
    if (taskDateTomorrow) {
      taskDateTomorrow.addEventListener("click", () => {
        $("#taskDateInput").value = L.shiftDate(L.todayISO(), 1);
        syncTaskDialog();
      });
    }
    const taskDeleteButton = $("#taskDeleteButton");
    if (taskDeleteButton) {
      taskDeleteButton.addEventListener("click", deleteTask);
    }
    const newTaskButton = $("#newTaskButton");
    if (newTaskButton) {
      newTaskButton.addEventListener("click", () => openTaskDialog(null, newTaskButton));
    }
    const homeTasksMore = $("#homeTasksMore");
    if (homeTasksMore) {
      homeTasksMore.addEventListener("click", () => {
        const today = L.todayISO();
        taskSelectedDate = today;
        taskMonthCursor = { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) };
        setTab("tasks");
      });
    }
    const todayButton = $("#taskTodayButton");
    if (todayButton) {
      todayButton.addEventListener("click", () => {
        const today = L.todayISO();
        taskSelectedDate = today;
        taskMonthCursor = { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) };
        renderTasks();
      });
    }
    const prevMonth = $("#taskPrevMonth");
    if (prevMonth) {
      prevMonth.addEventListener("click", () => setTaskMonth(taskMonthCursor.year, taskMonthCursor.month - 1));
    }
    const nextMonth = $("#taskNextMonth");
    if (nextMonth) {
      nextMonth.addEventListener("click", () => setTaskMonth(taskMonthCursor.year, taskMonthCursor.month + 1));
    }
    const calendarGrid = $("#taskCalendarGrid");
    if (calendarGrid) {
      calendarGrid.addEventListener("click", (event) => {
        const day = event.target.closest(".task-day[data-date]");
        if (!day) {
          return;
        }
        taskSelectedDate = day.dataset.date;
        renderTasks();
      });
    }

    $$("[data-close]").forEach((button) => {
      button.addEventListener("click", () => {
        const dialog = document.getElementById(button.dataset.close);
        if (dialog) {
          dialog.close();
        }
      });
    });

    $$(".app-dialog").forEach((dialog) => {
      dialog.addEventListener("click", (event) => {
        if (event.target === dialog) {
          dialog.close();
        }
      });
    });

    $("#confirmYes").addEventListener("click", () => {
      const handler = confirmHandler;
      confirmHandler = null;
      $("#confirmDialog").close();
      if (handler) {
        handler();
      }
    });
    $("#confirmNo").addEventListener("click", () => {
      confirmHandler = null;
      $("#confirmDialog").close();
    });

    $("#exportJSONButton").addEventListener("click", exportJSON);
    $("#exportCSVButton").addEventListener("click", exportCSV);
    $("#footerExport").addEventListener("click", () => {
      setTab("data");
      exportJSON();
    });
    $("#importFile").addEventListener("change", (event) => {
      const file = event.target.files && event.target.files[0];
      importBackup(file);
      event.target.value = "";
    });

    window.addEventListener("hashchange", () => {
      const raw = window.location.hash.replace("#", "");
      if (raw === "review" || raw === "growth") {
        openReview({ updateHash: false });
        return;
      }
      const tab = normaliseTab(raw);
      if (TABS.includes(tab) && (tab !== currentTab || reviewOpen)) {
        setTab(tab, { updateHash: false });
      }
    });
  }

  /* ---------------- 启动 ---------------- */

  function renderAll() {
    renderHeader();
    renderHome();
    renderBody();
    renderTasks();
    renderReview();
    renderSettings();
  }

  function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    // file:// 打开时没有 service worker，只有 http(s) 下才注册
    if (window.location.protocol !== "http:" && window.location.protocol !== "https:") return;
    // 装进安卓壳时页面来自 https://localhost，没有 sw.js 也不需要缓存，
    // 跳过注册，免得旧缓存挡住重新打包后的页面
    if (window.location.hostname === "localhost") return;
    let hadController = Boolean(navigator.serviceWorker.controller);
    let reloading = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController) {
        hadController = true;
        return;
      }
      if (reloading) return;
      reloading = true;
      window.location.reload();
    });
    window.addEventListener("load", () => {
      navigator.serviceWorker
        .register("./sw.js", { updateViaCache: "none" })
        .catch((error) => {
          console.warn("service worker 没有注册成功", error);
        });
    });
  }

  /* ---------------- 键盘：别把底部导航顶飞 ---------------- */
  const KEYBOARD_MIN_SHRINK = 120;
  let viewportBaseline = 0;

  function viewportHeight() {
    const vv = window.visualViewport;
    return vv ? vv.height : window.innerHeight;
  }

  function typingTarget() {
    const active = document.activeElement;
    if (!active) {
      return false;
    }
    return active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.isContentEditable === true;
  }

  function updateKeyboardState() {
    /* 自动检查脚本可以临时把可视高度写成一个小值，模拟键盘弹起 */
    const forced = typeof window.__keyboardTestHeight === "number" ? window.__keyboardTestHeight : null;
    const current = forced === null ? viewportHeight() : forced;
    if (!viewportBaseline) {
      viewportBaseline = current;
    }
    if (forced === null && !typingTarget()) {
      viewportBaseline = Math.max(viewportBaseline, current);
    }
    const shrink = viewportBaseline - current;
    /* 只看可视高度比基线矮了多少：键盘收起时即使输入框还留着焦点（安卓返回键收起键盘
       就是这个状态）也要退出键盘态，否则底部标签栏会一直不见 */
    const open = isMobileLayout() && shrink > KEYBOARD_MIN_SHRINK;
    document.body.classList.toggle("keyboard-open", open);
    document.documentElement.style.setProperty("--keyboard-height", open ? `${Math.max(Math.round(shrink), 0)}px` : "0px");
    /* 安卓 WebView / Chrome 默认只缩「可视视口」而不缩「布局视口」，
       这时 100dvh 不变，外壳会顶到键盘底下去、底下再露出一片白。
       所以手机布局直接把外壳钉在可视视口上（height + offsetTop）。 */
    const vv = window.visualViewport;
    if (isMobileLayout() && vv) {
      /* 键盘弹起/收起的动画里，resize 会在中间帧触发，这时量到的可视高度会偏小；
         采到明显不对的值就先不写，等后面的帧（或定时补测）再写，避免外壳被压成一条 */
      const height = Math.round(vv.height);
      const usable = height >= Math.min(240, Math.round(window.innerHeight * 0.45));
      if (usable) {
        document.documentElement.style.setProperty("--app-height", `${height}px`);
        document.documentElement.style.setProperty("--app-top", `${Math.round(vv.offsetTop)}px`);
      }
    }
    if (!open && isMobileLayout()) {
      /* 键盘收起后别把整页留在滚下去的位置 */
      window.scrollTo(0, 0);
      document.documentElement.scrollTop = 0;
    }
  }

  function keepFieldVisible(field) {
    if (!field) {
      return;
    }
    const scroll = () => {
      const panels = document.querySelector(".panels");
      /* 手机布局里滚动的是 .panels，不是整个文档；
         用 scrollIntoView 会连带把文档也滚一下，键盘弹起时整页会被顶出屏幕 */
      if (isMobileLayout() && panels) {
        const panelsRect = panels.getBoundingClientRect();
        const fieldRect = field.getBoundingClientRect();
        const top = panels.scrollTop + fieldRect.top - panelsRect.top - (panels.clientHeight - fieldRect.height) / 2;
        panels.scrollTo({ top: Math.max(top, 0), behavior: "smooth" });
        return;
      }
      try {
        field.scrollIntoView({ block: "center", behavior: "smooth" });
      } catch (error) {
        field.scrollIntoView();
      }
    };
    window.setTimeout(scroll, 100);
    window.setTimeout(scroll, 320);
  }

  function watchKeyboard() {
    updateKeyboardState();
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", updateKeyboardState);
      window.visualViewport.addEventListener("scroll", updateKeyboardState);
    }
    window.addEventListener("resize", updateKeyboardState);
    window.addEventListener("orientationchange", () => {
      viewportBaseline = 0;
      window.setTimeout(updateKeyboardState, 260);
    });

    document.addEventListener("focusin", (event) => {
      const field = event.target;
      if (!field || !field.matches || !field.matches("input, textarea, select")) {
        return;
      }
      keepFieldVisible(field);
      /* 键盘弹出是动画，量一次不够：多点几次，直到可视高度稳定下来 */
      [80, 160, 260, 400, 600, 900].forEach((delay) => {
        window.setTimeout(updateKeyboardState, delay);
      });
    });

    document.addEventListener("focusout", () => {
      window.setTimeout(() => {
        if (!typingTarget()) {
          viewportBaseline = 0;
        }
        updateKeyboardState();
        window.setTimeout(updateKeyboardState, 140);
        window.setTimeout(updateKeyboardState, 320);
      }, 60);
    });
  }

  function initOpeningGlow() {
    const opening = $("#openingGlow");
    if (!opening) {
      return;
    }
    if (prefersReducedMotion()) {
      opening.remove();
      return;
    }
    opening.addEventListener("animationend", (event) => {
      if (event.target === opening) {
        opening.remove();
      }
    });
    window.setTimeout(() => {
      if (opening.isConnected) {
        opening.remove();
      }
    }, 1200);
  }

  function init() {
    initOpeningGlow();
    bindEvents();
    watchKeyboard();
    const rawInitial = window.location.hash.replace("#", "");
    const initial = normaliseTab(rawInitial);
    setTab(TABS.includes(initial) ? initial : "home", { updateHash: false, scroll: false });
    if (rawInitial === "review" || rawInitial === "growth") {
      openReview({ updateHash: false, scroll: false });
    }
    renderAll();
    renderHeader();
    window.setInterval(checkReminder, 30000);
    confirmWebBundle();
    if (webBundlePlugins()) {
      window.setTimeout(() => {
        checkRemoteUpdate({ silent: true });
      }, 2500);
    }
    registerServiceWorker();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
