export const ASSET_VER = typeof __ASSET_VER__ !== 'undefined' ? __ASSET_VER__ : 'dev';

export function withAssetVer(url) {
  if (!url) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}v=${ASSET_VER}`;
}
