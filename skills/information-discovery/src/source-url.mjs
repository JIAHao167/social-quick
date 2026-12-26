import {isIP} from 'node:net';

// These are source references, never a generic fetch capability. Reject local
// addresses even in imports; domain resolution/redirect checks would additionally
// be required before adding any future user-supplied URL fetcher.
export function validateSourceUrl(value, {platform} = {}) {
  let url;
  try { url = new URL(value); } catch { throw new Error('Invalid source URL'); }
  const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port ||
      isIP(hostname.replace(/^\[|\]$/g, '')) || !hostname.includes('.') ||
      /(^|\.)(localhost|local|internal|home|lan|test)$/.test(hostname)) throw new Error('Unsafe source URL');
  if (platform === 'zhihu' && (url.protocol !== 'https:' || !(hostname === 'zhihu.com' || hostname.endsWith('.zhihu.com')))) throw new Error('Unexpected Zhihu source URL');
  return url;
}
