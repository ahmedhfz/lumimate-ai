"use client";

import { useState } from "react";
import Link from "next/link";
import { CalendarDays, CheckSquare, Search, X } from "lucide-react";
import { dashboardPageResults as pageResults } from "@/lib/navigation";
import { scopeLabel } from "@/lib/task-data";
import { useDashboardTasks } from "@/lib/use-dashboard-data";

export function Topbar() {
  const [query, setQuery] = useState("");
  const { tasks } = useDashboardTasks();
  const normalizedQuery = query.trim().toLocaleLowerCase("tr-TR");

  const filteredPages = normalizedQuery
    ? pageResults.filter((item) =>
        `${item.title} ${item.description}`.toLocaleLowerCase("tr-TR").includes(normalizedQuery),
      )
    : [];
  const filteredTasks = normalizedQuery
    ? tasks
        .filter((task) =>
          `${task.title} ${task.description} ${task.category} ${scopeLabel[task.scope]}`
            .toLocaleLowerCase("tr-TR")
            .includes(normalizedQuery),
        )
        .slice(0, 5)
    : [];
  const hasResults = filteredPages.length > 0 || filteredTasks.length > 0;
  const dateLabel = new Intl.DateTimeFormat("tr-TR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    weekday: "long",
  }).format(new Date());

  return (
    <header className="mb-3 flex min-w-0 flex-col gap-2 sm:mb-4 sm:flex-row sm:items-center lg:justify-end xl:absolute xl:right-0 xl:top-0 xl:z-30 xl:mb-0">
      <div className="relative block w-full sm:min-w-0 sm:flex-1 lg:w-[250px] lg:flex-none xl:w-[320px]">
        <Search size={19} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Ara..."
          className="h-10 w-full rounded-[13px] border border-border bg-[var(--surface-card)] pl-10 pr-10 text-[13px] font-medium text-ink shadow-soft outline-none transition placeholder:text-muted focus:border-primary/50 sm:h-12 sm:rounded-[15px] sm:pl-11 sm:pr-11 sm:text-sm"
        />
        {query ? (
          <button
            type="button"
            onClick={() => setQuery("")}
            aria-label="Aramayı temizle"
            className="group absolute right-0 top-1/2 grid size-11 -translate-y-1/2 place-items-center"
          >
            <span className="grid h-7 w-7 place-items-center rounded-full text-muted transition group-hover:bg-lilac group-hover:text-primary sm:h-8 sm:w-8">
              <X size={17} />
            </span>
          </button>
        ) : null}

        {normalizedQuery ? (
          <div className="absolute left-0 right-0 top-[calc(100%+8px)] z-50 overflow-hidden rounded-[18px] border border-border bg-[var(--surface-card)] shadow-card">
            {hasResults ? (
              <div className="max-h-[360px] overflow-y-auto p-2">
                {filteredTasks.map((task) => (
                  <Link
                    key={task.id}
                    href={`/dashboard/plan?task=${encodeURIComponent(task.id)}&date=${encodeURIComponent(task.dueDate)}`}
                    onClick={() => setQuery("")}
                    className="flex items-center gap-3 rounded-[14px] px-3 py-2.5 transition hover:bg-lilac"
                  >
                    <span className="grid h-9 w-9 place-items-center rounded-full bg-lilac text-primary">
                      <CheckSquare size={18} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-ink">{task.title}</span>
                      <span className="block truncate text-xs font-medium text-muted">
                        {task.startTime} - {task.endTime} • {task.category}
                      </span>
                    </span>
                  </Link>
                ))}

                {filteredPages.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setQuery("")}
                    className="block rounded-[14px] px-3 py-2.5 transition hover:bg-lilac"
                  >
                    <span className="block text-sm font-semibold text-ink">{item.title}</span>
                    <span className="block text-xs font-medium text-muted">{item.description}</span>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="p-4 text-sm font-medium text-muted">Sonuç bulunamadı.</div>
            )}
          </div>
        ) : null}
      </div>
      <div className="inline-flex h-[40px] w-full min-w-0 items-center justify-center gap-1.5 rounded-[13px] border border-border bg-lilac/60 px-2.5 text-[11px] font-semibold text-primary shadow-soft sm:h-12 sm:w-auto sm:shrink-0 sm:justify-start sm:gap-2 sm:rounded-[15px] sm:px-4 sm:text-sm">
        <CalendarDays size={16} className="shrink-0 sm:h-[19px] sm:w-[19px]" />
        <span className="truncate">{dateLabel}</span>
      </div>
    </header>
  );
}
