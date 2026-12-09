// Page counts: on the public Site only, loads the Cloudflare Web Analytics beacon, which counts page views
// without cookies. Inputs: the page's address. Outputs: one script
// element in the page head, or nothing. Loaded by index.html; in Node (the tests) it only exports its parts.
// Network: static.cloudflareinsights.com (the beacon script) and cloudflareinsights.com (where the beacon reports), on the Site host only
// Writes: none (no cookie, no local storage; study data never leaves the device)
// Credentials: none (the site token is public: it is in the page source of every site that uses the service)

/**
 * The page-count settings: updated during the site build for a new Site address or a token rotation in the
 * Cloudflare dashboard. Only the public Site is counted; a preview copy, a local copy and any other host load
 * nothing.
 * - siteHost: the exact host name of the public Site.
 * - sitePath: the Site's folder on that host, with a slash at each end ('/' when the Site is the whole host).
 * - beaconUrl: the Cloudflare beacon script.
 * - beaconToken: the Site's token (32 hex characters), from the Cloudflare dashboard (Web Analytics, "Manage site").
 */
export const PAGECOUNT_CONFIG = Object.freeze({
  siteHost: 'kesseler.pages.dev',
  sitePath: '/',
  beaconUrl: 'https://static.cloudflareinsights.com/beacon.min.js',
  beaconToken: '260e888c9dcb42c29db761e559c6a528',
});

// True when this address is the public Site and a beaconToken is configured.
export const countsHere = ({hostname, pathname}) =>
  Boolean(PAGECOUNT_CONFIG.beaconToken) && hostname === PAGECOUNT_CONFIG.siteHost && (pathname + '/').startsWith(PAGECOUNT_CONFIG.sitePath);

// The attributes of the beacon's script element, as the Cloudflare dashboard gives them.
export const beaconAttributes = () => ({type: 'module', src: PAGECOUNT_CONFIG.beaconUrl,
  'data-cf-beacon': JSON.stringify({token: PAGECOUNT_CONFIG.beaconToken})});

/**
 * Adds the beacon to the page when the address is the public Site. The beacon loads after the app's own
 * files, and a failed load (offline, a blocker) changes nothing in the app.
 * @param {Document} page The page to add the script element to.
 * @param {{hostname:string, pathname:string}} address The page's address.
 * @returns {boolean} True when the beacon was added.
 */
export function startPageCount(page, address) {
  if (!countsHere(address)) return false;
  const script = page.createElement('script');
  for (const [name, value] of Object.entries(beaconAttributes())) script.setAttribute(name, value);
  page.head.append(script);
  return true;
}

if (typeof document !== 'undefined') startPageCount(document, location);
