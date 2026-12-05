import express from 'express';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

// Static display host only. Scene writes and execution belong to FormaRust.
const root = fileURLToPath(new URL('../', import.meta.url));
const app = express();
app.disable('x-powered-by');
app.use('/api', (_req, res) => res.status(410).json({error: 'OI no longer owns scene or execution APIs. Connect to FormaRust.'}));
app.use(express.static(resolve(root, 'dist')));
app.get('/{*path}', (_req, res) => res.sendFile(resolve(root, 'dist/index.html')));
app.listen(Number(process.env.PORT || 8787), '127.0.0.1', () => console.log(`OpenIndustries viewer: http://127.0.0.1:${process.env.PORT || 8787}`));
