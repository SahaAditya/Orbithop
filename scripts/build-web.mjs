// Builds www/ for the Android app: the same game files, minus the YouTube Playables SDK
// script (the app has no YouTube host, and the app must not depend on the network to start).
import { mkdirSync, readFileSync, writeFileSync, copyFileSync, rmSync, readdirSync } from 'node:fs';

const OUT = 'www';
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT + '/js', { recursive: true });

const html = readFileSync('index.html', 'utf8');
const sdk = /\s*<!--[^>]*Playables SDK[^>]*-->\s*\n?\s*<script src="https:\/\/www\.youtube\.com\/game_api\/v1"><\/script>/;
if (!sdk.test(html)) throw new Error('YouTube SDK tag not found in index.html');
writeFileSync(OUT + '/index.html', html.replace(sdk, ''));

for (const f of readdirSync('js')) if (f.endsWith('.js')) copyFileSync('js/' + f, OUT + '/js/' + f);
console.log('www/ built:', readdirSync(OUT + '/js').join(', '));
