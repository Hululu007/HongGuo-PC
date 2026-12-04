// SPDX-License-Identifier: GPL-3.0-only
// Offline regression: ByteVC2-only preload models must never reach the player, and
// one single-variable compat re-ask (device_level 4) may recover a playable HEVC
// ladder. Transport, signing and key derivation are replaced; media is synthetic.
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { gunzipSync } = require('node:zlib');

const vid = '7100000000000801';
const duration = 57.98;
const bytevc2Url = 'https://v95-aw-reading-video.qznovelvod.com/bytevc2-path';
const hevcUrl = 'https://v95-aw-reading-video.qznovelvod.com/hevc-path';
const h264Url = 'https://v95-aw-reading-video.qznovelvod.com/h264-path';
const contentKeyHex = '22'.repeat(16);

const row = (url, codec, definition, height) => ({ main_url: url,
  encrypt_info: { encrypt: 1, spade_a: 'synthetic-spade' },
  video_meta: { codec_type: codec, definition, vwidth: 1920, vheight: height } });
const model = rows => ({ status: 10, message: 'success', video_id: 'synthetic-asset',
  video_duration: duration, media_type: 'video', video_list: rows });

const bytevc2Model = () => model([row(bytevc2Url, 'bytevc2', '720p', 720), row(bytevc2Url, 'bytevc2', '1080p', 1080)]);
const hevcModel = () => model([row(hevcUrl, 'bytevc1', '720p', 720), row(hevcUrl, 'bytevc1', '1080p', 1080)]);

const bodyLevel = config => {
  try {
    const body = JSON.parse(gunzipSync(config.data).toString('utf8'));
    return Number(body?.biz_param?.device_level);
  } catch { return NaN; }
};
const preloadResponse = value => ({ status: 200, headers: {},
  data: JSON.stringify({ code: 0, data: { '1004': { [vid]: { video_model: JSON.stringify(value) } } } }) });
const empty = () => ({ status: 200, headers: {}, data: '' });

function fixture(transport) {
  const filename = require.resolve('./app-source');
  const localRequire = createRequire(filename);
  const module = { exports: {} };
  const calls = [];
  const events = [];
  const clock = 1795616400000;
  vm.runInNewContext(`${fs.readFileSync(filename, 'utf8')}\n
    deriveContentKey = () => Buffer.from(__contentKeyHex, 'hex');
    decryptSpadeUrl = () => { throw new Error('preload models expose plain addresses'); };
  `, {
    module, Buffer, URL, URLSearchParams, AbortController, AbortSignal,
    process: { env: {} }, console, setTimeout, clearTimeout,
    __contentKeyHex: contentKeyHex,
    Date: class extends Date { static now() { return clock; } },
    require(name) {
      if (name === './playback-device') return {
        createPlaybackIdentityManager: () => ({
          acquire: async () => ({ device_id: '1000000000000801', iid: '1000000000000802',
            cdid: '00000000-0000-4000-8000-000000000803' }),
          status: () => ({ state: 'ready' }),
        }),
        registerPlaybackDevice: async () => ({}),
      };
      if (name === 'node:timers/promises') return {
        setTimeout: async (ms, value) => value,
      };
      if (name === 'axios') return async config => { calls.push(config); return transport(config, calls.length); };
      return localRequire(name);
    },
  }, { filename });
  return {
    calls, events,
    run(options = {}) {
      return module.exports.fetchAppPlayUrl(vid, { ...options, onPlaybackEvent: event => events.push(event) });
    },
  };
}

test('a ByteVC2-only preload model is re-asked once at the playable device level', async () => {
  const f = fixture(config => {
    const level = bodyLevel(config);
    if (level === 4) return preloadResponse(hevcModel());
    if (level === 2) return preloadResponse(bytevc2Model());
    return empty();
  });
  const result = await f.run();
  assert.equal(result.url, hevcUrl, 'the recovered HEVC rendition is returned');
  assert.equal(result.codec, 'hevc');
  assert.equal(result.contentKey, contentKeyHex);
  assert.equal(result.routeId, 'preload-primary');
  assert.equal(f.calls.length, 2, 'exactly one compat re-ask, no additional route walk');
  assert.equal(bodyLevel(f.calls[0]), 2, 'the verified profile still drives the first request');
  assert.equal(bodyLevel(f.calls[1]), 4, 'only device_level changes in the compat request');
  const first = new URL(f.calls[0].url), second = new URL(f.calls[1].url);
  assert.equal(first.origin + first.pathname, second.origin + second.pathname, 'same signed route and payload shape');
});

test('a model with a playable rendition never triggers the compat re-ask', async () => {
  const f = fixture(config => {
    if (bodyLevel(config) === 2) return preloadResponse(model([
      row(bytevc2Url, 'bytevc2', '2160p', 2160), row(h264Url, 'h264', '720p', 720)]));
    return preloadResponse(hevcModel());
  });
  const result = await f.run();
  assert.equal(result.url, h264Url);
  assert.equal(result.codec, 'h264');
  assert.equal(f.calls.length, 1, 'no extra request when H.264/HEVC already exists');
});

test('ByteVC2 stays terminal when the compat rendition is also ByteVC2', async () => {
  const f = fixture(() => preloadResponse(bytevc2Model()));
  await assert.rejects(f.run(), error => {
    assert.equal(error.code, 'BYTEVC2_UNSUPPORTED');
    assert.match(error.message, /ByteVC2/);
    return true;
  });
  assert.equal(f.calls.length, 2, 'one bounded re-ask, never a loop');
  assert.equal(f.events.length, 2, 'both the model read and the compat attempt are observed');
  assert.equal(f.events.at(-1).modelValid, false, 'the compat attempt is recorded, not hidden');
});
