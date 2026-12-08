// Glossary: pure lookups over glossary.json (built from the authored
// flash cards and the course excerpts). No DOM, storage or network access. Every text shown comes from that file.
// Inputs: the parsed glossary.json, questions, cards and saved bookmark lists. Outputs: entries, links, terms and lists.
// Run: imported as an ES module by the app and the tests; it is not run on its own.
// Network: none.
// Writes: none (the caller saves bookmarks).
// Credentials: none.

// Block scope: each block is self-contained. Links, answer terms and
// related lists name entries of the question's own block; an acronym carries {expansion, blocks: {"<block>": {entry, see}}},
// and a lookup takes the block from the question (q.block) or an explicit {block}.
/**
 * True when the value is a plain object (not null, not an array).
 * @param {*} v the value to test.
 * @returns {boolean} the answer.
 */
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
/**
 * Check the parsed glossary file and add a lookup table of its entries by id.
 * @param {*} raw the parsed glossary.json.
 * @returns {object|null} the glossary with `byId` added, or null when the file is not the expected shape.
 */
export function restoreGlossary(raw) {
  const ok = raw && raw.schema === 1 && Array.isArray(raw.entries) && isObj(raw.acronyms) && raw.docs &&
    raw.entries.every(e => typeof e.id === 'string' && typeof e.term === 'string' && typeof e.short === 'string' && Array.isArray(e.excerpts) && Array.isArray(e.questionIds) &&
      Array.isArray(e.aliases) && e.aliases.every(a => typeof a === 'string') && Array.isArray(e.related) && e.related.every(r => typeof r === 'string') && Number.isInteger(e.unit) && Number.isInteger(e.block));
  if (!ok) return null;
  const byId = new Map(raw.entries.map(e => [e.id, e]));
  // An acronym's entry and See entries exist and belong to the block they are listed under.
  const own = (id, b) => byId.get(id)?.block === Number(b);
  const acrOk = Object.values(raw.acronyms).every(a => isObj(a) && typeof a.expansion === 'string' && isObj(a.blocks) &&
    Object.entries(a.blocks).every(([b, v]) => /^[1-9]\d*$/.test(b) && isObj(v) && (v.expansion === undefined || typeof v.expansion === 'string') && (v.entry === null || own(v.entry, b)) && Array.isArray(v.see) && v.see.every(id => own(id, b))));
  if (!acrOk) return null;
  return { ...raw, byId };
}
// One block's view of an acronym: {expansion, entry, see} or null when the block's questions do not use it.
export const acronymOf = (g, acr, block) => {
  const a = Object.hasOwn(g.acronyms, acr) ? g.acronyms[acr] : null, b = a && Object.hasOwn(a.blocks, String(block)) ? a.blocks[block] : null;
  return b ? { expansion: b.expansion || a.expansion, entry: b.entry, see: b.see } : null;
};
// Find a glossary entry by id; null when there is none.
export const entryOf = (g, id) => g.byId.get(id) || null;
// A flash card's glossary entry: the entry built from that card (same term, same source question).
export const entryForCard = (g, card) => card && card.kind !== 'highlight' ? g.entries.find(e => e.sourceId === card.questionId) || null : null;
// Resolve a link reference to an entry id: an `acr:` reference goes through the acronym's entry for the block.
const refEntry = (g, ref, block) => ref.startsWith('acr:') ? acronymOf(g, ref.slice(4), block)?.entry || null : ref;

// ---- Runtime block-scoped term & acronym matcher ----
const PAREN_ACR = /\s*\(([A-Z][A-Za-z0-9]+)\)/g;
const rxEscape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Singular form of a plural term ("Directory Partitions" -> "Directory Partition"), or null.
function singularForm(form) {
  const i = form.lastIndexOf(' '), head = i >= 0 ? form.slice(0, i) : '', last = i >= 0 ? form.slice(i + 1) : form;
  if (last.length < 4 || /(?:ss|us|is)$/i.test(last) || !last.toLowerCase().endsWith('s') || last === last.toUpperCase() || /[A-Z]/.test(last.slice(1))) return null;
  const stem = /(?:sses|ches|shes|xes)$/i.test(last) ? last.slice(0, -2) : last.slice(0, -1);
  return `${head} ${stem}`.trim();
}
// -ies plural of a consonant+y term ("Recursive Query" -> "Recursive Queries"), or null.
const pluralIes = form => /[^aeiouy\s-]y$/i.test(form) && form.split(' ').at(-1) !== form.split(' ').at(-1).toUpperCase() ? `${form.slice(0, -1)}ies` : null;
// Build one pattern regex from a surface form (spaces match space or hyphen).
const formRegex = form => new RegExp(`(?<![\\w.-])${form.split(/\s+/).map(w => w.split('-').map(rxEscape).join('[\\s-]')).join('[\\s-]+')}(?:s|es)?(?![\\w-])`, 'gi');
/**
 * Build and cache the per-block runtime matcher (patterns + answer-term lookup) from glossary entries and acronyms.
 * @param {object} g the glossary.
 * @param {number} block the block id.
 * @returns {{patterns: Array<{rx: RegExp, ref: string, needle: string}>, termMap: Map<string, string>, acrList: Array<{acr: string, exp: string, entry: string|null, see: string[]}>}}
 */
function blockMatcher(g, block) {
  g._matchers ??= new Map();
  if (g._matchers.has(block)) return g._matchers.get(block);
  const patterns = [], termMap = new Map(), acrList = [], bKey = String(block);
  for (const e of g.entries) {
    if (e.block !== block) continue;
    const stripped = e.term.replace(PAREN_ACR, '').trim();
    for (const f of [e.term, stripped]) if (f) termMap.set(f.toLowerCase(), termMap.get(f.toLowerCase()) || e.id);
    const forms = new Set([e.term, stripped].filter(Boolean));
    for (const f of [...forms]) { const s = singularForm(f); if (s) forms.add(s); const p = pluralIes(f); if (p) forms.add(p); }
    for (const f of forms) {
      const words = f.split(/[\s-]+/).filter(Boolean), needle = words.reduce((a, b) => b.length > a.length ? b : a, '').toLowerCase();
      patterns.push({ rx: formRegex(f), ref: e.id, needle });
    }
  }
  for (const [acr, data] of Object.entries(g.acronyms)) {
    if (!Object.hasOwn(data.blocks, bKey)) continue;
    const v = data.blocks[bKey], exp = v.expansion || data.expansion;
    acrList.push({ acr, exp: exp.toLowerCase(), entry: v.entry, see: v.see || [] });
    patterns.push({ rx: new RegExp(`(?<![\\w-])${rxEscape(acr)}(?:s|es)?(?![\\w-])`, 'g'), ref: `acr:${acr}`, needle: acr.toLowerCase() });
    if (v.entry === null && exp.includes(' ')) {
      const words = exp.split(/[\s-]+/).filter(Boolean), needle = words.reduce((a, b) => b.length > a.length ? b : a, '').toLowerCase();
      patterns.push({ rx: formRegex(exp), ref: '#block', needle });
    }
  }
  const built = { patterns, termMap, acrList };
  g._matchers.set(block, built);
  return built;
}
/**
 * Find non-overlapping glossary/acronym link spans in text for one block, longest match first, first occurrence per ref.
 * @param {object} g the glossary.
 * @param {string} text the text to scan.
 * @param {object} options block (number) and optional skip (entry id to omit).
 * @returns {Array<[number, number, string]>} sorted [start, end, ref] spans.
 */
export function findLinks(g, text, { block, skip = null } = {}) {
  if (!g || !text || !Number.isInteger(block)) return [];
  const { patterns } = blockMatcher(g, block), low = text.toLowerCase(), found = [], generic = g.generic || [];
  for (const p of patterns) {
    if (p.needle && !low.includes(p.needle)) continue;
    p.rx.lastIndex = 0;
    for (let m; (m = p.rx.exec(text)) !== null;) found.push([m.index, m.index + m[0].length, p.ref]);
  }
  found.sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]) || a[0] - b[0]);
  const chosen = [];
  for (const c of found) if (chosen.every(o => c[1] <= o[0] || c[0] >= o[1])) chosen.push(c);
  chosen.sort((a, b) => a[0] - b[0]);
  const out = [], seen = new Set();
  for (const [s, e, ref] of chosen) {
    if (ref === '#block' || ref === skip || generic.includes(ref) || seen.has(ref)) continue;
    seen.add(ref); out.push([s, e, ref]);
  }
  return out;
}
// Link spans for any text part of a question (stem, answer or rationale) in its block.
export const partLinks = (g, q, text) => findLinks(g, text, { block: q.block });
// Link spans inside a glossary entry's short definition, skipping the entry itself.
export const defLinks = (g, entry) => entry ? findLinks(g, entry.short, { block: entry.block, skip: entry.id }) : [];
// Entry id that a whole answer choice names in its block, or null.
export function answerTerm(g, text, block) {
  if (!g || !text || !Number.isInteger(block)) return null;
  const { termMap, acrList } = blockMatcher(g, block), t = text.trim().toLowerCase();
  if (termMap.has(t)) return termMap.get(t);
  for (const a of acrList) {
    if (t === a.exp || t === `${a.exp} (${a.acr.toLowerCase()})` || t === a.acr.toLowerCase()) {
      if (a.entry) return a.entry;
      return a.see.length === 1 && t !== a.exp ? a.see[0] : null;
    }
  }
  return null;
}

// Exposure rule: no stem term is underlined or linked before a correct answer.
// phase: 'live' (not resolved yet) | 'missed' (resolved by a miss, live) | 'resolved' (the correct answer is known: a correct
// selection or a reveal) | 'review' (an earlier appearance or a review screen) | 'exam' (exam not submitted).
// - Live, missed or a live exam: no stem links in any mode.
// - Resolved / review: every stem link, full entries.
// Returns stem spans [{start, end, ref}] for the question.
export function stemLinks(g, q, { phase }) {
  // Links appear with the Key terms button only once the correct answer is known (resolved or review); never on live, missed or live exam.
  if (phase !== 'resolved' && phase !== 'review') return [];
  return findLinks(g, q.stem, { block: q.block }).map(([start, end, ref]) => ({ start, end, ref }));
}

// Popover content for one link. block: the block of the question (or card or entry) the link is in; an acronym opens
// only that block's entry and See entries.
export function popover(g, ref, { block } = {}) {
  if (ref.startsWith('acr:')) {
    const acr = ref.slice(4), a = acronymOf(g, acr, block);
    if (!a) return null;
    return { title: acr, expansion: a.expansion, entry: a.entry ? entryOf(g, a.entry) : null, see: (a.see || []).map(id => entryOf(g, id)).filter(Boolean) };
  }
  const e = entryOf(g, ref);
  return e && (block === undefined || e.block === Number(block)) ? { title: e.term, expansion: null, entry: e, see: [] } : null;
}

/**
 * Terms of a question (stem, choices, rationales), in order of first appearance; acronyms count through their entry.
 * The question's own card entry and the term of the correct answer are kept inside the limit.
 * @param {object} g the glossary.
 * @param {object} q the question.
 * @param {number} [max] the most entries to return.
 * @returns {string[]} entry ids.
 */
export function keyTerms(g, q, max = 6) {
  if (!g || !q) return [];
  const ids = [], generic = g.generic || [];
  // Add the entry ids that a list of links names to `ids`, skipping repeats.
  const add = list => { for (const [, , ref] of list) { const id = refEntry(g, ref, q.block); if (id && !ids.includes(id)) ids.push(id); } };
  add(findLinks(g, q.stem, { block: q.block }));
  for (const a of q.answers) add(findLinks(g, a.text, { block: q.block }));
  const ansTerms = {};
  for (const a of q.answers) {
    const id = answerTerm(g, a.text, q.block);
    if (id) { ansTerms[a.id] = id; if (!ids.includes(id) && !generic.includes(id)) ids.push(id); }
  }
  // The question's own card entry (every question but an Exam item has one).
  const own = g.questionEntry?.[q.id]; if (own && !ids.includes(own)) ids.unshift(own);
  for (const a of q.answers) add(findLinks(g, a.rationale || '', { block: q.block }));
  // the limit never cuts the own card entry or the key's own term; it moves to the front in place of the last other term.
  const out = ids.slice(0, max), key = ansTerms[q.correctAnswerId];
  for (const id of [key, own]) if (id && !out.includes(id)) {
    if (out.length >= max) out.splice(out.findLastIndex(x => x !== own && x !== key), 1);
    out.unshift(id);
  }
  return out;
}
// Glossary screen: search (term, aliases, short), unit filter, A-Z.
export function searchEntries(g, { query = '', unit = 0 } = {}) {
  const t = query.trim().toLowerCase();
  return g.entries.filter(e => (!unit || e.unit === unit) && (!t || e.term.toLowerCase().includes(t) || e.aliases.some(a => a.toLowerCase().includes(t)) || e.short.toLowerCase().includes(t)));
}

// Bookmarks: one list of entry ids (kessel:glossaryBookmarks). SAVE replaced them; app.migrateBookmarks moves a
// saved list once into Manual. Unknown or repeated ids are dropped.
// A card term change renames its entry id; a saved list naming the old id keeps the card (for example
// B4-U4-Q020's card "Domain Name System (DNS) name hierarchy example" became Subdomain).
// Not renamed: 'security-technical-implementation-guide-stig' (the new Block 3 bank serves it again)
// and 'inter-switch-link' (a served Block 3 Unit 1 entry).
// Block 1 and 2 entries that kept a "-b<n>" id only while old Block 3 cards used the plain id take it back
// (Routing Information Protocol, Network Switch, Syslog).
// Three Block 5 cards have their course terms back; Group Policy Object and Proxy Server are
// also Block 4 terms, so their Block 5 entries are "-b5" (build_glossary.assign_ids).
export const RENAMED_ENTRIES = Object.freeze({ 'domain-name-system-dns-name-hierarchy-example': 'third-level-domain',
  'virtual-local-area-network': 'virtual-local-area-network-vlan', 'default-vlan-1': 'default-vlan', 'trunk-link': 'trunk',
  // Block 3: an old card id follows to its renamed or parent entry in the new Block 3 bank.
  'backbone-area-0': 'backbone', 'border-gateway-protocol': 'border-gateway-protocol-bgp', 'open-shortest-path-first': 'open-shortest-path-first-ospf',
  'variable-length-subnet-masks': 'variable-length-subnet-masks-vlsm', 'variable-length-subnet-mask': 'variable-length-subnet-mask-vlsm', 'eigrp': 'enhanced-interior-gateway-routing-protocol-eigrp',
  'lldp': 'link-layer-discovery-protocol', 'stp': 'spanning-tree-protocol', 'udld': 'unidirectional-link-detection',
  'isl': 'inter-switch-link-isl', 'stig': 'security-technical-implementation-guide-stig', 'ppp': 'point-to-point-protocol',
  'distribution-layer-functions': 'distribution-layer', 'core-layer-speed-rule': 'core-layer', 'switch-console-port': 'console-port',
  'router-console-port': 'console-port', 'switch-network-interfaces': 'network-interfaces', 'router-network-interfaces': 'network-interfaces',
  'csma-cd-access-method': 'carrier-sense-multiple-access-with-collision-detection', 'nvram': 'non-volatile-random-access-memory',
  'increased-security': 'vlan-benefits', 'show-vlan-command': 'virtual-local-area-network-vlan', 'simple-network-management-protocol': 'management-vlan',
  'subdomain': 'third-level-domain', 'security-technical-implementation-guide-stig-b1': 'security-technical-implementation-guide',
  'proxy-outbound-control': 'proxy-server',
  // The old Block 4 term left with its bank, so the Block 1 or Block 5 entry now holds the plain id.
  'dynamic-host-configuration-protocol-b1': 'dynamic-host-configuration-protocol', 'hypertext-transfer-protocol-b1': 'hypertext-transfer-protocol',
  'proxy-server-b5': 'proxy-server', 'security-technical-implementation-guide-b1': 'security-technical-implementation-guide',
  'building-an-access-control-list-acl': 'access-control-list', 'access-control-list-acl': 'access-control-list',
  'availability-b4': 'availability', 'electromagnetic-interference-emi-b1': 'electromagnetic-interference', 'electromagnetic-interference-emi': 'electromagnetic-interference',
  'intrusion-detection-system-ids-b1': 'intrusion-detection-system', 'intrusion-detection-system-ids': 'intrusion-detection-system',
  // Block 5: facet entries follow to their parent concept; renamed cards to their new entry.
  'anti-virus-detection': 'anti-virus', 'application-security-vulnerabilities': 'application-vulnerabilities', 'authentication-factor-location': 'authentication-factors',
  'baseline-configuration-risk-gap': 'baseline-configuration', 'botnet-command-server': 'botnet', 'cirt-responsibilities': 'computer-incident-response-team',
  'cmos-boot-setting': 'complementary-metal-oxide-semiconductor', 'communications-security-authenticity-goal': 'communications-security-comsec', 'computer-security-scope': 'computer-security',
  'computer-viruses-boot-sector': 'computer-viruses', 'configuration-management-tracking': 'configuration-management', 'controlled-unclassified-information-cui-recall-roster': 'controlled-unclassified-information-cui',
  'cookies-forgery-risk': 'cookies', 'cyber-hygiene-habits': 'cyber-hygiene', 'data-diddling-detection': 'data-diddling',
  'demilitarized-zone-internal-firewall': 'demilitarized-zone', 'demilitarized-zone-layout': 'demilitarized-zone', 'denial-of-service-traits': 'denial-of-service',
  'encryption-in-storage': 'encryption', 'encryption-of-stored-files': 'encryption', 'encryption-to-cipher-text': 'encryption',
  'event-notification-trigger': 'event', 'fde-key-storage': 'trusted-platform-module', 'firewall-with-proxy': 'firewall',
  'first-responder-goal': 'first-responder', 'fraud-waste-and-abuse-examples': 'fraud-waste-and-abuse', 'freedom-of-information-act-foia-exemption-1': 'freedom-of-information-act-foia',
  'full-backup-restore': 'full-backup', 'full-control-share-permission': 'full-control', 'general-services-administration-approved-safe': 'general-services-administration-gsa',
  'hardware-encryption-hsm-card': 'hardware-security-module', 'incident-analysis-purpose': 'incident-analysis', 'incident-categories-severity-levels': 'incident-categories',
  'incident-handling-process-phase-two': 'preliminary-analysis-and-identification', 'incremental-backup-restore': 'incremental-backup', 'information-protection-disciplines': 'information-protection',
  'information-security-within-information-protection': 'information-security-infosec', 'intranet-zone-traffic': 'intranet-zone', 'malicious-code-examples': 'malicious-code',
  'nac-agent-types': 'network-access-control', 'nids-console': 'network-based-intrusion-detection-system', 'operations-security-opsec-deployment-breach': 'operations-security-opsec',
  'phishing-wide-audience': 'phishing', 'physical-security-access-control-letter': 'physical-security', 'privacy-act-of-1974-coverage': 'privacy-act-of-1974',
  'protected-distribution-system-categories': 'hardened-distribution-system', 'proxy-server-web-filtering': 'proxy-server', 'reporting-requirements-deadline': 'reporting-requirements',
  'scripting-risk': 'scripting', 'sdlc-waterfall-model': 'software-development-life-cycle', 'security-zones-purpose': 'security-zones',
  'social-engineering-nickname': 'social-engineering', 'software-based-firewall-notifications': 'notifications', 'software-patching-need': 'software-patching',
  'spyware-privacy-threat': 'spyware', 'transparent-proxy-server': 'proxy-server', 'trojan-horse-back-door': 'trojan-horse',
  'unauthorized-access-methods': 'unauthorized-access', 'unauthorized-access-threat': 'unauthorized-access', 'wireless-zone': 'wireless',
  'worm-network-spread': 'worm',
  // Block 5: retired Block 5 entries follow to the new Block 5 entry of the same term.
  'communications-security': 'communications-security-comsec', 'computer-security-compusec': 'computer-security',
  'controlled-unclassified-information': 'controlled-unclassified-information-cui', 'demilitarized-zone-dmz': 'demilitarized-zone',
  'freedom-of-information-act': 'freedom-of-information-act-foia', 'operations-security': 'operations-security-opsec',
  'transmission-security': 'transmission-security-transec',
  // Block 2: the old Block 2 entries left, so these entries took the plain id.
  'administrator-account-b4': 'administrator-account', 'media-access-control-mac-address-b1': 'media-access-control-mac-address',
  // Block 2: retired Block 2 entries follow to the new Block 2 entry of the same term.
  'accountable-property-officer-apo': 'accountable-property-officer', 'advanced-technology-attachment-ata': 'advanced-technology-attachment',
  'approved-product-list-apl': 'approved-product-list', 'approved-products-certification-office-apco': 'approved-products-certification-office',
  'arithmetic-logic-unit-alu': 'arithmetic-logic-unit', 'central-processing-unit-cpu': 'central-processing-unit',
  'parallel-ata-pata': 'parallel-ata', 'serial-ata-sata': 'serial-ata',
  'united-states-government-configuration-baseline-usgcb': 'united-states-government-configuration-baseline', 'universal-serial-bus-usb-host-controller': 'universal-serial-bus-host-controller',
  // Block 1: retired Block 1 entries follow to the new Block 1 entry of the same term.
  'address-resolution-protocol-arp': 'address-resolution-protocol-b1', 'air-force-instruction-afi': 'air-force-instruction',
  'department-of-defense-manual-dodm': 'department-of-defense-manual', 'domain-name-system-dns': 'domain-name-system-b1', 'electrostatic-discharge-esd': 'electrostatic-discharge',
  'file-transfer-protocol-ftp': 'file-transfer-protocol', 'hypertext-transfer-protocol-http': 'hypertext-transfer-protocol',
  'internet-assigned-numbers-authority-iana': 'internet-assigned-numbers-authority', 'least-significant-digit-lsd': 'least-significant-digit',
  'lightweight-access-point-lwap': 'lightweight-access-point', 'military-standard-mil-std': 'military-standard',
  'most-significant-digit-msd': 'most-significant-digit', 'optical-time-domain-reflectometer-otdr': 'optical-time-domain-reflectometer',
  'rogue-access-point-ap': 'rogue-access-point', 'root-cause-analysis-rca': 'root-cause-analysis',
  'routing-information-protocol-b1': 'routing-information-protocol', 'network-switch-b2': 'network-switch', 'syslog-b1': 'syslog', 'service-set-identifier-ssid': 'service-set-identifier',
  'shielded-twisted-pair-stp': 'shielded-twisted-pair', 'single-mode-fiber-smf': 'single-mode-fiber',
  'wireless-metropolitan-area-network-wman': 'wireless-metropolitan-area-network', 'wireless-wide-area-network-wwan': 'wireless-wide-area-network' });
// Clean a saved bookmark list: follow renamed ids, drop unknown ids and repeats; anything not a list gives an empty list.
export const restoreBookmarks = (raw, g) => Array.isArray(raw) ? [...new Set(raw.map(id => typeof id === 'string' && Object.hasOwn(RENAMED_ENTRIES, id) ? RENAMED_ENTRIES[id] : id)
  .filter(id => typeof id === 'string' && g.byId.has(id)))] : [];
