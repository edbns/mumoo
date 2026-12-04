import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sniffPictureType, withPictureType } from '../src/picture-type.mjs';

const bytes = (...parts) => new Uint8Array(parts.flatMap(part => (typeof part === 'string' ? [...part].map(c => c.charCodeAt(0)) : part)));

test('a photo or video is known by its first bytes, never its name', () => {
  assert.equal(sniffPictureType(bytes([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg');
  assert.equal(sniffPictureType(bytes([0x89], 'PNG\r\n\x1a\n')), 'image/png');
  assert.equal(sniffPictureType(bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 ')), 'image/webp');
  assert.equal(sniffPictureType(bytes('GIF89a')), 'image/gif');
  assert.equal(sniffPictureType(bytes([0, 0, 0, 0x20], 'ftypisom')), 'video/mp4');
  assert.equal(sniffPictureType(bytes([0, 0, 0, 0x14], 'ftypqt  ')), 'video/quicktime');
  assert.equal(sniffPictureType(bytes([0x1a, 0x45, 0xdf, 0xa3])), 'video/webm');
  assert.equal(sniffPictureType(bytes('ID3\x04')), null);
  assert.equal(sniffPictureType(bytes('<html>')), null);
});

test('a video an app handed over without a type gets one from its bytes; a file with a type is left as it is', async () => {
  const mp4 = bytes([0, 0, 0, 0x20], 'ftypisom', [0, 0, 0, 0]);
  const typed = await withPictureType(new File([mp4], 'ReactNativeBlobUtilTmp_iizhd3.mp4'));
  assert.equal(typed.type, 'video/mp4');
  assert.equal(typed.name, 'ReactNativeBlobUtilTmp_iizhd3.mp4');
  assert.equal(typed.size, mp4.length);
  assert.equal((await withPictureType(new File([mp4], 'x.bin', { type: 'application/octet-stream' }))).type, 'video/mp4');
  const photo = new File([mp4], 'a.jpg', { type: 'image/jpeg' });
  assert.equal(await withPictureType(photo), photo);
  assert.equal((await withPictureType(new File([bytes('hello')], 'a.mp4'))).type, '', 'a file that is no picture stays without a type, and is refused');
});

test('both ways in give a file its type first, and the phone tells refused files once per reason', () => {
  const phone = readFileSync(new URL('../src/phone/main.tsx', import.meta.url), 'utf8');
  assert.match(phone, /await Promise\.all\(picked\.map\(withPictureType\)\)/);
  assert.match(phone, /`Sent \$\{state\.count\} of /);
  assert.match(phone, /\{count\} not sent\. \{reason\}/);
  assert.doesNotMatch(phone, /\$\{item\.file\.name\}: /);
  assert.match(readFileSync(new URL('../src/uploads.ts', import.meta.url), 'utf8'), /const file = await withPictureType\(picked\);/);
});
