import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');
const assetsDir = path.join(root, 'assets');
const scriptsDir = path.join(root, 'scripts');

let chrome;
const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/generate.html') {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(fs.readFileSync(path.join(scriptsDir, 'generate.html')));
    return;
  }
  if (req.method === 'GET' && req.url === '/mp4-muxer.js') {
    res.writeHead(200, { 'content-type': 'application/javascript' });
    res.end(fs.readFileSync(path.join(scriptsDir, 'mp4-muxer.js')));
    return;
  }
  if (req.method === 'POST' && req.url === '/upload-mp4') {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const buf = Buffer.concat(chunks);
      const outPath = path.join(assetsDir, 'drone-building.mp4');
      fs.writeFileSync(outPath, buf);
      console.log(`Saved MP4: ${outPath} (${(buf.length / (1024 * 1024)).toFixed(2)} MB)`);
      res.end('ok');
    });
    return;
  }
  if (req.method === 'POST' && req.url === '/upload-meta') {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const metaPath = path.join(assetsDir, 'hotspots.json');
      fs.writeFileSync(metaPath, JSON.stringify(payload.hotspots, null, 2));
      console.log(`Saved hotspots: ${metaPath} (${payload.hotspots.hotspots.length} landmarks)`);
      for (const [name, dataUrl] of Object.entries(payload.previews || {})) {
        const base64 = dataUrl.split(',')[1];
        fs.writeFileSync(path.join(scriptsDir, `${name}.png`), Buffer.from(base64, 'base64'));
      }
      res.end('ok');
      setTimeout(() => {
        chrome?.kill();
        server.close();
        process.exit(0);
      }, 150);
    });
    return;
  }
  res.writeHead(404);
  res.end('not found');
});

server.listen(0, '127.0.0.1', () => {
  const port = server.address().port;
  const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  console.log(`Launching headless Chrome on port ${port}...`);
  chrome = spawn(chromePath, [
    '--headless=new',
    '--disable-gpu-sandbox',
    '--no-sandbox',
    `http://127.0.0.1:${port}/generate.html`,
  ], { stdio: 'ignore' });
  setTimeout(() => {
    console.error('Render timed out');
    chrome?.kill();
    process.exit(1);
  }, 60000);
});
