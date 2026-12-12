import { useState } from "react";
import { Check, Plus } from "lucide-react";
import { useTodos } from "./useTodos";
import { TodoRow } from "./TodoRow";

const filters = ["Toutes", "À faire", "Terminées"] as const;

export function TodosPage() {
  const { list, change } = useTodos();
  const [title, setTitle] = useState("");
  const [filter, setFilter] = useState<(typeof filters)[number]>("Toutes");
  const tasks = list.data ?? [];
  const completed = tasks.filter((task) => task.done).length;
  const visible = tasks.filter(
    (task) => filter === "Toutes" || task.done === (filter === "Terminées"),
  );
  const busy = change.isPending;
  const progress = tasks.length ? completed / tasks.length : 0;

  return (
    <main>
      <header>
        <div>
          <div className="brand">
            <Check size={17} /> IOLTY · CARNET
          </div>
          <h1>Mes tâches</h1>
          <p role="status">
            Progression · {completed} sur {tasks.length}
          </p>
        </div>
        <svg viewBox="0 0 100 100" className="ring" aria-hidden="true">
          <circle cx="50" cy="50" r="42" />
          <circle
            cx="50"
            cy="50"
            r="42"
            pathLength="100"
            strokeDasharray={progress * 100 + " 100"}
            transform="rotate(-90 50 50)"
          />
          <text x="50" y="56" textAnchor="middle">
            {Math.round(progress * 100)} %
          </text>
        </svg>
      </header>
      <form
        className="add"
        onSubmit={(event) => {
          event.preventDefault();
          if (!title.trim() || busy) return;
          change.mutate(
            { action: "add", title: title.trim() },
            {
              onSuccess: () => {
                setTitle("");
                setFilter("Toutes");
              },
            },
          );
        }}
      >
        <input
          aria-label="Nouvelle tâche"
          placeholder="Ajouter une tâche…"
          maxLength={120}
          value={title}
          disabled={busy}
          onChange={(event) => setTitle(event.target.value)}
        />
        <button aria-label="Ajouter" disabled={busy || !title.trim()}>
          <Plus size={20} />
          <span>Ajouter</span>
        </button>
      </form>
      <section aria-label="Liste des tâches">
        <div className="filters">
          {filters.map((value) => (
            <button
              key={value}
              aria-pressed={value === filter}
              onClick={() => setFilter(value)}
            >
              {value}
            </button>
          ))}
        </div>
        {list.isPending && <p>Chargement…</p>}
        {list.error && (
          <p role="alert">
            {list.error.message}{" "}
            <button onClick={() => void list.refetch()}>Réessayer</button>
          </p>
        )}
        {change.error && <p role="alert">{change.error.message}</p>}
        {list.isSuccess && !visible.length && (
          <p>
            {tasks.length
              ? "Aucune tâche dans ce filtre."
              : "Ajoutez votre première tâche."}
          </p>
        )}
        <ul>
          {visible.map((task) => (
            <TodoRow
              key={task.id}
              task={task}
              busy={busy}
              save={(todo, onSuccess) =>
                change.mutate({ action: "save", todo }, { onSuccess })
              }
              remove={() => change.mutate({ action: "remove", id: task.id })}
            />
          ))}
        </ul>
      </section>
    </main>
  );
}
