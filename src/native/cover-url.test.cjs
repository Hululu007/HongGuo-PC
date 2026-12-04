const assert = require('node:assert/strict');
const test = require('node:test');
const { compatibleCoverUrl } = require('./cover-url');

const HEIC = 'https://p3-reading-sign.fqnovelpic.com/novel-pic/5930410e407b8b98afef51fa4009afcc'
  + '~tplv-81nmtwyey9-superreso-aifit:1200:0.heic?lk3s=253f70db&x-expires=1801544716';

test('a novel-pic HEIC cover resolves to its verified JPEG variant', () => {
  assert.equal(compatibleCoverUrl(HEIC),
    'https://p3-novel.byteimg.com/novel-pic/5930410e407b8b98afef51fa4009afcc~tplv-shrink:640:0.image');
});

test('already decodable covers pass through untouched', () => {
  assert.equal(compatibleCoverUrl('https://img.example/a.jpg'), 'https://img.example/a.jpg');
  assert.equal(compatibleCoverUrl('  http://img.example/b.png  '), 'http://img.example/b.png');
});

test('a HEIC cover without a known JPEG sibling is dropped, never handed to Chromium', () => {
  assert.equal(compatibleCoverUrl('https://img.example/a.heic?x=1'), '');
  // No template suffix means there is no verified sibling object to ask for.
  assert.equal(compatibleCoverUrl('https://p3-reading-sign.fqnovelpic.com/novel-pic/plain.heic'), '');
  // Only the whitelisted object hosts are rewritten.
  assert.equal(compatibleCoverUrl('https://evil.example/novel-pic/x~tplv-a.heic'), '');
});

test('non-URL and non-http values never reach an <img src>', () => {
  assert.equal(compatibleCoverUrl('javascript:alert(1)'), '');
  assert.equal(compatibleCoverUrl(''), '');
  assert.equal(compatibleCoverUrl(null), '');
  assert.equal(compatibleCoverUrl(undefined), '');
  assert.equal(compatibleCoverUrl('data:image/png;base64,AAAA'), '');
});
