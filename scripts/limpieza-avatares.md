# Limpieza de objetos huérfanos de avatares (Backblaze B2)

Huérfano: objeto en `avatars/` que ninguna cuenta referencia en `yu_accounts.avatar_url`.

## Cuándo puede aparecer

| Situación | Qué hace el código | Mensaje en el log |
|---|---|---|
| PUT sin respuesta (corte o tiempo agotado) | No toca D1 | `Avatar upload uncertain` |
| PUT con respuesta de error | No toca D1 | `Avatar upload failed` |
| Error de D1 al guardar | Conserva el objeto nuevo | `Avatar database update uncertain` |
| Error de D1 al quitar | Conserva el objeto | `Avatar removal uncertain` |
| DELETE con error | La operación del usuario sigue siendo válida | `Avatar cleanup failed` |
| DELETE sin respuesta | Igual | `Avatar cleanup uncertain` |
| Petición interrumpida entre pasos | Nada | Puede no haber mensaje |

Si D1 falla al guardar, además puede quedar huérfano el avatar anterior (cuando la
escritura sí se aplicó). No se borra nada de forma automática ante la duda.

Los logs de Pages Functions no sirven como registro permanente: la fuente fiable es
comparar el bucket con D1.

## Conciliación manual (por ejemplo, una vez al mes)

1. Anota los objetos de `avatars/` del bucket, con su fecha (consola de Backblaze o CLI).
2. **Después**, consulta las referencias en la D1 del mismo entorno (solo lectura):

   ```sql
   SELECT avatar_url FROM yu_accounts WHERE avatar_url LIKE 'b2:%';
   ```

3. Candidato: está en la lista del paso 1, no aparece en el paso 2 (sin el prefijo `b2:`)
   y tiene más de 24 horas, para no tocar subidas en curso.
4. Revisa la lista y borra solo esos objetos. Nunca cruces el bucket de un entorno con
   la D1 de otro, ni borres si la consulta falló o salió vacía sin explicación.

## Ciclo de vida del bucket

Configura *Keep only the last version*. Un DELETE por la API S3 solo oculta el archivo;
esta regla elimina las versiones ocultas. No borra huérfanos que sigan visibles.
No configures `daysFromUploadingToHiding`: ocultaría avatares en uso.
