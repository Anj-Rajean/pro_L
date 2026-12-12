import { Check, Pencil, Trash2, X } from "lucide-react";
import { useState } from "react";
import { IconButton } from "../../components/ui/IconButton";
import type { Todo } from "./useTodos";

type Props = {
  task: Todo;
  busy: boolean;
  save: (next: Todo, onSuccess?: () => void) => void;
  remove: () => void;
};

export function TodoRow({ task, busy, save, remove }: Props) {
  // null indique le mode lecture. Une chaîne contient le brouillon en cours.
  const [draft, setDraft] = useState<string | null>(null);
  if (draft !== null)
    return (
      <li>
        <form
          className="row"
          onSubmit={(event) => {
            event.preventDefault();
            if (draft.trim())
              save({ ...task, title: draft.trim() }, () => setDraft(null));
          }}
        >
          <input
            autoFocus
            aria-label="Modifier le titre"
            value={draft}
            maxLength={120}
            disabled={busy}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setDraft(null);
            }}
          />
          <IconButton
            type="submit"
            label="Enregistrer"
            disabled={busy || !draft.trim()}
          >
            <Check />
          </IconButton>
          <IconButton
            label="Annuler"
            disabled={busy}
            onClick={() => setDraft(null)}
          >
            <X />
          </IconButton>
        </form>
      </li>
    );
  return (
    <li className="row">
      <label>
        <input
          type="checkbox"
          checked={task.done}
          disabled={busy}
          onChange={() => save({ ...task, done: !task.done })}
        />
        <span>{task.title}</span>
      </label>
      <IconButton
        label={"Modifier " + task.title}
        disabled={busy}
        onClick={() => setDraft(task.title)}
      >
        <Pencil />
      </IconButton>
      <IconButton
        label={"Supprimer " + task.title}
        disabled={busy}
        onClick={() => {
          if (window.confirm("Supprimer « " + task.title + " » ?")) remove();
        }}
      >
        <Trash2 />
      </IconButton>
    </li>
  );
}
