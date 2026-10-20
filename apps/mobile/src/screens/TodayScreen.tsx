import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useAuth } from "../auth/AuthProvider";
import { getIstanbulDateKey } from "../lib/date";
import {
  createDefaultTaskInput,
  createTask,
  deleteTask,
  fetchTodayTasks,
  type MobileTask,
  type TaskColor,
  type TaskFormInput,
  type TaskPriority,
  setTaskCompletion,
  updateTask,
} from "../services/tasks";

const priorities: readonly TaskPriority[] = ["low", "medium", "high", "urgent"];
const colors: readonly TaskColor[] = ["purple", "blue", "green", "orange", "pink", "slate"];

export function TodayScreen() {
  const { bootstrapError, signOut, user } = useAuth();
  const [todayKey, setTodayKey] = useState(() => getIstanbulDateKey());
  const [tasks, setTasks] = useState<MobileTask[]>([]);
  const [form, setForm] = useState<TaskFormInput>(() => createDefaultTaskInput(todayKey));
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<ScrollView>(null);

  const loadTasks = useCallback(async () => {
    setError(null);
    setLoading(true);

    try {
      const result = await fetchTodayTasks(todayKey);
      if (result.status === "ready") {
        setTasks(result.data);
      } else {
        setTasks([]);
        setError(result.status === "error" ? result.error : result.reason);
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Bugunun gorevleri alinamadi.");
    } finally {
      setLoading(false);
    }
  }, [todayKey]);

  useEffect(() => {
    // Effect uzak sunucu durumunu senkronize eder; state yalnızca async istek tamamlanınca güncellenir.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadTasks();
  }, [loadTasks]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;

      const nextTodayKey = getIstanbulDateKey();
      if (nextTodayKey !== todayKey) {
        setTodayKey(nextTodayKey);
        setEditingTaskId(null);
        setForm(createDefaultTaskInput(nextTodayKey));
        return;
      }

      void loadTasks();
    });

    return () => subscription.remove();
  }, [loadTasks, todayKey]);

  function updateForm(patch: Partial<TaskFormInput>) {
    setForm((current) => ({ ...current, ...patch }));
  }

  function resetForm() {
    setEditingTaskId(null);
    setForm(createDefaultTaskInput(todayKey));
  }

  function startEdit(task: MobileTask) {
    setEditingTaskId(task.id);
    setForm({
      title: task.title,
      description: task.description,
      category: task.category,
      color: task.color,
      priority: task.priority,
      dueDate: task.dueDate,
      startTime: task.startTime,
      endTime: task.endTime,
    });
    // Form listenin üstünde; düzenleme modu görünür olsun.
    scrollRef.current?.scrollTo({ animated: true, y: 0 });
  }

  async function handleSave() {
    if (!form.title.trim()) {
      setError("Gorev basligi gerekli.");
      return;
    }

    setSaving(true);
    setError(null);

    try {
      if (editingTaskId) {
        const result = await updateTask(editingTaskId, form);
        if (!result.ok) throw new Error(result.error);
      } else {
        const result = await createTask(form);
        if (!result.ok) throw new Error(result.error);
      }

      resetForm();
      await loadTasks();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Gorev kaydedilemedi.");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(task: MobileTask) {
    setError(null);

    try {
      const result = await setTaskCompletion(task.id, task.status !== "done");
      if (!result.ok) throw new Error(result.error);
      await loadTasks();
    } catch (toggleError) {
      setError(toggleError instanceof Error ? toggleError.message : "Gorev durumu guncellenemedi.");
    }
  }

  function confirmDelete(task: MobileTask) {
    Alert.alert("Gorevi sil", `"${task.title}" silinsin mi?`, [
      { style: "cancel", text: "Vazgec" },
      {
        style: "destructive",
        text: "Sil",
        onPress: () => {
          void handleDelete(task.id);
        },
      },
    ]);
  }

  async function handleDelete(taskId: string) {
    setError(null);

    try {
      const result = await deleteTask(taskId);
      if (!result.ok) throw new Error(result.error);
      if (editingTaskId === taskId) resetForm();
      await loadTasks();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Gorev silinemedi.");
    }
  }

  // Klavye alanını iOS'ta ScrollView inset'i, Android'de (edge-to-edge) KAV padding'i açar; KAV iOS'ta kapalı, ikisi birlikte çalışmaz.
  return (
    <KeyboardAvoidingView behavior="padding" enabled={Platform.OS === "android"} style={styles.screen}>
      <ScrollView
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={styles.container}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        ref={scrollRef}
      >
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.eyebrow}>Bugun</Text>
            <Text style={styles.title}>{todayKey}</Text>
            <Text ellipsizeMode="middle" numberOfLines={1} style={styles.subtitle}>
              {user?.email ?? "Oturum acik"}
            </Text>
          </View>
          <Pressable accessibilityRole="button" onPress={() => void signOut()} style={styles.secondaryButton}>
            <Text style={styles.secondaryButtonText}>Cikis</Text>
          </Pressable>
        </View>

        {bootstrapError ? <Text style={styles.error}>{bootstrapError}</Text> : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}

        <View style={styles.form}>
          <Text style={styles.sectionTitle}>{editingTaskId ? "Gorevi duzenle" : "Yeni gorev"}</Text>
          <TextInput
            editable={!saving}
            onChangeText={(title) => updateForm({ title })}
            placeholder="Baslik"
            style={styles.input}
            value={form.title}
          />
          <TextInput
            editable={!saving}
            multiline
            onChangeText={(description) => updateForm({ description })}
            placeholder="Aciklama"
            style={[styles.input, styles.multilineInput]}
            value={form.description}
          />
          <View style={styles.row}>
            <TextInput
              editable={!saving}
              onChangeText={(category) => updateForm({ category })}
              placeholder="Kategori"
              style={[styles.input, styles.rowInput]}
              value={form.category}
            />
            <TextInput
              editable={!saving}
              onChangeText={(startTime) => updateForm({ startTime })}
              placeholder="09:00"
              style={[styles.input, styles.timeInput]}
              value={form.startTime}
            />
            <TextInput
              editable={!saving}
              onChangeText={(endTime) => updateForm({ endTime })}
              placeholder="10:00"
              style={[styles.input, styles.timeInput]}
              value={form.endTime}
            />
          </View>

          <OptionRow
            disabled={saving}
            label="Oncelik"
            options={priorities}
            selected={form.priority}
            onSelect={(priority) => updateForm({ priority })}
          />
          <OptionRow
            disabled={saving}
            label="Renk"
            options={colors}
            selected={form.color}
            onSelect={(color) => updateForm({ color })}
          />

          <View style={styles.actions}>
            {editingTaskId ? (
              <Pressable accessibilityRole="button" disabled={saving} onPress={resetForm} style={styles.secondaryButton}>
                <Text style={styles.secondaryButtonText}>Vazgec</Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              disabled={saving}
              onPress={handleSave}
              style={[styles.primaryButton, saving && styles.disabledButton]}
            >
              {saving ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.primaryButtonText}>{editingTaskId ? "Guncelle" : "Ekle"}</Text>
              )}
            </Pressable>
          </View>
        </View>

        <View style={styles.listHeader}>
          <Text style={styles.sectionTitle}>Gorevler</Text>
          <Pressable accessibilityRole="button" onPress={() => void loadTasks()} style={styles.secondaryButton}>
            <Text style={styles.secondaryButtonText}>Yenile</Text>
          </Pressable>
        </View>

        {loading ? <ActivityIndicator color="#111827" /> : null}
        {!loading && tasks.length === 0 ? <Text style={styles.empty}>Bugun icin gorev yok.</Text> : null}
        {tasks.map((task) => (
          <TaskItem
            key={task.id}
            task={task}
            onDelete={() => confirmDelete(task)}
            onEdit={() => startEdit(task)}
            onToggle={() => void handleToggle(task)}
          />
        ))}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

type OptionRowProps<T extends string> = {
  disabled: boolean;
  label: string;
  options: readonly T[];
  selected: T;
  onSelect: (value: T) => void;
};

function OptionRow<T extends string>({ disabled, label, options, selected, onSelect }: OptionRowProps<T>) {
  return (
    <View style={styles.optionBlock}>
      <Text style={styles.optionLabel}>{label}</Text>
      <View style={styles.options}>
        {options.map((option) => (
          <Pressable
            key={option}
            accessibilityRole="button"
            accessibilityState={{ selected: selected === option }}
            disabled={disabled}
            onPress={() => onSelect(option)}
            style={[styles.optionButton, selected === option && styles.activeOptionButton]}
          >
            <Text style={[styles.optionButtonText, selected === option && styles.activeOptionButtonText]}>{option}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

type TaskItemProps = {
  task: MobileTask;
  onDelete: () => void;
  onEdit: () => void;
  onToggle: () => void;
};

function TaskItem({ task, onDelete, onEdit, onToggle }: TaskItemProps) {
  const done = task.status === "done";

  return (
    <View style={styles.taskItem}>
      <View style={styles.taskTopRow}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: done }}
          onPress={onToggle}
          style={styles.checkboxHit}
        >
          <View style={styles.checkbox}>
            <Text style={styles.checkboxText}>{done ? "x" : ""}</Text>
          </View>
        </Pressable>
        <View style={styles.taskContent}>
          <Text style={[styles.taskTitle, done && styles.doneTaskTitle]}>{task.title}</Text>
          <Text style={styles.taskMeta}>
            {task.startTime}-{task.endTime} / {task.category} / {task.priority} / {task.xpReward} XP
          </Text>
          {task.description ? <Text style={styles.taskDescription}>{task.description}</Text> : null}
        </View>
      </View>
      <View style={styles.taskActions}>
        <Pressable accessibilityRole="button" onPress={onEdit} style={styles.secondaryButton}>
          <Text style={styles.secondaryButtonText}>Duzenle</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={onDelete} style={styles.dangerButton}>
          <Text style={styles.dangerButtonText}>Sil</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  actions: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    justifyContent: "flex-end",
  },
  activeOptionButton: {
    backgroundColor: "#111827",
    borderColor: "#111827",
  },
  activeOptionButtonText: {
    color: "#FFFFFF",
  },
  checkbox: {
    alignItems: "center",
    borderColor: "#111827",
    borderRadius: 6,
    borderWidth: 1,
    height: 26,
    justifyContent: "center",
    width: 26,
  },
  // 44pt dokunma kutusu; negatif margin 26pt görsel kutunun yerleşimini korur.
  checkboxHit: {
    alignItems: "center",
    height: 44,
    justifyContent: "center",
    margin: -9,
    width: 44,
  },
  checkboxText: {
    color: "#111827",
    fontSize: 16,
    fontWeight: "800",
  },
  container: {
    alignSelf: "center",
    gap: 18,
    maxWidth: 720,
    padding: 20,
    width: "100%",
  },
  dangerButton: {
    alignItems: "center",
    borderColor: "#FCA5A5",
    borderRadius: 8,
    borderWidth: 1,
    justifyContent: "center",
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  dangerButtonText: {
    color: "#B91C1C",
    fontSize: 13,
    fontWeight: "700",
  },
  disabledButton: {
    opacity: 0.6,
  },
  doneTaskTitle: {
    color: "#6B7280",
    textDecorationLine: "line-through",
  },
  empty: {
    color: "#6B7280",
    fontSize: 15,
  },
  error: {
    color: "#B91C1C",
    fontSize: 13,
    lineHeight: 19,
  },
  eyebrow: {
    color: "#6B7280",
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
  },
  form: {
    borderColor: "#E5E7EB",
    borderRadius: 8,
    borderWidth: 1,
    gap: 12,
    padding: 14,
  },
  header: {
    alignItems: "flex-start",
    flexDirection: "row",
    gap: 12,
    justifyContent: "space-between",
  },
  headerText: {
    flex: 1,
  },
  input: {
    borderColor: "#D1D5DB",
    borderRadius: 8,
    borderWidth: 1,
    color: "#111827",
    fontSize: 15,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  listHeader: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
  },
  multilineInput: {
    minHeight: 72,
    textAlignVertical: "top",
  },
  optionBlock: {
    gap: 8,
  },
  optionButton: {
    alignItems: "center",
    borderColor: "#D1D5DB",
    borderRadius: 8,
    borderWidth: 1,
    justifyContent: "center",
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  optionButtonText: {
    color: "#374151",
    fontSize: 12,
    fontWeight: "700",
  },
  optionLabel: {
    color: "#374151",
    fontSize: 13,
    fontWeight: "700",
  },
  options: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  primaryButton: {
    alignItems: "center",
    backgroundColor: "#111827",
    borderRadius: 8,
    minHeight: 48,
    justifyContent: "center",
    minWidth: 104,
    paddingHorizontal: 14,
  },
  primaryButtonText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "700",
  },
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  rowInput: {
    flexBasis: "100%",
  },
  screen: {
    flex: 1,
  },
  secondaryButton: {
    alignItems: "center",
    borderColor: "#D1D5DB",
    borderRadius: 8,
    borderWidth: 1,
    justifyContent: "center",
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  secondaryButtonText: {
    color: "#374151",
    fontSize: 13,
    fontWeight: "700",
  },
  sectionTitle: {
    color: "#111827",
    fontSize: 17,
    fontWeight: "800",
  },
  subtitle: {
    color: "#4B5563",
    fontSize: 13,
  },
  taskActions: {
    flexDirection: "row",
    gap: 8,
    justifyContent: "flex-end",
  },
  taskContent: {
    flex: 1,
    gap: 4,
  },
  taskDescription: {
    color: "#4B5563",
    fontSize: 13,
    lineHeight: 19,
  },
  taskItem: {
    borderColor: "#E5E7EB",
    borderRadius: 8,
    borderWidth: 1,
    gap: 12,
    padding: 14,
  },
  taskMeta: {
    color: "#6B7280",
    fontSize: 12,
  },
  taskTitle: {
    color: "#111827",
    fontSize: 16,
    fontWeight: "800",
  },
  taskTopRow: {
    flexDirection: "row",
    gap: 10,
  },
  timeInput: {
    flex: 1,
  },
  title: {
    color: "#111827",
    fontSize: 26,
    fontWeight: "800",
  },
});
