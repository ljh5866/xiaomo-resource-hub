// 拷贝漫画加密载荷解密（2026-12 实测还原）
// 格式：results = 16 字节 ASCII IV + HEX 密文；AES-CBC + Pkcs7；key 固定串
const CryptoJS = require('crypto-js');

const KEY = '0p0zzpvv.nmn.oop';

function decryptPayload(payload) {
  if (typeof payload !== 'string' || payload.length < 34) return null;
  const iv = payload.slice(0, 16);
  const hex = payload.slice(16);
  if (!/^[0-9a-fA-F]+$/.test(hex)) return null;
  try {
    const out = CryptoJS.AES.decrypt({ ciphertext: CryptoJS.enc.Hex.parse(hex) }, CryptoJS.enc.Utf8.parse(KEY), {
      iv: CryptoJS.enc.Utf8.parse(iv),
      mode: CryptoJS.mode.CBC,
      padding: CryptoJS.pad.Pkcs7,
    }).toString(CryptoJS.enc.Utf8);
    if (!out) return null;
    return JSON.parse(out);
  } catch {
    return null;
  }
}

/** 从 /comicdetail 响应里取明文（自动处理 {code,results} 包装） */
function decryptResponse(json) {
  const p = json && typeof json === 'object' ? json.results : json;
  return decryptPayload(p);
}

module.exports = { decryptPayload, decryptResponse, KEY };
