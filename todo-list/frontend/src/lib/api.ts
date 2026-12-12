// Le navigateur communique avec FastAPI. Il ne lit jamais directement le fichier.
export async function api<T>(
  path: string,
  method = "GET",
  data?: unknown,
): Promise<T> {
  const response = await fetch("/api/v1" + path, {
    method,
    headers: data ? { "Content-Type": "application/json" } : {},
    body: data ? JSON.stringify(data) : undefined,
  });
  if (!response.ok) {
    const problem = await response.json().catch(() => null);
    throw new Error(
      typeof problem?.detail === "string"
        ? problem.detail
        : "La demande a échoué. Vérifiez votre saisie ou la connexion.",
    );
  }
  // Une suppression réussie ne renvoie pas de document JSON.
  return response.status === 204 ? (undefined as T) : response.json();
}
