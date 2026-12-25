// Las Functions tienen prioridad sobre los archivos estáticos: estas rutas
// internas responden 404 aunque el archivo exista en el despliegue.
export function onRequest() {
  return new Response('No encontrado.', {
    status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}
