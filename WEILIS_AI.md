# Weilis AI — configuración inicial

Esta etapa añade una biblioteca de ejemplos, generación manual de borradores y publicación autónoma opcional de Weilis mediante un Worker con Cron Trigger.

## Seguridad y comportamiento

- La IA está desactivada por defecto.
- Solo la cuenta propietaria `YouPuro` puede administrar esta función.
- La cuenta de Weilis sigue siendo una cuenta de personaje administrada, sin contraseña ni roles propios.
- La generación manual crea borradores que YouPuro puede publicar o rechazar.
- Si YouPuro activa la autonomía, el Worker publica directamente en el perfil de Weilis, como máximo una vez cada 24 horas.
- Límite de la aplicación: 10 generaciones por día UTC para Weilis.
- Cada generación usa como máximo 220 tokens de salida y hasta 12 ejemplos (con un límite de texto para el prompt).
- Los intentos fallidos también cuentan para el límite diario, por precaución.
- Los ejemplos y borradores se guardan en D1 y no se borran al agotarse la cuota de IA.

## Requisitos de despliegue

1. Confirmar que el binding D1 `PARATI_DB` del entorno **Preview** de Cloudflare Pages apunta a `youpuro-universe-staging` (ID `7f98b672-591b-4a82-b05b-e7a33412c9a6`). No asumir que Preview usa staging sin revisar el binding.
2. Aplicar `migrations/0016_weilis_ai.sql` únicamente en esa base D1 de staging.
3. Configurar el binding Workers AI `AI` en el entorno Preview de Pages para la generación manual de borradores.
4. Desplegar por separado `workers/weilis-scheduler` como Worker de staging. Su archivo `wrangler.toml` apunta a D1 staging y programa un Cron Trigger horario; el despliegue Preview de Pages no despliega este Worker.
5. Configurar el binding Workers AI `AI` también en el Worker de staging.
6. Probar la biblioteca, la generación manual, la cuota diaria, la pausa de autonomía y la publicación programada antes de activar la autonomía.

**No configurar bindings, aplicar migraciones ni desplegar el Worker en producción en esta etapa.** Cualquier paso a producción requiere aprobación explícita posterior.
La generación usa el modelo `@cf/google/gemma-4-26b-a4b-it`, disponible en Workers AI Free según el catálogo vigente. No hay llamada a Workers AI si la función está desactivada o falta el binding.

## Cuota y facturación

Workers AI incluye 10.000 Neurons diarios sin cargo, con reinicio a las 00:00 UTC. En Workers Free, al superar la cuota, las solicitudes posteriores fallan hasta el reinicio. En Workers Paid, el consumo que exceda la cuota gratuita se factura según la tarifa vigente.

El límite de 10 generaciones diarias de esta aplicación es una protección adicional y conservadora, no un medidor exacto de Neurons. Para mantener el coste de Workers AI en cero, la cuenta debe permanecer en Workers Free. Revisa siempre la página de uso y facturación de Cloudflare; no habilites un plan de pago para esta función.

**No pruebes el binding desde desarrollo local:** Cloudflare indica que las llamadas de Workers AI durante el desarrollo local ejecutan inferencias remotas y consumen cuota.

## Activación

Después de aplicar la migración y configurar el binding:

1. Iniciar sesión como `YouPuro` (OWNER).
2. Abrir **Administración → Personajes → Centro de aprendizaje AI** en la tarjeta de Weilis.
3. Agregar ejemplos de publicaciones y conversaciones.
4. Activar la IA.
5. Generar un borrador y revisarlo.
6. Activar la publicación autónoma solo cuando hayas comprobado su comportamiento en staging. Puedes desactivarla en cualquier momento.

El aprendizaje automático de conversaciones de usuarios no forma parte de esta etapa; los ejemplos que aporta YouPuro se usan como referencias de estilo.


## Worker de publicación automática (staging)

El Worker `workers/weilis-scheduler` usa Cron Trigger cada hora, comprueba la configuración en D1 y publica solo si la IA y la autonomía están activas y han pasado 24 horas desde la última publicación de Weilis. Usa un lease D1 para evitar ejecuciones simultáneas, un límite diario configurable de hasta 10 generaciones y evita duplicados exactos recientes. Su configuración incluida apunta únicamente a la base de datos staging. El Worker no ofrece endpoint público de publicación.
