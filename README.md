# Vitali — Plataforma Familiar y Comunitaria (App + WhatsApp/Telegram/WeChat)

Aplicación móvil instalable (PWA + lista para Capacitor Android) diseñada especialmente para adultos mayores y sus familias a **$0 de costo operativo mensual**.

## Qué incluye esta versión completa
1. **Recordatorios preventivos en 2 pasos:** Pre-aviso anticipado (*"¿Lo recuerdas?"*) y verificación del día clave (*"¿Ya lo compraste?"*) con recálculo automático de ciclos.
2. **Tareas recurrentes multi-categoría:** Gas (ciclo adaptable cada N días), luz y agua (día fijo mensual), medicinas diarias, citas de hospital y compromisos personales.
3. **Alarma sonora con 4 tonos propios para tercera edad (390–880 Hz):** Volumen progresivo suave y lectura hablada en español.
4. **Escalamiento silencioso (sin que mamá sepa):** Si la alarma no es atendida, el aviso llega en secreto al **Panel Familiar** (y opcionalmente a un **Bot gratuito de Telegram**), sin mostrar alertas de vigilancia en el celular de mamá.
5. **Llamada inmediata por comando de voz ($0):** *"Llamar a hijo"*, *"Llamar a hija"*, *"Llamar al doctor"*, *"Llamar al gas"* usando la línea normal del celular.
6. **Inventario recurrente de supermercado:** Lista base editable con envío en 1 toque por WhatsApp.
7. **Grupos sociales y familiares duales (App + WhatsApp):** Invitaciones a amigas o familia mediante enlace mágico sin instalar app; las respuestas se sincronizan al instante y Elena las lee en voz alta.

## Cómo iniciarla y probarla en tu celular hoy mismo
1. Haz doble clic en `iniciar_vitali.bat` (o ejecuta `node server.js`).
2. En la consola verás la dirección de tu red Wi-Fi (por ejemplo `http://192.168.x.x:3030`).
3. Abre esa dirección en **Chrome (Android)** o **Safari (iPhone)** y selecciona **"Agregar a pantalla de inicio"** para que se vea e instale como una app nativa sin bordes.
4. En tu celular abre `/familia` para gestionar tareas y recibir las alertas de escalamiento silencioso.

## Despliegue gratuito en la nube ($0/mes)
- **Servidor:** Compatible sin dependencias con Render / Railway / Fly.io (Node 24).
- **Base de datos en la nube (opcional):** Incluye `supabase_schema.sql` listo para Supabase Free Tier.
- **APK Android (opcional):** Incluye `capacitor.config.json` listo para empaquetar directo a Android.
