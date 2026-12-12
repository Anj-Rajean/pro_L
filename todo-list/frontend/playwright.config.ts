import { defineConfig } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const url = "http://127.0.0.1:8011";
export default defineConfig({
  testDir: "e2e",
  use: { baseURL: url },
  webServer: {
    cwd: "../backend",
    command:
      (process.env.TODO_PYTHON ?? "python3") +
      " -m uvicorn app.main:app --port 8011",
    url,
    env: {
      TODO_FILE: join(mkdtempSync(join(tmpdir(), "todo-test-")), "todos.json"),
    },
  },
});
