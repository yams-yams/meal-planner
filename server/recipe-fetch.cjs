const dns = require('node:dns/promises');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');

const MAX_BYTES = 4_000_000;
const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 15_000;

function isPublicIpv4(address) {
  const octets = address.split('.').map(Number);
  if (octets.length !== 4 || octets.some(value => !Number.isInteger(value) || value < 0 || value > 255)) return false;
  const [a, b, c] = octets;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && (b === 168 || (b === 0 && c === 0) || (b === 0 && c === 2) || (b === 88 && c === 99))) return false;
  if (a === 198 && ((b === 18 || b === 19) || (b === 51 && c === 100))) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  return true;
}

function isPublicAddress(address) {
  const family = net.isIP(address);
  if (family === 4) return isPublicIpv4(address);
  if (family !== 6) return false;
  const normalized = address.toLowerCase().split('%')[0];
  if (normalized.startsWith('::ffff:')) {
    const mapped = normalized.slice('::ffff:'.length);
    return net.isIP(mapped) === 4 && isPublicIpv4(mapped);
  }
  if (normalized === '::' || normalized === '::1') return false;
  if (/^(?:fc|fd|fe[89ab]|ff)/.test(normalized)) return false;
  // Global unicast uses 2000::/3. Exclude documentation and transition ranges.
  if (!/^[23]/.test(normalized) || normalized.startsWith('2001:db8:') || normalized.startsWith('2002:')) return false;
  return true;
}

function validateRequestUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw Object.assign(new Error('Enter a complete public recipe URL.'), { statusCode: 400 });
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw Object.assign(new Error('Only public http and https recipe links are supported.'), { statusCode: 400 });
  }
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw Object.assign(new Error('Local and private network addresses cannot be imported.'), { statusCode: 400 });
  }
  if (!hostname.includes('.') && net.isIP(hostname) === 0) {
    throw Object.assign(new Error('Enter a public recipe website address.'), { statusCode: 400 });
  }
  if (url.port && !['80', '443'].includes(url.port)) {
    throw Object.assign(new Error('Recipe links on custom ports are not supported.'), { statusCode: 400 });
  }
  url.hash = '';
  return url;
}

async function resolvePublicAddress(hostname) {
  hostname = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (net.isIP(hostname)) {
    if (!isPublicAddress(hostname)) throw Object.assign(new Error('Local and private network addresses cannot be imported.'), { statusCode: 400 });
    return { address: hostname, family: net.isIP(hostname) };
  }
  let records;
  try {
    records = await dns.lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw Object.assign(new Error('That recipe website could not be found.'), { statusCode: 422 });
  }
  if (!records.length || records.some(record => !isPublicAddress(record.address))) {
    throw Object.assign(new Error('Local and private network addresses cannot be imported.'), { statusCode: 400 });
  }
  return records[0];
}

function requestPage(url, address) {
  const transport = url.protocol === 'https:' ? https : http;
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (error) reject(error);
      else resolve(result);
    };
    const lookup = (_hostname, options, callback) => {
      if (options && options.all) callback(null, [{ address: address.address, family: address.family }]);
      else callback(null, address.address, address.family);
    };
    const request = transport.request(url, {
      method: 'GET',
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        'User-Agent': 'MealPlannerRecipeImporter/1.0',
      },
      lookup,
      ...(url.protocol === 'https:' && net.isIP(hostname) === 0 ? { servername: hostname } : {}),
    }, response => {
      const status = response.statusCode ?? 0;
      const location = response.headers.location;
      const contentType = response.headers['content-type'] ?? '';
      if ([301, 302, 303, 307, 308].includes(status) && location) {
        response.resume();
        finish(null, { status, location });
        return;
      }
      if (status !== 200) {
        response.resume();
        finish(Object.assign(new Error(`The recipe page returned ${status}.`), { statusCode: 422 }));
        return;
      }
      if (!/text\/html|application\/xhtml\+xml/i.test(contentType)) {
        response.resume();
        finish(Object.assign(new Error('This link did not return a recipe webpage.'), { statusCode: 422 }));
        return;
      }
      const declaredLength = Number(response.headers['content-length'] ?? 0);
      if (declaredLength > MAX_BYTES) {
        response.resume();
        finish(Object.assign(new Error('This recipe page is too large to import.'), { statusCode: 413 }));
        return;
      }
      const chunks = [];
      let bytes = 0;
      response.on('data', chunk => {
        bytes += chunk.length;
        if (bytes > MAX_BYTES) {
          response.destroy();
          finish(Object.assign(new Error('This recipe page is too large to import.'), { statusCode: 413 }));
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () => finish(null, { status, html: Buffer.concat(chunks).toString('utf8') }));
      response.on('error', error => finish(error));
    });
    request.on('error', error => finish(error));
    const timeout = setTimeout(() => request.destroy(Object.assign(new Error('The recipe page took too long to load.'), { statusCode: 504 })), TIMEOUT_MS);
    request.end();
  });
}

async function fetchRecipePage(value) {
  let url = validateRequestUrl(value);
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    const address = await resolvePublicAddress(url.hostname);
    const response = await requestPage(url, address);
    if (response.location) {
      if (redirects === MAX_REDIRECTS) throw Object.assign(new Error('The recipe page redirected too many times.'), { statusCode: 422 });
      url = validateRequestUrl(new URL(response.location, url).href);
      continue;
    }
    return { html: response.html, finalUrl: url.href };
  }
  throw Object.assign(new Error('The recipe page could not be imported.'), { statusCode: 422 });
}

module.exports = { fetchRecipePage };
