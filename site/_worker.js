// Ponte do Quiz SEO MBRF (Cloudflare Pages, modo avançado).
// O celular fala só com este site; daqui o Cloudflare fala com o Firebase.
// Assim o quiz funciona mesmo em redes que bloqueiam o endereço do Firebase.
const FB = 'https://quiz-mbrf-novo-default-rtdb.firebaseio.com';
// Só estes caminhos do banco podem passar pela ponte
const PERMITIDOS = /^(users|admins|visual|levelNames|scoreConfig|timerConfig|customPrompt|_notify|_ping|seasons)(\/[^.#$\[\]]+)*$/;
const MAX_CORPO = 2 * 1024 * 1024;

function enc(p) { return p.split('/').map(encodeURIComponent).join('/'); }
function resposta(corpo, status, extra) {
  return new Response(corpo, { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-mbrf-bridge': '1', ...(extra || {}) } });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Várias leituras pequenas numa chamada só (configurações)
    if (url.pathname === '/fbp-batch') {
      const caminhos = url.searchParams.getAll('p').map(p => p.replace(/^\/+|\/+$/g, '')).filter(p => PERMITIDOS.test(p)).slice(0, 12);
      const textos = await Promise.all(caminhos.map(p =>
        fetch(FB + '/' + enc(p) + '.json').then(r => r.ok ? r.text() : 'null').catch(() => 'null')));
      const corpo = '{' + caminhos.map((p, i) => JSON.stringify(p) + ':' + (textos[i] || 'null')).join(',') + '}';
      return resposta(corpo, 200);
    }

    if (url.pathname.startsWith('/fbp/')) {
      let p;
      try { p = decodeURIComponent(url.pathname.slice(5)); } catch (e) { return resposta('{"error":"caminho inválido"}', 400); }
      if (!p.endsWith('.json')) return resposta('{"error":"caminho inválido"}', 400);
      p = p.slice(0, -5).replace(/^\/+|\/+$/g, '');
      if (!PERMITIDOS.test(p)) return resposta('{"error":"caminho não permitido"}', 403);

      const metodo = request.method;
      if (!['GET', 'PUT', 'PATCH', 'DELETE'].includes(metodo)) return resposta('{"error":"método não permitido"}', 405);

      const aoVivo = metodo === 'GET' && (request.headers.get('accept') || '').includes('text/event-stream');
      const init = { method: metodo, headers: {} };
      if (aoVivo) init.headers['Accept'] = 'text/event-stream';
      if (metodo === 'PUT' || metodo === 'PATCH') {
        const corpo = await request.text();
        if (corpo.length > MAX_CORPO) return resposta('{"error":"dados grandes demais"}', 413);
        init.body = corpo;
        init.headers['Content-Type'] = 'application/json';
      }

      let up;
      try { up = await fetch(FB + '/' + enc(p) + '.json', init); }
      catch (e) { return resposta('{"error":"banco indisponível"}', 502); }

      if (aoVivo) {
        // Repassa o streaming do Firebase sem mexer nos dados (não gasta processamento)
        return new Response(up.body, { status: up.status, headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no', 'x-mbrf-bridge': '1' } });
      }
      return new Response(up.body, { status: up.status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-mbrf-bridge': '1' } });
    }

    // Todo o resto é o site normal (index.html)
    return env.ASSETS.fetch(request);
  }
};
