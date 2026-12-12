import { createBrowserRouter } from "react-router";
import { TodosPage } from "../features/todos/TodosPage";

export const router = createBrowserRouter([
  { path: "/", element: <TodosPage /> },
]);
