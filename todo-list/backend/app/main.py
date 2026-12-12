"""Point d'entrée du serveur FastAPI."""

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from app.core.config import WEB_DIR
from app.db.file import StorageError
from app.todos.router import router
from app.todos.service import TodoNotFound

app = FastAPI(title="Mes tâches")
app.include_router(router, prefix="/api/v1")


@app.exception_handler(TodoNotFound)
async def missing(request: Request, exc: TodoNotFound) -> JSONResponse:
    return JSONResponse({"detail": "Cette tâche n’existe plus."}, status_code=404)


@app.exception_handler(StorageError)
async def unavailable(request: Request, exc: StorageError) -> JSONResponse:
    return JSONResponse(
        {"detail": "Vérifiez le fichier JSON et ses permissions."}, status_code=503
    )


# Après le build, un seul serveur suffit. Seul le résultat du build est public.
if WEB_DIR.is_dir():
    app.mount("/", StaticFiles(directory=WEB_DIR, html=True), name="web")
