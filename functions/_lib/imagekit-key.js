// functions/_lib/imagekit-key.js
// Decide QUE secreto de ImageKit usa cada entorno, por configuracion y no por deteccion de entorno:
//   - Production (main): NO define IMAGEKIT_KEY_VAR  -> usa IMAGEKIT_PRIVATE_KEY (comportamiento actual).
//   - Preview / beta:    IMAGEKIT_KEY_VAR = "IMAGEKIT_PRIVATE_KEY_2" (variable de TEXTO, no secreta)
//                        -> usa IMAGEKIT_PRIVATE_KEY_2.
// Nunca definir IMAGEKIT_KEY_VAR en Production. Este modulo no contiene ni registra ningun valor secreto.

const DEFAULT_VAR = 'IMAGEKIT_PRIVATE_KEY';
const ALLOWED_VAR = /^IMAGEKIT_PRIVATE_KEY(?:_[A-Za-z0-9]+)*$/; // admite sufijos de texto y numeros, sin permitir nombres ajenos

// Devuelve { ok:true, varName, key } o { ok:false, varName, error }.
// - IMAGEKIT_KEY_VAR ausente o vacia/solo espacios  -> se trata como NO configurada: usa IMAGEKIT_PRIVATE_KEY.
// - IMAGEKIT_KEY_VAR definida pero invalida (tipo no texto o nombre fuera de la lista cerrada) -> falla cerrado.
export function resolveImageKitKey(env = {}) {
  const configured = env.IMAGEKIT_KEY_VAR;
  const requested = typeof configured === 'string' ? configured.trim() : '';
  let varName = DEFAULT_VAR;

  if (configured != null && (typeof configured !== 'string' || (requested !== '' && !ALLOWED_VAR.test(requested)))) {
    return {
      ok: false,
      varName: typeof configured === 'string' ? requested.slice(0, 40) : 'invalid_type',
      error: 'imagekit_key_var_invalid'
    };
  }
  if (requested !== '') varName = requested;

  const value = env[varName];
  if (typeof value !== 'string' || value.trim() === '') {
    return { ok: false, varName, error: 'imagekit_key_missing' };
  }
  return { ok: true, varName, key: value.trim() };
}

// Respuesta controlada cuando falta o es invalida la clave: 503 JSON, sin excepciones y sin secretos.
// "items: []" permite que el cliente muestre su mensaje de catalogo vacio en vez de romperse.
export function imagekitUnavailableResponse(result) {
  return new Response(JSON.stringify({ ok: false, error: result.error, missing: result.varName, items: [] }), {
    status: 503,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}
