# Boletín Automotor — 100% gratis, sin IA, actualizado cada 2 horas

Este proyecto lee feeds RSS públicos de medios automotrices y económicos, filtra
las noticias relevantes (lanzamientos, aranceles, y Colombia/transporte) y genera
una página estática. **No usa ninguna API de pago ni tokens de IA en su
funcionamiento normal** — solo Node.js y GitHub Actions, ambos gratuitos.

## Pasos para ponerlo en marcha (10 minutos)

1. **Crea un repositorio nuevo en GitHub**
   - Ve a github.com → botón "New repository"
   - Nómbralo, por ejemplo, `boletin-automotor`
   - Puede ser público (necesario para GitHub Pages gratis) o privado si tienes plan Pro/Team de GitHub

2. **Sube estos archivos**
   - Descarga esta carpeta completa y súbela a tu repo (arrastrando los archivos en la
     interfaz web de GitHub, o con `git add . && git commit -m "init" && git push` si usas la terminal)
   - Asegúrate de que queden estas rutas:
     ```
     scripts/build.mjs
     .github/workflows/update.yml
     docs/index.html
     README.md
     ```

3. **Activa GitHub Pages**
   - En tu repo: Settings → Pages
   - En "Source" elige: **Deploy from a branch**
   - Rama: `main`, carpeta: `/docs`
   - Guarda. GitHub te dará una URL tipo `https://tu-usuario.github.io/boletin-automotor/`
     (puede tardar 1-2 minutos en activarse la primera vez)

4. **Corre el workflow por primera vez**
   - Ve a la pestaña **Actions** de tu repo
   - Click en "Actualizar boletín automotor" → botón "Run workflow"
   - Espera ~30 segundos y refresca tu URL de GitHub Pages

5. **Listo.** A partir de ahora, GitHub Actions ejecuta el script automáticamente
   cada 2 horas, sin que tengas que hacer nada, y sin costo.

## Si un feed empieza a fallar

Los medios cambian sus rutas de RSS de vez en cuando. Si en los logs de "Actions"
ves `⚠️ Falló el feed X`, entra a `scripts/build.mjs`, busca el arreglo `FEEDS` al
inicio del archivo, y actualiza o comenta esa línea. No rompe el resto del boletín:
cada feed se procesa de forma independiente.

## Personalizar

- **Agregar más fuentes**: agrega objetos al arreglo `FEEDS` en `scripts/build.mjs`
  con `{ url, source, category }` (`category` debe ser `lanzamientos`, `aranceles` o `colombia`).
- **Cambiar la frecuencia**: edita la línea `cron: '0 */2 * * *'` en
  `.github/workflows/update.yml` (por ejemplo, `'0 */4 * * *'` para cada 4 horas).
- **Cambiar palabras clave de filtro**: edita `CATEGORY_KEYWORDS` y
  `MUST_BE_ABOUT_CARS` en `scripts/build.mjs`.
