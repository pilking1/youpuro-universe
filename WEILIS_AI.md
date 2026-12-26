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

1. Aplicar `migrations/0016_weilis_ai.sql` primero en la base D1 de staging.
2. Desplegar la rama de prueba y verificar que la migración terminó correctamente.
3. En Cloudflare Dashboard, abrir **Workers & Pages → youpuro-universe → Settings → Functions → Bindings**.
4. En el entorno Preview, añadir un binding de tipo **Workers AI** con el nombre exacto `AI`.
5. Repetir el binding en Production solo después de aprobar las pruebas.
6. Redeplegar el proyecto para que Pages Functions reciba `env.AI`.
7. Aplicar la migración en D1 de producción solo cuando el código y las pruebas estén aprobados.

El endpoint usa el modelo `@cf/meta/llama-3.2-3b-instruct`. No hay llamada a Workers AI si la función está desactivada o falta el binding.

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
