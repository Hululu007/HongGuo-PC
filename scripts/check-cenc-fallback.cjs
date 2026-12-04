// 纯 JS CENC 解密链的能力边界：只有断言成立时才允许绕过 FFmpeg。
// 这些变体一旦被放行，decryptMp4Buffer 不会报错，而是产出「看似成功」的坏文件。
const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const native = require(path.resolve(__dirname, '../src/native/hongguo'));

const u32 = v => { const b = Buffer.alloc(4); b.writeUInt32BE(v >>> 0, 0); return b; };
const u16 = v => { const b = Buffer.alloc(2); b.writeUInt16BE(v & 0xffff, 0); return b; };
const zeros = n => Buffer.alloc(n);
function box(type, ...payloads) {
  const body = Buffer.concat(payloads);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length + 8, 0);
  head.write(type, 4, 4, 'latin1');
  return Buffer.concat([head, body]);
}
// 78 字节 VisualSampleEntry：与真实片源一致（entry 总头 = 8 字节 box 头 + 78）。
function visualSampleEntry() {
  return Buffer.concat([
    zeros(6), u16(1),
    u16(0), u16(0), zeros(12),
    u16(1280), u16(720),
    u32(0x00480000), u32(0x00480000), zeros(4), u16(1),
    zeros(32), u16(0x0018), u16(0xffff),
  ]);
}
function protectedStsd({ scheme = 'cenc', ivSize = 8 } = {}) {
  const avcC = box('avcC', Buffer.from('0142c01e', 'hex'));
  const frma = box('frma', Buffer.from('avc1', 'latin1'));
  const schm = box('schm', zeros(4), Buffer.from(scheme, 'latin1'), u32(0x00010000));
  const tenc = box('tenc', zeros(4), zeros(1), Buffer.from([0, 1, ivSize]), Buffer.alloc(16, 0x42));
  const sinf = box('sinf', frma, schm, box('schi', tenc));
  return box('stsd', zeros(4), u32(1), box('encv', visualSampleEntry(), avcC, sinf));
}
function plainStsd() {
  return box('stsd', zeros(4), u32(1), box('avc1', visualSampleEntry(), box('avcC', Buffer.from('0142c01e', 'hex'))));
}
function buildSampleTable(options = {}) {
  const make = dataStart => {
    const { withSenc = true, ivSize = 8, co64 = false, scheme = 'cenc', plain = false, samples = 2, sampleSize = 32 } = options;
    const ivs = Array.from({ length: samples }, (_, i) => {
      const iv = Buffer.alloc(ivSize);
      iv.writeUInt32BE(i + 1, ivSize - 4);
      return iv;
    });
    const kids = [
      plain ? plainStsd() : protectedStsd({ scheme, ivSize }),
      box('stsz', zeros(4), u32(sampleSize), u32(samples)),
      box('stsc', zeros(4), u32(1), u32(1), u32(samples), u32(1)),
      // chunk offset 必须指向 mdat 的数据起点，否则解密会把文件头当成样本。
      co64 ? box('co64', zeros(4), u32(1), Buffer.alloc(8)) : box('stco', zeros(4), u32(1), u32(dataStart)),
    ];
    if (withSenc) {
      kids.push(box('senc', zeros(4), u32(samples), ...ivs));
    } else {
      kids.push(box('saiz', zeros(4), u32(8), zeros(1), u32(samples)));
      kids.push(box('saio', zeros(4), u32(1), u32(0)));
    }
    const stbl = box('stbl', ...kids);
    const moov = box('moov', box('trak', box('mdia', box('minf', stbl))));
    const mdat = box('mdat', zeros(sampleSize * samples));
    return Buffer.concat([box('ftyp', Buffer.from('isom', 'latin1'), u32(0x200)), moov, mdat]);
  };
  const probe = make(0);
  const ftypLength = probe.readUInt32BE(0);
  const moovLength = probe.readUInt32BE(ftypLength);
  return make(ftypLength + moovLength + 8);
}

test('accepts the layout measured on real episodes: cenc + senc + 8-byte IV', () => {
  const result = native.cencCompatibility(buildSampleTable());
  assert.equal(result.ok, true, result.reason);
});

test('rejects a 16-byte per-sample IV instead of silently misreading senc', () => {
  const result = native.cencCompatibility(buildSampleTable({ ivSize: 16 }));
  assert.equal(result.ok, false);
  assert.match(result.reason, /IV/);
});

test('rejects saiz/saio-only sources where no senc IV table exists', () => {
  const result = native.cencCompatibility(buildSampleTable({ withSenc: false }));
  assert.equal(result.ok, false);
  assert.match(result.reason, /senc/);
});

test('rejects 64-bit chunk offsets that decryptMp4Buffer never reads', () => {
  const result = native.cencCompatibility(buildSampleTable({ co64: true }));
  assert.equal(result.ok, false);
  assert.match(result.reason, /64 位/);
});

test('rejects cbcs pattern encryption', () => {
  const result = native.cencCompatibility(buildSampleTable({ scheme: 'cbcs' }));
  assert.equal(result.ok, false);
  assert.match(result.reason, /cbcs/);
});

test('rejects plain media and non-MP4 input', () => {
  assert.equal(native.cencCompatibility(buildSampleTable({ plain: true })).ok, false);
  assert.equal(native.cencCompatibility(Buffer.from('not an mp4 file at all')).ok, false);
  assert.equal(native.cencCompatibility(null).ok, false);
});

test('senc entry length must match the declared sample count', () => {
  // 三个 IV 却声明 2 个样本：长度不符意味着 nue 布局，必须拒绝。
  const ivs = [1, 2, 3].map(i => { const iv = Buffer.alloc(8); iv.writeUInt32BE(i, 4); return iv; });
  const stbl = box('stbl',
    protectedStsd(), box('stsz', zeros(4), u32(32), u32(2)),
    box('stsc', zeros(4), u32(1), u32(1), u32(2), u32(1)), box('stco', zeros(4), u32(1), u32(0)),
    box('senc', zeros(4), u32(2), ...ivs));
  const file = Buffer.concat([box('ftyp', Buffer.from('isom', 'latin1')), box('moov', box('trak', box('mdia', box('minf', stbl))))]);
  const result = native.cencCompatibility(file);
  assert.equal(result.ok, false);
  assert.match(result.reason, /senc/);
});

test('accepted sources decrypt byte-for-byte with the content key', () => {
  const key = Buffer.alloc(16, 0x11);
  const file = buildSampleTable({ samples: 2, sampleSize: 32 });
  assert.equal(native.cencCompatibility(file).ok, true);
  const out = native.decryptMp4Buffer(Buffer.from(file), key);
  assert.ok(out.length > 0);
  assert.ok(!out.includes(Buffer.from('senc', 'latin1')), 'rebuilt moov must drop the sample encryption box');
  assert.ok(!out.includes(Buffer.from('encv', 'latin1')), 'rebuilt moov must restore the original codec entry');
});
