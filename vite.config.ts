import { defineConfig, type Plugin } from 'vite';
import fs from 'node:fs';

// Publishes the proxy source (no secrets in it) next to the app, with a small copy page,
// so it can be pasted into Cloudflare from a phone even though the repo is private.
function proxySource(): Plugin {
  return {
    name: 'proxy-source',
    generateBundle() {
      const code = fs.readFileSync('proxy/worker.js', 'utf8');
      const esc = code.replace(/&/g, '&amp;').replace(/</g, '&lt;');
      this.emitFile({ type: 'asset', fileName: 'proxy/worker.js', source: code });
      this.emitFile({
        type: 'asset', fileName: 'proxy/index.html', source: `<!doctype html><html lang="sv"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Proxykod</title><style>body{margin:0;padding:16px;background:#0e1620;color:#e6edf2;font:15px system-ui,sans-serif}button{font:inherit;padding:12px 18px;border-radius:10px;border:0;background:#4fd1c5;color:#062;font-weight:600}pre{white-space:pre-wrap;word-break:break-word;font-size:11px;background:#16212d;padding:12px;border-radius:8px}</style>
<h1 style="font-size:20px">Kod till gbg-twin-proxy</h1><p>Tryck på knappen, gå till Cloudflare, välj <b>Edit code</b>, markera allt, klistra in och välj <b>Deploy</b>. Koden innehåller inga nycklar.</p>
<button id="b">Kopiera koden</button> <span id="s"></span><pre id="c">${esc}</pre>
<script>b.onclick=async()=>{try{await navigator.clipboard.writeText(c.textContent);s.textContent='Kopierad'}catch(e){const r=document.createRange();r.selectNodeContents(c);getSelection().removeAllRanges();getSelection().addRange(r);s.textContent='Markerad, kopiera manuellt'}}</script></html>`
      });
    }
  };
}

// Relative base so the build works on GitHub Pages under /<repo>/.
export default defineConfig({
  base: './',
  plugins: [proxySource()],
  build: { target: 'es2020', chunkSizeWarningLimit: 900 }
});
