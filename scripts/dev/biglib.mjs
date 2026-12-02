import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire('/home/claude/surco/package.json');
const { File, Picture, PictureType, TagTypes } = await import('/home/claude/surco/node_modules/node-taglib-sharp/dist/index.js').catch(() => require('node-taglib-sharp'));
const root = '/tmp/big/Musica';
const ALBUMS = Number(process.argv[2] || 300), TRACKS = 15;
let n = 0;
const t0 = Date.now();
for (let a = 0; a < ALBUMS; a++) {
  const artist = `Artista ${String(a % 120).padStart(3, '0')}`;
  const album = `Álbum ${a}`;
  const dir = path.join(root, `${artist} - ${album}`);
  fs.mkdirSync(dir, { recursive: true });
  const ext = a % 3 === 0 ? 'mp3' : 'flac';
  for (let k = 1; k <= TRACKS; k++) {
    const f = path.join(dir, `${String(k).padStart(2, '0')} Tema ${k}.${ext}`);
    fs.copyFileSync(`/tmp/big/base/a.${ext}`, f);
    const file = File.createFromPath(f);
    file.getTag(ext === 'mp3' ? TagTypes.Id3v2 : TagTypes.Xiph, true);
    const tag = file.tag;
    tag.title = `Tema ${k}`; tag.performers = [artist]; tag.albumArtists = [artist]; tag.album = album;
    tag.year = 1970 + (a % 50); tag.genres = [['Rock', 'Pop', 'Jazz', 'Folk'][a % 4]]; tag.track = k; tag.trackCount = TRACKS;
    if (k === 1 || a % 2 === 0) { const p = Picture.fromPath(`/tmp/big/base/c${a % 10}.jpg`); p.type = PictureType.FrontCover; tag.pictures = [p]; }
    file.save(); file.dispose(); n++;
  }
}
console.log(n, 'archivos en', (Date.now() - t0) / 1000, 's');
