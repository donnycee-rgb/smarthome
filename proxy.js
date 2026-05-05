/**
 * proxy.js - Smart Home CORS Proxy
 * Forwards browser requests to the ESP32, adding CORS headers so the browser accepts them.
 * No npm install needed - uses only built-in Node.js modules.
 *
 * HOW TO RUN:
 *   1. Open a terminal in this project folder
 *   2. Run:  node proxy.js
 *   3. You should see "Proxy running on http://localhost:8080"
 *   4. Leave that terminal open, then open index.html with Live Server
 */

const http = require('http');
const url  = require('url');

const PORT = 8080;

const CORS = {
  'Access-Control-Allow-Origin':  '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function send(res, status, body) {
  res.writeHead(status, Object.assign({ 'Content-Type': 'application/json' }, CORS));
  res.end(JSON.stringify(body));
}

const server = http.createServer(function (req, res) {

  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS);
    res.end();
    return;
  }

  const parsed = url.parse(req.url, true);

  // Health check
  if (parsed.pathname === '/ping') {
    send(res, 200, { ok: true });
    return;
  }

  // Proxy: /proxy?ip=192.168.0.100&path=/status
  if (parsed.pathname === '/proxy') {
    const espIP   = parsed.query.ip;
    const espPath = parsed.query.path || '/';

    if (!espIP) {
      send(res, 400, { error: 'Missing ?ip= query param' });
      return;
    }

    const opts = {
      hostname: espIP,
      port:     80,
      path:     espPath,
      method:   'GET',
      timeout:  5000,
    };

    const pReq = http.request(opts, function (pRes) {
      let body = '';
      pRes.on('data', function (c) { body += c; });
      pRes.on('end', function () {
        const ct = pRes.headers['content-type'] || 'application/json';
        res.writeHead(pRes.statusCode, Object.assign({ 'Content-Type': ct }, CORS));
        res.end(body);
      });
    });

    pReq.on('timeout', function () {
      pReq.destroy();
      send(res, 504, { error: 'ESP32 timed out' });
    });

    pReq.on('error', function (err) {
      send(res, 502, { error: 'ESP32 unreachable: ' + err.message });
    });

    pReq.end();
    return;
  }

  send(res, 404, { error: 'Unknown route' });
});

// Handle port-already-in-use and other startup errors
server.on('error', function (err) {
  if (err.code === 'EADDRINUSE') {
    console.error('');
    console.error('ERROR: Port ' + PORT + ' is already in use.');
    console.error('Fix options:');
    console.error('  1. Close the other process using port ' + PORT + ', then re-run node proxy.js');
    console.error('  2. Or kill it from PowerShell:');
    console.error('       netstat -ano | findstr :' + PORT);
    console.error('       taskkill /PID <PID from above> /F');
    console.error('');
  } else {
    console.error('Server error:', err.message);
  }
  process.exit(1);
});

server.listen(PORT, '0.0.0.0', function () {
  console.log('');
  console.log('===========================================');
  console.log('  Smart Home Proxy running!');
  console.log('  http://localhost:' + PORT);
  console.log('===========================================');
  console.log('');
  console.log('  Keep this terminal open.');
  console.log('  Now open index.html with Live Server,');
  console.log('  enter your ESP32 IP, and click Link.');
  console.log('');
});