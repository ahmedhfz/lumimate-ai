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

function updateScore() {
  if (!scorePanel || !scoreValue || !scorePercent || !scoreRing) return;

  const baseScore = Number(scorePanel.dataset.baseScore || 0);
  const completedScore = Array.from(document.querySelectorAll(".task-block.is-done")).reduce(
    (total, task) => total + Number(task.dataset.points || 0),
    0,
  );
  const score = Math.min(100, baseScore + completedScore);

  scoreValue.textContent = String(score);
  scorePercent.textContent = `${score}%`;
  scoreRing.style.strokeDashoffset = String(ringLength - (ringLength * score) / 100);
}

document.addEventListener("click", (event) => {
  const button = event.target.closest(".status-button");
  if (!button) return;

  const pressed = button.getAttribute("aria-pressed") === "true";
  const taskBlock = button.closest(".task-block");
  if (!taskBlock) return;

  button.setAttribute("aria-pressed", String(!pressed));
  button.textContent = pressed ? "İşaretle" : "Tamamlandı";
  taskBlock.classList.toggle("is-done", !pressed);
  updateScore();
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
});

if (window.lucide) {
  window.lucide.createIcons({
    attrs: {
      "stroke-width": 2,
    },
  });
}

setView(window.location.hash.replace("#", "") || "today");
updateScore();
