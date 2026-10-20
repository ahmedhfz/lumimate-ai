"use client";

import { useState } from "react";
import { AppTask, TaskFormValues, getTodayDateKey } from "@/lib/task-data";
import { selectTaskById, selectTasksForDate } from "@/lib/features/tasks/selectors";
import { useDashboardDefaultTaskRange, useDashboardTasks } from "@/lib/use-dashboard-data";
import { DayFlowBoard } from "@/components/dashboard/day-flow/DayFlowBoard";
import { TaskFormModal } from "@/components/tasks/TaskFormModal";
import { TaskUndoToast } from "@/components/tasks/TaskUndoToast";

export default function DayFlowPage() {
  const todayKey = getTodayDateKey();
  const { tasks, loading, saveTask, toggleTask, deletedTask, undoDeleteTask, dismissDeletedTask } = useDashboardTasks();
  useDashboardDefaultTaskRange();
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const todayTasks = selectTasksForDate(tasks, todayKey);
  const editingTask = selectTaskById(tasks, editingTaskId);

  const openCreateModal = () => {
    setEditingTaskId(null);
    setModalOpen(true);
  };

  const openEditModal = (task: AppTask) => {
    setEditingTaskId(task.id);
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    setEditingTaskId(null);
  };

  const handleSaveTask = async (values: TaskFormValues) => {
    const result = await saveTask(values, editingTask?.id);
    if (!result.ok) throw new Error(result.error);
    closeModal();
  };

  return (
    <main className="space-y-5 xl:pt-16">
      <DayFlowBoard
        dateKey={todayKey}
        tasks={todayTasks}
        loading={loading}
        onCreateTask={openCreateModal}
        onEditTask={openEditModal}
        onToggleTask={toggleTask}
      />

      <TaskFormModal
        open={modalOpen}
        mode={editingTask ? "edit" : "create"}
        task={editingTask}
        defaultDate={todayKey}
        onClose={closeModal}
        onSubmit={handleSaveTask}
      />
      <TaskUndoToast task={deletedTask} onUndo={undoDeleteTask} onDismiss={dismissDeletedTask} />
    </main>
  );
}
