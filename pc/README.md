# Alden PC — Aplicación de Escritorio

Versión de escritorio de **Alden** diseñada para computadoras (**Windows** y compatible con Linux/macOS), con interfaz panorámica estilo cine: barra superior horizontal, portada destacada a pantalla completa y cuadrícula horizontal 16:9.

- **Interfaz PC:** `/pc` (`https://alden-dyar.onrender.com/pc`)
- **Instalador Windows:** `Alden-PC-Setup-v1.0.0.exe` (instalación manual)
- **Portable Windows:** `Alden-PC-Portable-v1.0.0.exe` (ejecutar sin instalar)

## Instalación manual en Windows

1. Ve a la pestaña **[Releases](https://github.com/zopoalden-collab/alden/releases)** (o **Actions → Build Alden PC (Windows)**).
2. Descarga uno de estos archivos:
   - `Alden-PC-Setup-v1.0.0.exe` para instalar **Alden PC** en tu computadora con acceso directo en el Escritorio y menú Inicio.
   - `Alden-PC-Portable-v1.0.0.exe` para abrirlo directamente sin instalar nada.
3. Si Windows SmartScreen muestra un aviso porque no está firmado comercialmente, pulsa **Más información → Ejecutar de todas formas**.

## Atajos de teclado

| Atajo | Acción |
| --- | --- |
| `/` | Abrir búsqueda |
| `Esc` | Cerrar modal o limpiar búsqueda |
| `F11` | Pantalla completa |
| `F5` / `Ctrl + R` | Recargar |
| `Ctrl + Shift + S` | Cambiar URL del servidor |
| `Tecla Play/Pausa` | Pausar o reanudar reproducción |

## Ejecutar o compilar manualmente desde código

Requisitos: **Node.js 20+**.

```bash
cd pc
npm install
npm start          # Abrir Alden PC en tu computadora
npm run dist:win   # Generar instalador y portable .exe en pc/dist-pc/
```
