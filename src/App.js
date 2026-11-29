import { useState, useEffect, useMemo, useRef } from 'react';
import './App.css';

const API = "http://localhost:8080/tasks";

const PRIORITY_OPTIONS = ["HIGH", "MEDIUM", "LOW"];
const PRIORITY_EMOJI = { HIGH: "🔴", MEDIUM: "🟡", LOW: "🟢" };
const FILTER_OPTIONS = ["All", "Active", "Completed", "Overdue", "Pinned"];
const SORT_OPTIONS = [
  { value: "pinned", label: "📌 Pinned first" },
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "deadline", label: "Deadline (soonest)" },
  { value: "priority", label: "Priority (highest)" },
  { value: "alpha", label: "A → Z" },
];
const PRIORITY_WEIGHT = { HIGH: 0, MEDIUM: 1, LOW: 2 };

function parseSubtasks(jsonStr) {
  try {
    const parsed = JSON.parse(jsonStr || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function App() {
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem("tm_dark_mode") === "true");

  // Notifications / Toast
  const [notification, setNotification] = useState(null);

  // Add-task form
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [deadline, setDeadline] = useState("");
  const [priority, setPriority] = useState("MEDIUM");
  const [category, setCategory] = useState("");

  // Edit form
  const [editingTask, setEditingTask] = useState(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editDeadline, setEditDeadline] = useState("");
  const [editPriority, setEditPriority] = useState("MEDIUM");
  const [editCategory, setEditCategory] = useState("");

  // Subtask creation state per task: { [taskId]: "current input" }
  const [newSubtaskInputs, setNewSubtaskInputs] = useState({});

  // Filter, category filter, sort, search
  const [filter, setFilter] = useState("All");
  const [selectedCategory, setSelectedCategory] = useState("ALL");
  const [sortBy, setSortBy] = useState("pinned");
  const [searchQuery, setSearchQuery] = useState("");

  // Batch Selection
  const [selectedTaskIds, setSelectedTaskIds] = useState(new Set());

  // Confirmation dialog
  const [confirmDelete, setConfirmDelete] = useState(null);

  // Hidden file input ref for JSON import
  const fileInputRef = useRef(null);

  // ─── Theme toggle ───
  useEffect(() => {
    localStorage.setItem("tm_dark_mode", darkMode);
    if (darkMode) {
      document.body.classList.add("dark-mode");
    } else {
      document.body.classList.remove("dark-mode");
    }
  }, [darkMode]);

  const showToast = (message, type = "success") => {
    setNotification({ message, type });
    setTimeout(() => {
      setNotification(prev => (prev?.message === message ? null : prev));
    }, 4000);
  };

  // ─── Fetch ───
  useEffect(() => {
    fetch(API)
      .then(r => r.json())
      .then(data => {
        setTasks(Array.isArray(data) ? data : []);
        setLoading(false);
      })
      .catch(err => {
        console.error("Error fetching tasks:", err);
        showToast("Backend connection failed. Make sure Spring Boot is running.", "error");
        setLoading(false);
      });
  }, []);

  // ─── Helpers ───
  const isOverdue = (task) => {
    if (!task.deadline || task.completed) return false;
    return new Date(task.deadline) < new Date(new Date().toDateString());
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return null;
    const d = new Date(dateStr + "T00:00:00");
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };

  const daysUntil = (dateStr) => {
    if (!dateStr) return null;
    const diff = Math.ceil((new Date(dateStr) - new Date(new Date().toDateString())) / 86400000);
    if (diff < 0) return `${Math.abs(diff)}d overdue`;
    if (diff === 0) return "Due today";
    if (diff === 1) return "Due tomorrow";
    return `${diff}d left`;
  };

  const categories = useMemo(() => {
    const cats = new Set(tasks.map(t => t.category).filter(Boolean));
    return [...cats].sort();
  }, [tasks]);

  // ─── Filtered + Sorted Tasks ───
  const displayedTasks = useMemo(() => {
    let result = [...tasks];

    // Search query
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(t =>
        (t.title && t.title.toLowerCase().includes(q)) ||
        (t.description && t.description.toLowerCase().includes(q)) ||
        (t.category && t.category.toLowerCase().includes(q))
      );
    }

    // Category filter
    if (selectedCategory !== "ALL") {
      result = result.filter(t => t.category === selectedCategory);
    }

    // Status Filter
    if (filter === "Active") result = result.filter(t => !t.completed);
    else if (filter === "Completed") result = result.filter(t => t.completed);
    else if (filter === "Overdue") result = result.filter(t => isOverdue(t));
    else if (filter === "Pinned") result = result.filter(t => t.pinned);

    // Sort
    result.sort((a, b) => {
      // Pinned tasks stay at top unless explicitly sorted another way
      if (sortBy === "pinned") {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return (b.id || 0) - (a.id || 0);
      }
      switch (sortBy) {
        case "oldest": return (a.id || 0) - (b.id || 0);
        case "newest": return (b.id || 0) - (a.id || 0);
        case "deadline":
          if (!a.deadline && !b.deadline) return 0;
          if (!a.deadline) return 1;
          if (!b.deadline) return -1;
          return new Date(a.deadline) - new Date(b.deadline);
        case "priority":
          return (PRIORITY_WEIGHT[a.priority] ?? 1) - (PRIORITY_WEIGHT[b.priority] ?? 1);
        case "alpha":
          return (a.title || "").localeCompare(b.title || "");
        default: return 0;
      }
    });

    return result;
}, [tasks, searchQuery, selectedCategory, filter, sortBy]);

// ─── Stats ───
const completedCount = tasks.filter(t => t.completed).length;
const overdueCount = tasks.filter(t => isOverdue(t)).length;
const progress = tasks.length > 0 ? Math.round((completedCount / tasks.length) * 100) : 0;

// ─── Export / Import ───
const handleExportJSON = () => {
  if (tasks.length === 0) {
    showToast("No tasks to export!", "error");
    return;
  }
  const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(tasks, null, 2));
  const downloadAnchor = document.createElement("a");
  downloadAnchor.setAttribute("href", dataStr);
  downloadAnchor.setAttribute("download", `tasks_backup_${new Date().toISOString().slice(0, 10)}.json`);
  document.body.appendChild(downloadAnchor);
  downloadAnchor.click();
  downloadAnchor.remove();
  showToast("Tasks exported successfully!");
};

  const handleImportJSON = (e) => {
    const file = e.target.files[0];
    if (!file) return;

        const reader = new FileReader();
        reader.onload = async (event) => {
          try {
            const imported = JSON.parse(event.target.result);
            if (!Array.isArray(imported)) throw new Error("JSON file must be an array of tasks.");

                let count = 0;
                for (const item of imported) {
                  if (!item.title) continue;
                  const taskToSave = {
                    title: item.title,
                    description: item.description || "",
                    completed: Boolean(item.completed),
                    deadline: item.deadline || null,
                    priority: item.priority || "MEDIUM",
                    category: item.category || null,
                    pinned: Boolean(item.pinned),
                    subtasksJson: item.subtasksJson || "[]"
                  };
                  const res = await fetch(API, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(taskToSave)
                  });
                  if (res.ok) {
                    const saved = await res.json();
                    setTasks(prev => [...prev, saved]);
                    count++;
                  }
                }
                showToast(`Successfully imported ${count} tasks!`);
              } catch (err) {
                console.error("Import error:", err);
                showToast("Invalid JSON file format.", "error");
              }
              e.target.value = null;
            };
            reader.readAsText(file);
          };

          // ─── Batch Actions ───
          const toggleSelectTask = (id) => {
            setSelectedTaskIds(prev => {
              const next = new Set(prev);
              if (next.has(id)) next.delete(id);
              else next.add(id);
              return next;
            });
          };

          const handleSelectAll = () => {
            if (selectedTaskIds.size === displayedTasks.length) {
              setSelectedTaskIds(new Set());
            } else {
              setSelectedTaskIds(new Set(displayedTasks.map(t => t.id)));
            }
          };

  const handleBatchComplete = () => {
              const ids = Array.from(selectedTaskIds);
              if (ids.length === 0) return;

              fetch(`${API}/batch/complete`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(ids)
              })
                .then(() => {
                  setTasks(prev => prev.map(t => ids.includes(t.id) ? { ...t, completed: true } : t));
                  setSelectedTaskIds(new Set());
                  showToast(`Marked ${ids.length} tasks as complete!`);
                })
                .catch(() => showToast("Batch complete failed", "error"));
            };

            const handleBatchDelete = () => {
              const ids = Array.from(selectedTaskIds);
              if (ids.length === 0) return;

              fetch(`${API}/batch/delete`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(ids)
              })
      .then(() => {
                    setTasks(prev => prev.filter(t => !ids.includes(t.id)));
                    setSelectedTaskIds(new Set());
                    showToast(`Deleted ${ids.length} tasks!`);
                  })
                .catch(() => showToast("Batch delete failed", "error"));
            };

            // ─── Pinning ───
            const handleTogglePin = (task) => {
              fetch(`${API}/${task.id}/pin`, { method: "PATCH" })
                .then(r => r.json())
                .then(saved => {
                  setTasks(prev => prev.map(t => t.id === saved.id ? saved : t));
                  showToast(saved.pinned ? "Task pinned to top 📌" : "Task unpinned");
                })
                .catch(() => showToast("Failed to toggle pin", "error"));
            };

            // ─── Subtasks Management ───
            const handleAddSubtask = (task, e) => {
              e.preventDefault();
              const subtaskTitle = (newSubtaskInputs[task.id] || "").trim();
              if (!subtaskTitle) return;

              const currentSubtasks = parseSubtasks(task.subtasksJson);
              const updatedSubtasks = [
                ...currentSubtasks,
                { id: Date.now(), title: subtaskTitle, completed: false }
              ];

              const updatedTask = {
                ...task,
                subtasksJson: JSON.stringify(updatedSubtasks)
              };

              fetch(`${API}/${task.id}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(updatedTask)
              })
      .then(r => r.json())
              .then(saved => {
                setTasks(prev => prev.map(t => t.id === saved.id ? saved : t));
                setNewSubtaskInputs(prev => ({ ...prev, [task.id]: "" }));
              })
              .catch(() => showToast("Failed to add subtask", "error"));
          };

  const handleToggleSubtask = (task, subtaskId) => {
    const currentSubtasks = parseSubtasks(task.subtasksJson);
    const updatedSubtasks = currentSubtasks.map(st =>
      st.id === subtaskId ? { ...st, completed: !st.completed } : st
    );

    // If all subtasks are complete, optionally prompt or sync
    const updatedTask = {
        ...task,
        subtasksJson: JSON.stringify(updatedSubtasks)
      };

      fetch(`${API} / ${ task.id }`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(updatedTask)
    })
      .then(r => r.json())
      .then(saved => setTasks(prev => prev.map(t => t.id === saved.id ? saved : t)))
      .catch(() => showToast("Failed to update subtask", "error"));
  };

  const handleDeleteSubtask = (task, subtaskId) => {
    const currentSubtasks = parseSubtasks(task.subtasksJson);
    const updatedSubtasks = currentSubtasks.filter(st => st.id !== subtaskId);

    const updatedTask = {
      ...task,
      subtasksJson: JSON.stringify(updatedSubtasks)
    };

    fetch(`${ API }/${task.id}`, {
    method: "PUT",
      headers: { "Content-Type": "application/json" },
    body: JSON.stringify(updatedTask)
  })
      .then(r => r.json())
      .then(saved => setTasks(prev => prev.map(t => t.id === saved.id ? saved : t)))
      .catch(() => showToast("Failed to delete subtask", "error"));
  };

// ─── Duplicate Task ───
const handleDuplicateTask = (task) => {
  const copy = {
    title: `${task.title} (Copy)`,
    description: task.description || "",
    completed: false,
    deadline: task.deadline || null,
    priority: task.priority || "MEDIUM",
    category: task.category || null,
    pinned: false,
    subtasksJson: task.subtasksJson || "[]"
  };

  fetch(API, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(copy)
  })
      .then(r => {
  if (!r.ok) throw new Error("Server rejected task");
  return r.json();
})
  .then(saved => {
    setTasks(prev => [...prev, saved]);
    showToast("Task duplicated!");
  })
  .catch(err => {
    console.error(err);
    showToast("Failed to duplicate task.", "error");
  });
  };

      // ─── CRUD ───
      const handleAddTask = (e) => {
        e.preventDefault();
        if (!title.trim()) {
          showToast("Title cannot be empty!", "error");
          return;
        }

        const newTask = {
          title,
          description,
          completed: false,
          deadline: deadline || null,
          priority,
          category: category || null,
          pinned: false,
          subtasksJson: "[]"
        };

        fetch(API, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(newTask)
        })
      .then(async r => {
            const data = await r.json();
            if (!r.ok) {
              const errorMsg = data.title || data.error || "Failed to create task";
              throw new Error(errorMsg);
            }
            return data;
          })
    .then(saved => {
      setTasks(prev => [...prev, saved]);
      setTitle("");
      setDescription("");
      setDeadline("");
      setPriority("MEDIUM");
      setCategory("");
      showToast("Task added successfully!");
    })
    .catch(err => {
      showToast(err.message, "error");
    });
};

  const handleDeleteTask = (id) => {
    fetch(`${API}/${id}`, { method: "DELETE" })
      .then(r => {
    if (!r.ok) throw new Error("Delete failed");
    setTasks(prev => prev.filter(t => t.id !== id));
    setSelectedTaskIds(prev => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    setConfirmDelete(null);
    showToast("Task deleted.");
  })
      .catch (err => {
  console.error("Error deleting task:", err);
  showToast("Failed to delete task.", "error");
});
  };

  const handleClearCompleted = () => {
    fetch(`${API}/completed`, { method: "DELETE" })
      .then(r => {
        if (!r.ok) throw new Error("Batch delete failed");
        setTasks(prev => prev.filter(t => !t.completed));
        showToast("Cleared all completed tasks.");
      })
      .catch(err => {
        console.error("Error clearing completed:", err);
        showToast("Failed to clear completed tasks.", "error");
      });
  };

  const handleToggleComplete = (task) => {
    const updated = { ...task, completed: !task.completed };
    fetch(`${API}/${task.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(updated)
    })
      .then(r => r.json())
      .then(saved => {
    setTasks(prev => prev.map(t => t.id === saved.id ? saved : t));
    if (updated.completed) {
      showToast("Task marked as completed! 🎉");
    }
  })
      .catch (err => {
  console.error("Error updating task:", err);
  showToast("Failed to update status.", "error");
});
  };

const startEditing = (task) => {
  setEditingTask(task.id);
  setEditTitle(task.title);
  setEditDescription(task.description || "");
  setEditDeadline(task.deadline || "");
  setEditPriority(task.priority || "MEDIUM");
  setEditCategory(task.category || "");
};

  const handleSaveEdit = (task) => {
    if (!editTitle.trim()) {
      showToast("Title cannot be empty!", "error");
      return;
    }

    const updated = {
      ...task,
      title: editTitle,
      description: editDescription,
      deadline: editDeadline || null,
      priority: editPriority,
      category: editCategory || null
    };

        fetch(`${API}/${task.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(updated)
        })
      .then(async r => {
            const data = await r.json();
            if (!r.ok) {
              const errorMsg = data.title || data.error || "Failed to save update";
              throw new Error(errorMsg);
            }
            return data;
          })
      .then(saved => {
        setTasks(prev => prev.map(t => t.id === saved.id ? saved : t));
        setEditingTask(null);
        showToast("Task updated successfully!");
      })
      .catch(err => {
        showToast(err.message, "error");
      });
  };

    // ─── Render ───
    if (loading) {
      return (
        <div className="app-container">
          <div className="loading">
            <div className="spinner"></div>
            <p>Loading tasks…</p>
          </div>
        </div>
      );
    }

    return (
      <div className="app-container">
  {/* Toast Notification */ }
  {
    notification && (
      <div className={`toast-notification ${notification.type}`}>
        <span>{notification.type === "error" ? "⚠️" : "✨"}</span>
        <span>{notification.message}</span>
      </div>
    )
  }

          {/* Header with Dark Mode Toggle */}
          <div className="app-header">
            <div className="header-top">
              <h1>📋 Task Manager</h1>
              <button
                className="theme-toggle-btn"
                onClick={() => setDarkMode(prev => !prev)}
                title="Toggle Light / Dark mode"
              >
                {darkMode ? "☀️ Light" : "🌙 Dark"}
              </button>
            </div>
            <p>Stay organized, stay productive</p>
          </div>

          {/* Progress bar */}
          {tasks.length > 0 && (
            <div className="progress-section">
              <div className="progress-bar-track">
                <div className="progress-bar-fill" style={{ width: `${progress}%` }}></div>
              </div>
              <div className="progress-label">{progress}% completed ({completedCount}/{tasks.length})</div>
            </div>
          )}

                {/* Stats */}
                {tasks.length > 0 && (
        <div className="stats-bar">
          <span>📌 {tasks.length} total</span>
          <span>✅ {completedCount} done</span>
          <span>⏳ {tasks.length - completedCount} pending</span>
          {overdueCount > 0 && <span className="stat-overdue">🔴 {overdueCount} overdue</span>}
        </div>
      )}

              {/* Add Task Form */}
              <form className="add-task-form" onSubmit={handleAddTask}>
                <div className="form-row">
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="What needs to be done?"
                    className="input-title"
                  />
                  <button className="btn-add" type="submit">+ Add</button>
                </div>
                <div className="form-row form-details">
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Description (optional)"
                    className="input-desc"
                  />
                  <input
                    type="date"
                    value={deadline}
                    onChange={(e) => setDeadline(e.target.value)}
                    title="Set a deadline"
                  />
                  <select value={priority} onChange={(e) => setPriority(e.target.value)} className="select-priority">
                    {PRIORITY_OPTIONS.map(p => (
                      <option key={p} value={p}>{PRIORITY_EMOJI[p]} {p}</option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="Category (Work, Personal...)"
                    className="input-category"
                    list="category-suggestions"
                  />
                  <datalist id="category-suggestions">
                    {categories.map(c => <option key={c} value={c} />)}
                  </datalist>
                </div>
              </form>

                  {/* Search + Filter + Sort + Category Toolbar */}
                  <div className="toolbar">
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="🔍 Search tasks by title, description or category…"
                      className="search-input"
                    />

                <div className="toolbar-row">
                  <div className="filter-tabs">
                    {FILTER_OPTIONS.map(f => (
                      <button
                        key={f}
                        className={`filter-btn ${filter === f ? 'active' : ''}`}
                        onClick={() => setFilter(f)}
                      >
                        {f}
                        {f === "Overdue" && overdueCount > 0 && <span className="badge">{overdueCount}</span>}
                      </button>
                    ))}
                  </div>

                  <div className="toolbar-controls">
                    {categories.length > 0 && (
                      <select
                        value={selectedCategory}
                        onChange={(e) => setSelectedCategory(e.target.value)}
                        className="category-select"
                        title="Filter by category"
                      >
                        <option value="ALL">🏷️ All Categories</option>
                        {categories.map(c => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    )}

                    <select
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value)}
                      className="sort-select"
                    >
                      {SORT_OPTIONS.map(s => (
                        <option key={s.value} value={s.value}>{s.label}</option>
                      ))}
                    </select>
                  </div>
                </div>
                </div>

                  {/* Batch Action Bar */}
                  {displayedTasks.length > 0 && (
        <div className="batch-action-bar">
          <label className="batch-select-all">
            <input
              type="checkbox"
              checked={selectedTaskIds.size === displayedTasks.length && displayedTasks.length > 0}
              onChange={handleSelectAll}
            />
            <span>Select all ({selectedTaskIds.size} selected)</span>
          </label>
                {selectedTaskIds.size > 0 && (
                  <div className="batch-buttons">
                    <button className="btn-batch-complete" onClick={handleBatchComplete}>
                      ✅ Complete Selected
                    </button>
                    <button className="btn-batch-delete" onClick={handleBatchDelete}>
                      🗑️ Delete Selected
                    </button>
                  </div>
                )}
              </div>
      )}

              {/* Task List */}
              {displayedTasks.length === 0 ? (
                <div className="empty-state">
                  <span>{tasks.length === 0 ? "🎉" : "🔍"}</span>
                  {tasks.length === 0
                    ? "No tasks yet — add one above to get started!"
                    : "No tasks match your search or filter."}
                </div>
              ) : (
                <ul className="task-list">
                  {displayedTasks.map(task => {
                    const subtasks = parseSubtasks(task.subtasksJson);
                    const completedSubtasks = subtasks.filter(s => s.completed).length;

                    return (
                      <li
                        key={task.id}
                        className={`task-card ${task.completed ? 'completed' : ''} ${isOverdue(task) ? 'overdue' : ''} ${task.pinned ? 'pinned' : ''} priority-${(task.priority || 'MEDIUM').toLowerCase()}`}
                      >
                        {/* Batch selection checkbox */}
                        <input
                          type="checkbox"
                          className="task-select-checkbox"
                          checked={selectedTaskIds.has(task.id)}
                          onChange={() => toggleSelectTask(task.id)}
                          title="Select for batch action"
                        />

                        {editingTask === task.id ? (
                          /* ── Edit Mode ── */
                          <div className="edit-form">
                            <div className="edit-row">
                              <input type="text" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} placeholder="Title" />
                              <input type="text" value={editDescription} onChange={(e) => setEditDescription(e.target.value)} placeholder="Description" />
                            </div>
                            <div className="edit-row">
                              <input type="date" value={editDeadline} onChange={(e) => setEditDeadline(e.target.value)} />
                              <select value={editPriority} onChange={(e) => setEditPriority(e.target.value)}>
                                {PRIORITY_OPTIONS.map(p => (
                                  <option key={p} value={p}>{PRIORITY_EMOJI[p]} {p}</option>
                                ))}
                              </select>
                              <input type="text" value={editCategory} onChange={(e) => setEditCategory(e.target.value)} placeholder="Category" list="category-suggestions" />
                            </div>
                            <div className="edit-actions">
                              <button className="btn-save" onClick={() => handleSaveEdit(task)}>💾 Save</button>
                              <button className="btn-cancel" onClick={() => setEditingTask(null)}>Cancel</button>
                            </div>
                          </div>
                        ) : (
                          /* ── View Mode ── */
                          <div className="task-content-wrapper">
                            <div className="task-main-row">
                              <div className="task-checkbox" onClick={() => handleToggleComplete(task)}>
                                <div className={`checkbox ${task.completed ? 'checked' : ''}`}>
                                  {task.completed && "✓"}
                                </div>
                              </div>

                              <div className="task-info" onClick={() => handleToggleComplete(task)}>
                                <div className="task-title-row">
                                  <span className="task-title">{task.title}</span>
                                  {task.pinned && <span className="pinned-badge" title="Pinned to top">📌 Pinned</span>}
                                  <span className={`priority-badge priority-${(task.priority || 'MEDIUM').toLowerCase()}`}>
                                    {PRIORITY_EMOJI[task.priority] || "🟡"} {task.priority || "MEDIUM"}
                                  </span>
                                </div>
                                <div className="task-meta">
                                  {task.description && <span className="task-description">{task.description}</span>}
                                  {task.deadline && (
                                    <span className={`task-deadline ${isOverdue(task) ? 'overdue-text' : ''}`}>
                                      📅 {formatDate(task.deadline)} · {daysUntil(task.deadline)}
                                    </span>
                                  )}
                                  {task.category && <span className="task-category">🏷️ {task.category}</span>}
                                  {subtasks.length > 0 && (
                                    <span className="subtasks-counter">
                                      ☑️ {completedSubtasks}/{subtasks.length} subtasks
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="task-actions">
                                <button
                                  className={`btn-icon btn-pin ${task.pinned ? 'active-pin' : ''}`}
                                  onClick={() => handleTogglePin(task)}
                                  title={task.pinned ? "Unpin task" : "Pin task to top"}
                                >
                                  📌
                                </button>
                                <button className="btn-icon btn-duplicate" onClick={() => handleDuplicateTask(task)} title="Duplicate Task">📋</button>
                                <button className="btn-icon btn-edit" onClick={() => startEditing(task)} title="Edit">✏️</button>
                                {confirmDelete === task.id ? (
                                  <div className="confirm-delete">
                                    <button className="btn-confirm-yes" onClick={() => handleDeleteTask(task.id)}>Yes</button>
                                    <button className="btn-confirm-no" onClick={() => setConfirmDelete(null)}>No</button>
                                  </div>
                                ) : (
                                  <button className="btn-icon btn-delete" onClick={() => setConfirmDelete(task.id)} title="Delete">🗑️</button>
                                )}
                              </div>
                            </div>

                            {/* Subtasks Section */}
                            <div className="subtasks-section">
                              {subtasks.length > 0 && (
                                <div className="subtasks-list">
                                  {subtasks.map(st => (
                                    <div key={st.id} className={`subtask-item ${st.completed ? 'completed' : ''}`}>
                                      <input
                                        type="checkbox"
                                        checked={st.completed}
                                        onChange={() => handleToggleSubtask(task, st.id)}
                                      />
                                      <span className="subtask-text">{st.title}</span>
                                      <button
                                        className="btn-del-subtask"
                                        onClick={() => handleDeleteSubtask(task, st.id)}
                                        title="Delete subtask"
                                      >
                                        ×
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              )}

                              {/* Add subtask input */}
                              <form className="add-subtask-form" onSubmit={(e) => handleAddSubtask(task, e)}>
                                <input
                                  type="text"
                                  value={newSubtaskInputs[task.id] || ""}
                                  onChange={(e) => setNewSubtaskInputs(prev => ({ ...prev, [task.id]: e.target.value }))}
                                  placeholder="+ Add subtask / checklist item…"
                                  className="subtask-input"
                                />
                                {Boolean((newSubtaskInputs[task.id] || "").trim()) && (
                                  <button type="submit" className="btn-add-subtask">Add</button>
                                )}
                              </form>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}

              {/* Footer controls: Clear completed, Export, Import */}
              <div className="footer-actions">
                {completedCount > 0 && (
                  <button className="btn-clear-completed" onClick={handleClearCompleted}>
                    🧹 Clear {completedCount} completed
                  </button>
                )}
                <div className="backup-actions">
                  <button className="btn-secondary" onClick={handleExportJSON} title="Download tasks as JSON">
                    📥 Export Backup
                  </button>
                  <button className="btn-secondary" onClick={() => fileInputRef.current?.click()} title="Import tasks from JSON file">
                    📤 Import Backup
                  </button>
                  <input
                    type="file"
                    ref={fileInputRef}
                    style={{ display: "none" }}
                    accept=".json,application/json"
                    onChange={handleImportJSON}
                  />
                </div>
              </div>
            </div>
          );
}

          export default App;
