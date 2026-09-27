import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { matchesMagicBytes, mediaTypeForMime, validateMediaFile } from './media-validation';

describe('mediaTypeForMime', () => {
  it('map đúng 6 MIME cho phép, bỏ originalname', () => {
    assert.equal(mediaTypeForMime('image/png')?.extension, '.png');
    assert.equal(mediaTypeForMime('audio/mpeg')?.extension, '.mp3');
    assert.equal(mediaTypeForMime('image/svg+xml'), null);
    assert.equal(mediaTypeForMime('text/html'), null);
    assert.equal(mediaTypeForMime(undefined), null);
  });
});

describe('matchesMagicBytes', () => {
  it('nhận đúng PNG/JPEG/WEBP/WAV/OGG/MP3 thật', () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
    const webp = Buffer.concat([Buffer.from('RIFF', 'ascii'), Buffer.alloc(4), Buffer.from('WEBP', 'ascii')]);
    const wav = Buffer.concat([Buffer.from('RIFF', 'ascii'), Buffer.alloc(4), Buffer.from('WAVE', 'ascii')]);
    const ogg = Buffer.from('OggS........', 'ascii');
    const mp3id3 = Buffer.from('ID3.........', 'ascii');
    const mp3frame = Buffer.from([0xff, 0xfb, 0x90, 0x00]);
    assert.equal(matchesMagicBytes(png, 'image/png'), true);
    assert.equal(matchesMagicBytes(jpg, 'image/jpeg'), true);
    assert.equal(matchesMagicBytes(webp, 'image/webp'), true);
    assert.equal(matchesMagicBytes(wav, 'audio/wav'), true);
    assert.equal(matchesMagicBytes(ogg, 'audio/ogg'), true);
    assert.equal(matchesMagicBytes(mp3id3, 'audio/mpeg'), true);
    assert.equal(matchesMagicBytes(mp3frame, 'audio/mpeg'), true);
  });

  it('chặn SVG/HTML đội lốt image/png (vector XSS)', () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const html = Buffer.from('<html><script>alert(1)</script></html>');
    assert.equal(matchesMagicBytes(svg, 'image/png'), false);
    assert.equal(matchesMagicBytes(html, 'image/png'), false);
    assert.equal(matchesMagicBytes(svg, 'image/jpeg'), false);
  });

  it('buffer rỗng coi như sai', () => {
    assert.equal(matchesMagicBytes(Buffer.alloc(0), 'image/png'), false);
  });
});

describe('validateMediaFile', () => {
  it('từ chối MIME lạ và file trống', () => {
    assert.equal(validateMediaFile(undefined).ok, false);
    assert.equal(validateMediaFile({ mimetype: 'image/svg+xml', buffer: Buffer.from('x') }).ok, false);
    assert.equal(validateMediaFile({ mimetype: 'image/png', buffer: Buffer.alloc(0) }).ok, false);
  });
});
