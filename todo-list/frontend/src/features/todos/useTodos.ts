import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";

export type Todo = { id: string; title: string; done: boolean };
type Change =
  | { action: "add"; title: string }
  | { action: "save"; todo: Todo }
  | { action: "remove"; id: string };

const key = ["todos"];

async function write(change: Change) {
  if (change.action === "add")
    return api<Todo>("/todos", "POST", { title: change.title });
  if (change.action === "remove")
    return api<void>("/todos/" + change.id, "DELETE");
  const { id, title, done } = change.todo;
  return api<Todo>("/todos/" + id, "PUT", { title, done });
}

export function useTodos() {
  const client = useQueryClient();
  const list = useQuery({
    queryKey: key,
    queryFn: () => api<Todo[]>("/todos"),
  });
  const change = useMutation({
    mutationFn: write,
    // Relire la liste après une écriture pour afficher les valeurs du serveur.
    onSuccess: () => client.invalidateQueries({ queryKey: key }),
  });
  return { list, change };
}
