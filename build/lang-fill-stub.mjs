/* A stand-in for the fill door, so the slice driver's failure paths can be proved without spending a
 * neuron. mode: full | empty | cap */
import http from 'node:http';
const mode = process.argv[2] || 'full';
const port = Number(process.argv[3] || 8791);
http.createServer((req, res) => {
  let b = '';
  req.on('data', (c) => (b += c));
  req.on('end', () => {
    if (mode === 'cap') { res.writeHead(429, { 'content-type': 'application/json' }); return res.end('{"error":"product_cap_reached"}'); }
    let keys = [];
    try { const p = JSON.parse(b).prompt || ''; keys = p.split('\n').filter((l) => /^[A-Za-z0-9_]+\s=\s/.test(l)).map((l) => l.split(' = ')[0]); } catch {}
    if (mode === 'empty') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ answer: 'I am sorry, I cannot help with that.', raw: {}, meta: { used: 1, cap: 300 } })); }
    const o = {}; for (const k of keys) o[k] = 'X-' + k;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ answer: '```json\n' + JSON.stringify(o) + '\n```', raw: {}, meta: { used: 1, cap: 300 } }));
  });
}).listen(port, '127.0.0.1', () => console.log('stub ' + mode + ' on ' + port));
