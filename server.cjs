const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { fetchRecipePage } = require('./server/recipe-fetch.cjs');

const ROOT = __dirname;
const BODY_LIMIT = 8_192;
const MIME_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function sendJson(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    let body = '';
    request.setEncoding('utf8');
    request.on('data', chunk => {
      body += chunk;
      if (Buffer.byteLength(body) > BODY_LIMIT) {
        reject(Object.assign(new Error('The request is too large.'), { statusCode: 413 }));
        request.destroy();
      }
    });
    request.on('end', () => {
      try { resolve(JSON.parse(body || '{}')); }
      catch { reject(Object.assign(new Error('Send a JSON request containing a recipe URL.'), { statusCode: 400 })); }
    });
    request.on('error', reject);
  });
}

async function handleImport(request, response) {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return sendJson(response, 405, { error: 'Use POST to import a recipe URL.' });
  }
  try {
    const body = await readJson(request);
    if (typeof body.url !== 'string' || !body.url || body.url.length > 2_048) return sendJson(response, 400, { error: 'Enter a recipe URL no longer than 2,048 characters.' });
    const recipePage = await fetchRecipePage(body.url);
    return sendJson(response, 200, recipePage);
  } catch (error) {
    if (!response.headersSent && !response.writableEnded) sendJson(response, error.statusCode ?? 502, { error: error.message || 'Could not fetch that recipe page.' });
  }
}

function serveStatic(request, response) {
  let pathname;
  try { pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname); }
  catch { response.writeHead(400).end('Bad request'); return; }
  const target = path.resolve(ROOT, `.${pathname === '/' ? '/index.html' : pathname}`);
  if (target !== ROOT && !target.startsWith(`${ROOT}${path.sep}`)) { response.writeHead(403).end('Forbidden'); return; }
  fs.stat(target, (statError, stat) => {
    const file = !statError && stat.isDirectory() ? path.join(target, 'index.html') : target;
    fs.readFile(file, (readError, content) => {
      if (readError) { response.writeHead(404).end('Not found'); return; }
      response.writeHead(200, { 'Content-Type': MIME_TYPES[path.extname(file)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' });
      response.end(request.method === 'HEAD' ? undefined : content);
    });
  });
}

const server = http.createServer((request, response) => {
  const pathname = new URL(request.url, 'http://localhost').pathname;
  if (pathname === '/api/import-recipe') return void handleImport(request, response);
  if (request.method !== 'GET' && request.method !== 'HEAD') { response.writeHead(405, { Allow: 'GET, HEAD, POST' }).end('Method not allowed'); return; }
  serveStatic(request, response);
});

const port = Number(process.env.PORT) || 8000;
const host = process.env.HOST || '127.0.0.1';
server.listen(port, host, () => process.stdout.write(`MealPlanner ready at http://${host}:${port}\n`));
