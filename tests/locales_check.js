const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'locales.js'), 'utf8');
const { STRINGS, LANGS } = new Function(src + '; return { STRINGS, LANGS };')();
const en = Object.keys(STRINGS.en); let ok = true;
const ph = (s) => (s.match(/\{\w+\}/g) || []).sort().join(',');
for (const [code] of LANGS) {
  const L = STRINGS[code]; if (!L) { console.log('missing locale', code); ok = false; continue; }
  const miss = en.filter(k => !(k in L)), extra = Object.keys(L).filter(k => !(k in STRINGS.en));
  const badPh = en.filter(k => k in L && ph(L[k]) !== ph(STRINGS.en[k]));
  if (miss.length || extra.length || badPh.length) { ok = false; console.log(code, { miss, extra, badPh }); }
}
// every t('key') used in core exists in en
const core = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'core.js'), 'utf8');
const used = new Set([...core.matchAll(/\bt\('([a-zA-Z]+)'\s*[,)]/g)].map(m => m[1]));
const dyn = ['dD','dC','dS','left','center','right','stDefault','stMinimal','stThree','stZebra', ...['gray','red','orange','yellow','green','blue','purple','pink'].map(c=>'c'+c[0].toUpperCase()+c.slice(1))];
for (const k of [...used, ...dyn]) if (!(k in STRINGS.en)) { ok = false; console.log('undefined key', k); }
const unused = en.filter(k => !used.has(k) && !dyn.includes(k)); if (unused.length) console.log('unused keys (info):', unused);
console.log(ok ? `locales ok: ${LANGS.length} languages x ${en.length} keys` : 'LOCALE PROBLEMS'); process.exit(ok ? 0 : 1);
