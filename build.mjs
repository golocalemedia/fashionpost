// Fashionpost build: fashion headlines from publishers' RSS feeds -> one static page plus simple text pages.
// Run: node build.mjs   (Node 18+; no packages needed). Writes dist/index.html, dist/rss.xml and the About/Contact/Privacy/Grievance pages.
import fs from 'node:fs';
const cfg = JSON.parse(fs.readFileSync(new URL('./feeds.json', import.meta.url)));
const S = cfg.site, base = S.url.replace(/\/$/, '');
const dec = s => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
  .replace(/&#8217;|&rsquo;/g, '’').replace(/&#8216;|&lsquo;/g, '‘').replace(/&#8220;|&ldquo;/g, '“').replace(/&#8221;|&rdquo;/g, '”').replace(/&#8211;|&ndash;/g, '–').replace(/&#8212;|&mdash;/g, '—').replace(/&#8230;|&hellip;/g, '…').replace(/&nbsp;/g, ' ')
  .replace(/\s+/g, ' ').trim();
const tag = (x, n) => { const m = x.match(new RegExp(`<${n}[^>]*>([\\s\\S]*?)</${n}>`, 'i')); return m ? dec(m[1]) : ''; };
const blocks = (x, n) => x.match(new RegExp(`<${n}[\\s>][\\s\\S]*?</${n}>`, 'gi')) || [];
const get = async url => { const r = await fetch(url, { headers: { 'user-agent': 'FashionpostBot/1.0 (+' + base + ')' }, signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); };
const okUrl = u => /^https:\/\//.test(u);
const norm = t => ' ' + t.toLowerCase().replace(/[’']/g, "'").replace(/[^\p{L}\p{N}'$]+/gu, ' ') + ' ';
const has = (s, words) => (words || []).some(w => s.includes(' ' + norm(w).trim() + ' '));
// betting and gambling filter: Google restricts this content on ad-supported sites
const BET_WORDS = /\b(bet|bets|betting|bettor|odds|wager\w*|gambl\w*|casino\w*|sportsbook\w*|bookmaker\w*|bookie\w*|satta|matka|lotter(y|ies)|jackpot|poker|roulette|slot machines?)\b/i;
const BET_SITES = /(sportsgambler|oddschecker|betway|bet365|1xbet|parimatch|dafabet|stake\.com|fairplay|lotus365|mostbet|10cric|4rabet|melbet|betfair|casino|gambl|betting|lottery)/i;
const isBet = (...xs) => xs.some(x => x && (BET_WORDS.test(x) || BET_SITES.test(x)));
const skip = t => has(norm(t), cfg.skipWords);
// free stock pictures (Unsplash License): picked by topic, then by section
const SI = cfg.stockImages;
const stockFor = (c, title) => {
  if (!SI) return '';
  const s = norm(title);
  const t = (SI.byTopic || []).find(x => has(s, x.words));
  const ids = (t && t.ids) || (SI.byCategory || {})[c] || [];
  if (!ids.length) return '';
  const h = [...title].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
  return SI.base + ids[h % ids.length] + SI.params;
};
const key = t => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').slice(0, 60);
// section for a headline: words under moveTo move it; otherwise it stays in its feed's section. Words under alsoIn list it in more sections.
const route = (feedCat, t) => {
  const s = norm(t);
  let c = feedCat;
  for (const [k, words] of Object.entries(cfg.moveTo || {})) if (has(s, words)) { c = k; break; }
  const also = Object.entries(cfg.alsoIn || {}).filter(([k, words]) => k !== c && has(s, words)).map(([k]) => k);
  return [c, also];
};

// 1. Publisher feeds: headline + link + date only
const heads = []; let okFeeds = 0;
for (const f of cfg.feeds) {
  if (!okUrl(f.url)) continue;
  try {
    const xml = await get(f.url); let n = 0;
    for (const it of [...blocks(xml, 'item'), ...blocks(xml, 'entry')]) {
      const t = tag(it, 'title'); const u = (tag(it, 'link') || (it.match(/<link[^>]*href="([^"]+)"/i) || [])[1] || '').replace(/&amp;/g, '&');
      const d = new Date(tag(it, 'pubDate') || tag(it, 'published') || tag(it, 'updated') || tag(it, 'dc:date') || Date.now());
      if (!t || !okUrl(u) || isBet(t, u) || skip(t)) continue;
      if (f.onlyFashion && !has(norm(t), cfg.fashionWords)) continue;
      if (Date.now() - d > 1000 * 36e5) continue; // older than ~6 weeks
      const [c, also] = route(f.cat, t);
      heads.push({ c, also, t, s: f.source, u, d: isNaN(d) ? new Date() : d, img: stockFor(c, t) }); n++;
    }
    okFeeds++; console.log('feed ok', f.source, f.cat, n);
  } catch (e) { console.error('feed failed', f.source, f.url, e.message); }
}
const seen = new Set(); const per = {};
const kept = heads.sort((a, b) => b.d - a.d).filter(x => {
  const k = key(x.t); if (seen.has(k)) return false; seen.add(k);
  per[x.c] = (per[x.c] || 0) + 1; return per[x.c] <= cfg.perCategory;
});

// 2. Photos of named adult public figures: free-licence pictures from Wikimedia Commons, with a credit line
const PP = (cfg.peoplePhotos && cfg.peoplePhotos.people) || [];
const personIn = text => { const s = norm(text); let best = null, at = 1e9;
  for (const p of PP) for (const n of p.names) { const i = s.indexOf(' ' + norm(n).trim() + ' '); if (i >= 0 && i < at) { at = i; best = p; } }
  return best; };
const WM_UA = { 'user-agent': 'FashionpostBot/1.0 (' + base + '; ' + S.contactEmail + ')' };
const wmJson = async url => (await fetch(url, { headers: WM_UA, signal: AbortSignal.timeout(15000) })).json();
const FREE = /^(cc0|public domain|pd\b|pd-|cc[ -]by(-sa)?[ -]\d)/i;
const strip = h => String(h || '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();
const photoCache = new Map();
const photoOf = async p => {
  if (photoCache.has(p.wiki)) return photoCache.get(p.wiki);
  let out = null;
  try {
    const w = await wmJson('https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1&prop=pageimages&piprop=name&pilicense=free&titles=' + encodeURIComponent(p.wiki));
    const file = w && w.query && w.query.pages && w.query.pages[0] && w.query.pages[0].pageimage;
    if (file) {
      const c = await wmJson('https://commons.wikimedia.org/w/api.php?action=query&format=json&formatversion=2&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=800&titles=' + encodeURIComponent('File:' + file));
      const ii = c && c.query && c.query.pages && c.query.pages[0] && c.query.pages[0].imageinfo && c.query.pages[0].imageinfo[0];
      const m = (ii && ii.extmetadata) || {};
      const lic = strip(m.LicenseShortName && m.LicenseShortName.value);
      const artist = strip(m.Artist && m.Artist.value).slice(0, 60);
      const nonFree = String(m.NonFree && m.NonFree.value).toLowerCase() === 'true';
      const pd = /^(cc0|public domain|pd)/i.test(lic);
      const url = ii && (ii.thumburl || ii.url);
      if (url && okUrl(url) && !nonFree && FREE.test(lic) && !/\b(nc|nd)\b/i.test(lic) && (artist || pd))
        out = { img: url, cr: 'Photo: ' + (artist ? artist + ', ' : '') + lic + ', Wikimedia Commons' };
    }
  } catch (e) { console.error('people photo failed', p.wiki, e.message); }
  photoCache.set(p.wiki, out); return out;
};
if (PP.length) {
  for (const x of kept) { const p = personIn(x.t); if (p) { const ph = await photoOf(p); if (ph) { x.img = ph.img; x.cr = ph.cr; } } }
  console.log(`people photos: ${[...photoCache.values()].filter(Boolean).length} of ${photoCache.size} matched names`);
}

// if every source failed, stop so the last good version stays live
if (!kept.length) { console.error('no headlines fetched; keeping the live site as it is'); process.exit(1); }

const ist = new Date(Date.now() + 5.5 * 36e5);
const snap = ist.toUTCString().slice(5, 16) + ', ' + ist.toISOString().slice(11, 16) + ' IST';
const js = o => JSON.stringify(o).replace(/</g, '\\u003c');
const data = `const SNAP=${js(snap)};\nconst ST=${js(kept.map(x => [x.c, x.t, x.s, x.u, x.img, x.cr || '', x.also.join(','), x.d.toISOString()]))};`;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// plain list for search engines and readers without JavaScript
const noscript = '<noscript><h2>Latest fashion headlines</h2><ul>' + kept.map(x => `<li><a href="${esc(x.u)}">${esc(x.t)}</a> (${esc(x.s)})</li>`).join('') + '</ul></noscript>';
const html = fs.readFileSync(new URL('./template.html', import.meta.url), 'utf8')
  .replace('/*DATA*/', data).replace('<div id="feed" aria-live="polite"></div>', '<div id="feed" aria-live="polite">' + noscript + '</div>');
const head = `<link rel="canonical" href="${base}/">
<meta property="og:type" content="website"><meta property="og:site_name" content="${esc(S.name)}">
<meta property="og:title" content="${esc(S.name)}: World Fashion Trends, Live"><meta property="og:url" content="${base}/">
<meta property="og:description" content="${esc(S.tagline)}"><meta name="twitter:card" content="summary">
<link rel="alternate" type="application/rss+xml" title="${esc(S.name)}" href="${base}/rss.xml">`;
// Google Ad Manager (GPT): one slot per ad box; the leaderboard swaps to 320x50 on phones; ads refresh when a reader opens another section
const ads = cfg.ads && /^\d+$/.test(cfg.ads.network || '') ? cfg.ads : null;
const v = id => 's_' + id.replace(/\W/g, '_');
const adHead = ads ? `<script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js" crossorigin="anonymous"></script>
<script>window.googletag=window.googletag||{cmd:[]};googletag.cmd.push(function(){var lb=googletag.sizeMapping().addSize([761,0],[[728,90]]).addSize([0,0],[[320,50]]).build();
${Object.entries(ads.units).map(([id, u]) => `var ${v(id)}=googletag.defineSlot(${JSON.stringify('/' + ads.network + '/' + u.unit)},${JSON.stringify(u.sizes)},${JSON.stringify(id)});if(${v(id)}){${id === 'ad-leaderboard' ? `${v(id)}.defineSizeMapping(lb);` : ''}${v(id)}.addService(googletag.pubads());}`).join('\n')}
googletag.pubads().enableSingleRequest();googletag.enableServices();});</script>` : '';
const adBody = ads ? `<script>googletag.cmd.push(function(){${Object.keys(ads.units).map(id => `googletag.display(${JSON.stringify(id)});`).join('')}});addEventListener('hashchange',function(){googletag.cmd.push(function(){googletag.pubads().refresh()})});</script>` : '';
let withAds = html.replace('<!--ADS-HEAD-->', adHead).replace('<!--ADS-BODY-->', adBody);
if (ads) for (const id of Object.keys(ads.units)) withAds = withAds.replace(new RegExp(`(<div class="ad-box [^"]*)" id="${id}">[\\s\\S]*?</div>`), `$1 live" id="${id}"></div>`);
const publisherKnown = S.publisher && !/^PASTE/.test(S.publisher);
const by = publisherKnown ? `, published by ${esc(S.publisher)}` : '';
const page = withAds.replace('</title>', '</title>\n' + head)
  .replace(/<a href="#about">About<\/a><a href="#about">Advertise with us<\/a><a href="#about">Grievances<\/a><a href="#about">Privacy<\/a>/,
    '<a href="/about.html">About</a><a href="/contact.html">Advertise with us</a><a href="/grievance.html">Grievances</a><a href="/privacy.html">Privacy</a>')
  .replace(/<p class="note" id="about">[\s\S]*?<\/p>/, () => `<p class="note" id="about">© ${new Date().getFullYear()} ${esc(S.name)}${by}. Every headline links to the publisher that reported it. Pictures are representative stock photos from Unsplash, or free-licence photos from Wikimedia Commons credited on the photo.</p>`);
fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('dist/index.html', page);
// simple text pages: About, Contact, Privacy, Grievances (IT Rules 2021). Review with a lawyer before launch.
const shell = (t, f, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${t} | ${esc(S.name)}</title><link rel="canonical" href="${base}/${f}.html"><style>body{font:17px/1.6 system-ui,sans-serif;max-width:720px;margin:0 auto;padding:24px;color:#16161a;background:#faf8f5}a{color:#8c1d4f}h1{font-family:Georgia,serif;font-weight:600}@media(prefers-color-scheme:dark){body{color:#ece9e4;background:#121214}a{color:#f4a6c6}}</style></head><body><p><a href="/">← ${esc(S.name)} home</a></p><h1>${t}</h1>${body}</body></html>`;
const runBy = publisherKnown ? `<p>${esc(S.name)} is published by ${esc(S.publisher)}, ${esc(S.city)}.</p>` : '';
const pages = {
  about: ['About', `${runBy}<p>${esc(S.name)} brings together the fashion headlines the world is reading: clothing, haircuts, celebrity style, runway shows, streetwear, beauty and Indian wear, for women, men and kids. Headlines come from publishers' public RSS feeds and refresh every 15 minutes. We publish headlines only; every headline links to the publisher that reported it.</p><p>Pictures are representative stock photos from Unsplash, used under the Unsplash License. They are not photos of the events in the headlines. Where a headline names a well-known adult public figure, we may show a free-licence photo of that person from Wikimedia Commons, with the photographer and licence shown on the photo.</p>`],
  contact: ['Contact', `<p>For advertising, partnerships or corrections, write to <a href="mailto:${esc(S.contactEmail)}">${esc(S.contactEmail)}</a>.</p>`],
  privacy: ['Privacy', `<p>${esc(S.name)} needs no account. Your browser remembers which headlines you have opened, on your device only. We use advertising partners who may set cookies to show and measure ads; their own privacy policies apply. Questions: <a href="mailto:${esc(S.contactEmail)}">${esc(S.contactEmail)}</a>.</p>`],
  grievance: ['Grievances', `<p>Under the Information Technology (Intermediary Guidelines and Digital Media Ethics Code) Rules, 2021, you can raise a complaint about content on ${esc(S.name)} by writing to us.</p><p>${S.grievanceOfficer ? `<b>Name:</b> ${esc(S.grievanceOfficer)}<br>` : ''}<b>Email:</b> <a href="mailto:${esc(S.contactEmail)}">${esc(S.contactEmail)}</a><br><b>Address:</b> ${publisherKnown ? esc(S.publisher) + ', ' : ''}${esc(S.city)}</p><p>We acknowledge complaints within 24 hours and resolve them within 15 days.</p>`]
};
for (const [f, [t, b]] of Object.entries(pages)) fs.writeFileSync(`dist/${f}.html`, shell(t, f, b));
fs.writeFileSync('dist/robots.txt', `User-agent: *\nAllow: /\nSitemap: ${base}/sitemap.xml\n`);
const today = new Date().toISOString().slice(0, 10);
fs.writeFileSync('dist/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">` +
  ['', ...Object.keys(pages).map(f => f + '.html')].map(u => `<url><loc>${base}/${u}</loc><lastmod>${today}</lastmod></url>`).join('') + '</urlset>');
fs.writeFileSync('dist/ads.txt', (cfg.adsTxt || []).join('\n') + '\n');
fs.writeFileSync('dist/rss.xml', `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${esc(S.name)}</title><link>${base}/</link><description>${esc(S.tagline)}</description>` +
  kept.slice(0, 50).map(x => `<item><title>${esc(x.t)}</title><link>${esc(x.u)}</link><pubDate>${x.d.toUTCString()}</pubDate></item>`).join('') + '</channel></rss>');
console.log(`built ${kept.length} headlines from ${okFeeds} of ${cfg.feeds.filter(f => okUrl(f.url)).length} feeds`);
