const appShell = document.querySelector("#app-shell");
const sidebarToggle = document.querySelector("#sidebar-toggle");
const scorePanel = document.querySelector(".hero-panel");
const scoreValue = document.querySelector("#score-value");
const scorePercent = document.querySelector("#score-percent");
const scoreRing = document.querySelector(".ring-progress");
const ringLength = 351.86;
const viewLinks = document.querySelectorAll("[data-view-link]");
const views = document.querySelectorAll("[data-view]");
const topbarKicker = document.querySelector("#topbar-kicker");
const topbarTitle = document.querySelector("#topbar-title");
const openTaskModalButton = document.querySelector("#open-task-modal");
const closeTaskModalButton = document.querySelector("#close-task-modal");
const cancelTaskModalButton = document.querySelector("#cancel-task-modal");
const taskModal = document.querySelector("#task-modal");
const taskForm = document.querySelector("#task-form");
const timelineList = document.querySelector(".timeline-list");
const quickCompleteButton = document.querySelector(".score-actions .secondary-button");
const postponeButton = document.querySelector(".score-actions .ghost-button");
const notificationButton = document.querySelector(".topbar-actions .icon-button");
const planAddButton = document.querySelector("#plan .secondary-button");
const scoreNote = document.querySelector(".score-note");
const metricValues = document.querySelectorAll(".metric-card strong");

const viewMeta = {
  today: {
    kicker: "6 Mayıs Çarşamba",
    title: "Bugünkü ritmini kur",
  },
  plan: {
    kicker: "Plan",
    title: "Haftalık akışını düzenle",
  },
  streak: {
    kicker: "Streak",
    title: "Zinciri canlı tut",
  },
  reports: {
    kicker: "Raporlar",
    title: "İlerlemeni net gör",
  },
  suggestions: {
    kicker: "Öneriler",
    title: "Bugüne uygun iyi hamleleri seç",
  },
};

function getTasks() {
  return Array.from(document.querySelectorAll(".task-block"));
}

function getTaskPoints(task) {
  return Math.max(0, Number(task.dataset.points || 0));
}

function updateTaskButton(task) {
  const button = task.querySelector(".status-button");
  if (!button) return;

  const isDone = task.classList.contains("is-done");
  button.setAttribute("aria-pressed", String(isDone));
  button.textContent = isDone ? "Tamamlandı" : "İşaretle";
}

function updateCurrentTask() {
  const tasks = getTasks();
  tasks.forEach((task) => task.classList.remove("is-current"));

  const nextTask = tasks.find((task) => !task.classList.contains("is-done"));
  nextTask?.classList.add("is-current");
}

function updateScore() {
  if (!scorePanel || !scoreValue || !scorePercent || !scoreRing) return;

  const tasks = getTasks();
  const totalScore = tasks.reduce((total, task) => total + getTaskPoints(task), 0);
  const completedTasks = tasks.filter((task) => task.classList.contains("is-done"));
  const completedScore = completedTasks.reduce((total, task) => total + getTaskPoints(task), 0);
  const score = totalScore > 0 ? Math.round((completedScore / totalScore) * 100) : 0;

  scoreValue.textContent = String(score);
  scorePercent.textContent = `${score}%`;
  scorePanel.setAttribute("aria-label", `Günlük skor yüzde ${score}`);
  document.querySelector(".score-ring")?.setAttribute("aria-label", `Günlük skor yüzde ${score}`);
  scoreRing.style.strokeDashoffset = String(ringLength - (ringLength * score) / 100);

  if (scoreNote) {
    scoreNote.textContent =
      tasks.length === 0
        ? "Bugün için henüz görev yok."
        : `${completedTasks.length}/${tasks.length} görev tamamlandı, ${completedScore}/${totalScore} puan toplandı.`;
  }

  if (metricValues[1]) {
    metricValues[1].textContent = `${completedScore} XP`;
  }
  if (metricValues[3]) {
    metricValues[3].textContent = score >= 70 ? "Hedef tamam" : `${Math.max(0, 70 - score)} puan kaldı`;
  }

  updateCurrentTask();
}

function toggleTask(task, done) {
  task.classList.toggle("is-done", done);
  updateTaskButton(task);
  updateScore();
}

function parseTaskTime(task) {
  const timeText = task.querySelector("time")?.textContent || "";
  const match = timeText.match(/(\d{2}):(\d{2})\s*-\s*(\d{2}):(\d{2})/);
  if (!match) return null;

  return {
    start: Number(match[1]) * 60 + Number(match[2]),
    end: Number(match[3]) * 60 + Number(match[4]),
  };
}

function formatMinutes(totalMinutes) {
  const normalized = ((totalMinutes % 1440) + 1440) % 1440;
  const hours = String(Math.floor(normalized / 60)).padStart(2, "0");
  const minutes = String(normalized % 60).padStart(2, "0");

  return `${hours}:${minutes}`;
}

function postponeTask(task, minutes = 30) {
  const range = parseTaskTime(task);
  const time = task.querySelector("time");
  if (!range || !time) return false;

  time.textContent = `${formatMinutes(range.start + minutes)} - ${formatMinutes(range.end + minutes)}`;
  return true;
}

function completeNextTask() {
  const nextTask = getTasks().find((task) => !task.classList.contains("is-done"));
  if (!nextTask) {
    window.alert("Tamamlanacak görev kalmadı.");
    return;
  }

  toggleTask(nextTask, true);
}

function postponeNextTask() {
  const nextTask = getTasks().find((task) => !task.classList.contains("is-done"));
  if (!nextTask) {
    window.alert("Ertelenecek görev kalmadı.");
    return;
  }

  if (postponeTask(nextTask)) {
    const title = nextTask.querySelector("h3")?.textContent || "Görev";
    window.alert(`${title} 30 dakika ertelendi.`);
  }
}

function updateProgressBars() {
  document.querySelectorAll(".progress-stack").forEach((stack) => {
    const percentText = stack.querySelector(".progress-label strong")?.textContent || "0";
    const percent = Math.max(0, Math.min(100, Number(percentText.replace(/\D/g, "")) || 0));
    const bar = stack.querySelector(".progress-track span");
    if (bar) bar.style.width = `${percent}%`;
  });
}

function updateCharts() {
  document.querySelectorAll(".week-chart > div").forEach((bar) => {
    const score = Math.max(0, Math.min(100, Number(bar.style.getPropertyValue("--score")) || 0));
    bar.setAttribute("aria-label", `${bar.textContent.trim()} ${score} puan`);
  });
}

function initializeTasks() {
  getTasks().forEach((task) => {
    const isDone = task.querySelector(".status-button")?.getAttribute("aria-pressed") === "true";
    task.classList.toggle("is-done", isDone);
    updateTaskButton(task);
  });
}

document.addEventListener("click", (event) => {
  const button = event.target.closest(".status-button");
  if (!button) return;

  const pressed = button.getAttribute("aria-pressed") === "true";
  const taskBlock = button.closest(".task-block");
  if (!taskBlock) return;

  toggleTask(taskBlock, !pressed);
});

document.querySelectorAll(".segmented-control button").forEach((button) => {
  button.addEventListener("click", () => {
    button.parentElement
      .querySelectorAll("button")
      .forEach((item) => item.classList.remove("is-selected"));
    button.classList.add("is-selected");
  });
});

function setView(viewName) {
  const nextView = viewMeta[viewName] ? viewName : "today";

  views.forEach((view) => {
    view.classList.toggle("is-active", view.dataset.view === nextView);
  });

  viewLinks.forEach((link) => {
    const isActive = link.dataset.viewLink === nextView;
    link.classList.toggle("is-active", isActive);
    if (link.classList.contains("nav-item")) {
      if (isActive) {
        link.setAttribute("aria-current", "page");
      } else {
        link.removeAttribute("aria-current");
      }
    }
  });

  if (topbarKicker && topbarTitle) {
    topbarKicker.textContent = viewMeta[nextView].kicker;
    topbarTitle.textContent = viewMeta[nextView].title;
  }
}

viewLinks.forEach((link) => {
  link.addEventListener("click", (event) => {
    event.preventDefault();
    const viewName = link.dataset.viewLink;
    window.history.replaceState(null, "", `#${viewName}`);
    setView(viewName);
  });
});

function setSidebarCollapsed(collapsed) {
  if (!appShell || !sidebarToggle) return;

  appShell.classList.toggle("is-sidebar-collapsed", collapsed);
  sidebarToggle.setAttribute("aria-expanded", String(!collapsed));
  sidebarToggle.setAttribute("aria-label", collapsed ? "Sidebar aç" : "Sidebar daralt");
  sidebarToggle.innerHTML = collapsed
    ? '<i data-lucide="panel-left-open" aria-hidden="true"></i>'
    : '<i data-lucide="panel-left-close" aria-hidden="true"></i>';

  if (window.lucide) {
    window.lucide.createIcons({ attrs: { "stroke-width": 2 } });
  }
}

sidebarToggle?.addEventListener("click", () => {
  setSidebarCollapsed(!appShell?.classList.contains("is-sidebar-collapsed"));
});

function openTaskModal() {
  if (!taskModal) return;

  taskModal.classList.add("is-open");
  taskModal.setAttribute("aria-hidden", "false");
  document.body.classList.add("has-modal");
  document.querySelector("#task-title")?.focus();
}

function closeTaskModal() {
  if (!taskModal) return;

  taskModal.classList.remove("is-open");
  taskModal.setAttribute("aria-hidden", "true");
  document.body.classList.remove("has-modal");
  openTaskModalButton?.focus();
}

function formatCategory(category) {
  const labels = {
    focus: "Odak",
    work: "İş",
    health: "Sağlık",
    life: "Yaşam",
  };

  return labels[category] || "Odak";
}

function createTaskBlock(formData) {
  const title = String(formData.get("title") || "").trim();
  const start = String(formData.get("start") || "");
  const end = String(formData.get("end") || "");
  const category = String(formData.get("category") || "focus");
  const points = Number(formData.get("points") || 0);
  const repeat = String(formData.get("repeat") || "tek sefer");

  if (!title || !start || !end || !points) return null;

  const taskBlock = document.createElement("article");
  taskBlock.className = "task-block";
  taskBlock.dataset.points = String(points);
  taskBlock.innerHTML = `
    <time>${start} - ${end}</time>
    <div class="task-main">
      <span class="category-dot ${category}"></span>
      <div>
        <h3></h3>
        <p>${formatCategory(category)} · ${points} puan · ${repeat}</p>
      </div>
    </div>
    <button class="status-button" type="button" aria-pressed="false">İşaretle</button>
  `;
  taskBlock.querySelector("h3").textContent = title;

  return taskBlock;
}

openTaskModalButton?.addEventListener("click", openTaskModal);
planAddButton?.addEventListener("click", () => {
  setView("today");
  window.history.replaceState(null, "", "#today");
  openTaskModal();
});
quickCompleteButton?.addEventListener("click", completeNextTask);
postponeButton?.addEventListener("click", postponeNextTask);
notificationButton?.addEventListener("click", () => {
  const nextTask = getTasks().find((task) => !task.classList.contains("is-done"));
  const title = nextTask?.querySelector("h3")?.textContent || "Planlanmış görev yok";
  notificationButton.setAttribute("aria-label", `Sıradaki görev: ${title}`);
  window.alert(`Sıradaki görev: ${title}`);
});
closeTaskModalButton?.addEventListener("click", closeTaskModal);
cancelTaskModalButton?.addEventListener("click", closeTaskModal);

taskModal?.addEventListener("click", (event) => {
  if (event.target === taskModal) {
    closeTaskModal();
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && taskModal?.classList.contains("is-open")) {
    closeTaskModal();
  }
});

taskForm?.addEventListener("submit", (event) => {
  event.preventDefault();

  const taskBlock = createTaskBlock(new FormData(taskForm));
  if (!taskBlock || !timelineList) return;

  timelineList.append(taskBlock);
  taskForm.reset();
  const taskStart = document.querySelector("#task-start");
  const taskEnd = document.querySelector("#task-end");
  const taskPoints = document.querySelector("#task-points");

  if (taskStart) taskStart.value = "14:00";
  if (taskEnd) taskEnd.value = "14:30";
  if (taskPoints) taskPoints.value = "15";

  closeTaskModal();
  setView("today");
  window.history.replaceState(null, "", "#today");
  updateScore();
});

if (window.lucide) {
  window.lucide.createIcons({
    attrs: {
      "stroke-width": 2,
    },
  });
}

setView(window.location.hash.replace("#", "") || "today");
initializeTasks();
updateProgressBars();
updateCharts();
updateScore();
