// build.mjs
// Lee feeds RSS públicos, filtra por categoría/palabras clave y genera docs/index.html
// No usa ninguna IA ni API de pago. Requiere Node 18+ (fetch nativo).

import { writeFileSync } from 'node:fs';

// ----------------------------------------------------------------------
// 1) CONFIGURA TUS FEEDS AQUÍ
//    category: "lanzamientos" | "aranceles" | "colombia"
//    Si un feed te da error 404/timeout en el Action, coméntalo o cámbialo:
//    casi todos los medios cambian sus rutas de RSS de vez en cuando.
// ----------------------------------------------------------------------
const FEEDS = [
  // --- Lanzamientos / novedades globales ---
  { url: 'https://es.motor1.com/rss/articles/all/', source: 'Motor1', category: 'lanzamientos' },
  { url: 'https://www.motor.es/rss', source: 'Motor.es', category: 'lanzamientos' },

  // --- Aranceles / comercio / economía automotriz ---
  { url: 'https://www.infobae.com/arc/outboundfeeds/rss/', source: 'Infobae', category: 'aranceles' },
  { url: 'https://www.larepublica.co/rss', source: 'La República', category: 'aranceles' },

  // --- Colombia: transporte y movilidad ---
  { url: 'https://www.elcolombiano.com/rss/negocios', source: 'El Colombiano', category: 'colombia' },
  { url: 'https://www.portafolio.co/rss/negocios', source: 'Portafolio', category: 'colombia' },
  { url: 'https://www.eltiempo.com/rss/economia.xml', source: 'El Tiempo', category: 'colombia' },
];

// Palabras clave para filtrar solo autos (no motos) y temas relevantes por categoría
const MUST_BE_ABOUT_CARS = [
  'auto', 'carro', 'vehículo', 'vehiculos', 'vehículos', 'suv', 'camioneta',
  'sedán', 'sedan', 'pickup', 'eléctrico', 'electrico', 'híbrido', 'hibrido'
];
const EXCLUDE_ALWAYS = ['moto', 'motocicleta', 'scooter'];

const CATEGORY_KEYWORDS = {
  lanzamientos: ['lanza', 'lanzamiento', 'debut', 'presenta', 'nuevo modelo', 'llega a'],
  aranceles: ['arancel', 'arancele', 'importaci', 'exportaci', 'tarifa', 'impuesto', 'comercio'],
  colombia: ['colombia', 'movilidad', 'transporte', 'mintransporte', 'tránsito', 'transito'],
};

const MAX_ITEMS_PER_CATEGORY = 5;

// ----------------------------------------------------------------------
// 2) Parser de RSS minimalista (sin dependencias externas)
// ----------------------------------------------------------------------
function decodeEntities(str = '') {
  return str
    .replace(/<!\[CDATA\[(.*?)\]\]>/gs, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, '') // quita tags html residuales en la descripción
    .trim();
}

function extractTag(block, tag) {
  const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return m ? decodeEntities(m[1]) : '';
}

function parseRss(xml) {
  const items = [];
  const itemBlocks = xml.match(/<item[\s\S]*?<\/item>/gi) || xml.match(/<entry[\s\S]*?<\/entry>/gi) || [];
  for (const block of itemBlocks) {
    let link = extractTag(block, 'link');
    if (!link) {
      const hrefMatch = block.match(/<link[^>]*href=["']([^"']+)["']/i);
      if (hrefMatch) link = hrefMatch[1];
    }
    items.push({
      title: extractTag(block, 'title'),
      link: link,
      pubDate: extractTag(block, 'pubDate') || extractTag(block, 'published') || extractTag(block, 'updated'),
      description: extractTag(block, 'description') || extractTag(block, 'summary'),
    });
  }
  return items;
}

async function fetchFeed(feed) {
  try {
    const res = await fetch(feed.url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; BoletinAutomotorBot/1.0)' },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const xml = await res.text();
    const items = parseRss(xml);
    return items.map(it => ({ ...it, source: feed.source, category: feed.category }));
  } catch (err) {
    console.error(`⚠️  Falló el feed ${feed.source} (${feed.url}): ${err.message}`);
    return [];
  }
}

function matchesKeywords(text, keywords) {
  const lower = text.toLowerCase();
  return keywords.some(k => lower.includes(k));
}

function isRelevant(item) {
  const haystack = `${item.title} ${item.description}`.toLowerCase();
  if (matchesKeywords(haystack, EXCLUDE_ALWAYS)) return false;

  const categoryKw = CATEGORY_KEYWORDS[item.category] || [];
  const inCategory = categoryKw.length === 0 || matchesKeywords(haystack, categoryKw);

  // Para aranceles/colombia, además exigimos que hable de autos
  const carsRelated = item.category === 'lanzamientos'
    ? true // los feeds de lanzamientos ya son 100% de autos
    : matchesKeywords(haystack, MUST_BE_ABOUT_CARS);

  return inCategory && carsRelated;
}

function formatDate(pubDate) {
  const d = new Date(pubDate);
  if (isNaN(d)) return pubDate || '';
  return d.toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' });
}

// ----------------------------------------------------------------------
// 3) Plantilla HTML (mismo estilo del tablero)
// ----------------------------------------------------------------------
function escapeHtml(str = '') {
  return String(str).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const FLAG_BY_CATEGORY = {
  lanzamientos: { label: 'LANZAMIENTO', cls: 'icf' },
  aranceles: { label: 'ARANCELES', cls: 'tar' },
  colombia: { label: 'COLOMBIA', cls: 'co' },
};

const LANE_META = {
  lanzamientos: { code: 'LANZ', title: 'Nuevos lanzamientos y modelos' },
  aranceles: { code: 'ARAN', title: 'Aranceles: eléctricos, híbridos y combustión' },
  colombia: { code: 'CO', title: 'Colombia: política de transporte y movilidad' },
};

function renderCard(item) {
  const flag = FLAG_BY_CATEGORY[item.category] || { label: item.source, cls: 'icf' };
  return `
      <a class="card" href="${escapeHtml(item.link || '#')}" target="_blank" rel="noopener">
        <span class="flag ${flag.cls}">${escapeHtml(flag.label)}</span>
        <div class="date">${escapeHtml(formatDate(item.pubDate))}</div>
        <h3>${escapeHtml(item.title)}</h3>
        <p>${escapeHtml(item.description).slice(0, 220)}${item.description.length > 220 ? '…' : ''}</p>
        <div class="go">Fuente: ${escapeHtml(item.source)} <span class="arrow">→</span></div>
      </a>`;
}

function renderLane(category, items) {
  const meta = LANE_META[category];
  const cards = items.length
    ? items.map(renderCard).join('\n')
    : '<p style="color:var(--text-dim)">Sin novedades relevantes en esta actualización.</p>';
  return `
  <section class="lane">
    <div class="lane-head">
      <span class="code">${meta.code}</span>
      <h2>${meta.title}</h2>
      <span class="count">${items.length} noticias</span>
    </div>
    <div class="cards">${cards}</div>
  </section>`;
}

function buildHtml(byCategory, updatedAt) {
  const lanes = Object.keys(LANE_META).map(cat => renderLane(cat, byCategory[cat] || [])).join('\n');
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Boletín Automotor — En vivo</title>
<style>
  :root{ --asphalt:#1c1f22; --asphalt-2:#24282c; --line:#35393d; --amber:#ff8a1e; --amber-dim:#c96c17; --text:#e8e6df; --text-dim:#9aa0a6; --green-ok:#6fbf73; }
  *{box-sizing:border-box;}
  body{margin:0;background:var(--asphalt);color:var(--text);font-family:'Segoe UI',Roboto,-apple-system,sans-serif;line-height:1.5;}
  header{padding:24px 20px 18px;border-bottom:4px dashed var(--line);background:linear-gradient(180deg,var(--asphalt-2),var(--asphalt));}
  h1{margin:0;font-size:clamp(22px,4vw,32px);font-weight:800;}
  h1 span{color:var(--amber);}
  .tagline{color:var(--text-dim);font-size:13px;margin-top:6px;}
  .status{display:flex;align-items:center;gap:8px;font-size:12px;margin-top:10px;color:var(--green-ok);}
  .dot{width:8px;height:8px;border-radius:50%;background:var(--green-ok);box-shadow:0 0 8px var(--green-ok);}
  main{max-width:1080px;margin:0 auto;padding:24px;}
  .lane{margin-bottom:36px;}
  .lane-head{display:flex;align-items:baseline;gap:12px;margin-bottom:14px;padding-bottom:8px;border-bottom:1px solid var(--line);}
  .lane-head .code{font-family:'Consolas',monospace;color:var(--amber);font-weight:700;font-size:12px;background:rgba(255,138,30,.1);border:1px solid var(--amber-dim);padding:2px 8px;border-radius:4px;}
  .lane-head h2{margin:0;font-size:18px;}
  .lane-head .count{margin-left:auto;color:var(--text-dim);font-size:12px;}
  .cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:14px;}
  a.card{display:block;background:var(--asphalt-2);border:1px solid var(--line);border-left:3px solid var(--amber-dim);border-radius:8px;padding:16px;text-decoration:none;color:inherit;cursor:pointer;transition:border-color .2s,transform .15s,background .2s;}
  a.card:hover{border-left-color:var(--amber);background:#2a2f34;transform:translateY(-2px);}
  a.card .date{font-size:11px;color:var(--text-dim);text-transform:uppercase;letter-spacing:.5px;}
  a.card h3{margin:6px 0 8px;font-size:15px;line-height:1.35;}
  a.card p{margin:0;font-size:13.5px;color:var(--text-dim);}
  a.card .go{display:flex;align-items:center;gap:6px;margin-top:10px;font-size:11px;color:var(--amber);border-top:1px dashed var(--line);padding-top:8px;}
  .flag{display:inline-block;font-size:10px;font-weight:700;padding:2px 6px;border-radius:3px;margin-bottom:8px;letter-spacing:.5px;}
  .flag.co{background:rgba(255,205,0,.15);color:#ffcd00;}
  .flag.tar{background:rgba(255,90,90,.15);color:#ff8a8a;}
  .flag.icf{background:rgba(255,255,255,.1);color:var(--text-dim);}
  footer{text-align:center;padding:26px 20px 36px;color:var(--text-dim);font-size:12px;border-top:4px dashed var(--line);}
</style>
</head>
<body>
<header>
  <h1>Boletín <span>Automotor</span></h1>
  <div class="tagline">Lanzamientos · Aranceles · Política de movilidad — Colombia &amp; mundo</div>
  <div class="status"><span class="dot"></span> Generado automáticamente el ${updatedAt}</div>
</header>
<main>${lanes}</main>
<footer>Fuentes: RSS públicos de medios automotrices y económicos. Se regenera cada 2 horas vía GitHub Actions. Sin IA involucrada en este proceso.</footer>
</body>
</html>`;
}

// ----------------------------------------------------------------------
// 4) Ejecutar
// ----------------------------------------------------------------------
async function main() {
  console.log(`Consultando ${FEEDS.length} feeds...`);
  const results = await Promise.all(FEEDS.map(fetchFeed));
  const allItems = results.flat();
  console.log(`Total de ítems crudos: ${allItems.length}`);

  const relevant = allItems.filter(isRelevant);
  console.log(`Ítems relevantes tras filtro: ${relevant.length}`);

  const byCategory = { lanzamientos: [], aranceles: [], colombia: [] };
  for (const item of relevant) {
    if (byCategory[item.category]) byCategory[item.category].push(item);
  }
  for (const cat of Object.keys(byCategory)) {
    byCategory[cat].sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate));
    byCategory[cat] = byCategory[cat].slice(0, MAX_ITEMS_PER_CATEGORY);
  }

  const updatedAt = new Date().toLocaleString('es-CO', { dateStyle: 'long', timeStyle: 'short' });
  const html = buildHtml(byCategory, updatedAt);
  writeFileSync('docs/index.html', html, 'utf8');
  console.log('✅ docs/index.html generado con éxito.');
}

main().catch(err => {
  console.error('Error fatal:', err);
  process.exit(1);
});
