'use strict';
/**
 * 封面 URL 归一化
 *
 * 红果的 App 目录、搜索和详情接口经常返回 HEIC 封面
 * （`/novel-pic/xxx~tplv-...:1200:0.heic`）。Chromium 不能解码 HEIC，
 * `<img>` 会退化成破图方框，并把 alt 文本（剧名）挤成多行溢出头部。
 *
 * 已验证的替代：同一对象在 `p3-novel.byteimg.com` 上有 JPEG 变体
 * （`~tplv-shrink:640:0.image`，实测 image/jpeg 200），证据见
 * docs/cover-heic-2026-12-04.md。仅白名单对象做改写，其余 HEIC 一律返回空串，
 * 让界面走自己的「暂无海报」占位，绝不交给浏览器一个无法解码的地址。
 */

const HEIC_HOST = /(^|\.)(fqnovelpic\.com|byteimg\.com)$/i;
const JPEG_CDN = 'https://p3-novel.byteimg.com';
const JPEG_VARIANT = '~tplv-shrink:640:0.image';

function compatibleCoverUrl(value) {
  const raw = String(value == null ? '' : value).trim();
  if (!/^https?:\/\//i.test(raw)) return '';
  let url;
  try { url = new URL(raw); } catch (_) { return ''; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
  if (!/\.heic$/i.test(url.pathname)) return raw;
  if (!HEIC_HOST.test(url.hostname) || !url.pathname.startsWith('/novel-pic/')
    || !url.pathname.includes('~')) return '';
  // The signed query on the HEIC object is not required by the JPEG variant.
  return `${JPEG_CDN}${url.pathname.split('~', 1)[0]}${JPEG_VARIANT}`;
}

module.exports = { compatibleCoverUrl, JPEG_VARIANT, JPEG_CDN };
