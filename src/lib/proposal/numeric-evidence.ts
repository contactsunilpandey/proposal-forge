/** Compare magnitudes, excluding structural references; semantics still checks units/conditions. */
export function materialNumericValues(text: string): string[] {
  const prose = text.replace(/\b(?:REQ|RFP|NFR|FR|EV|QF)-[A-Z0-9._-]+\b/gi, '')
    .replace(/\b(?:Phase|Stage|Wave|Step|Tier|Milestone|Release|Sprint|Quarter)\s*\d+\b/gi, '')
    .replace(/\b(?:G|M)\d+\b/g, '').replace(/^\s*\d+[.)]\s+/, '');
  const values = [...prose.matchAll(/\d+(?:,\d{3})*(?:\.\d+)?(?:\s*(?:thousand|million|billion)\b|[kKmM]\b)?/g)].map(([token]) => {
    const value = Number(token.match(/^[\d,.]+/)![0].replaceAll(',', ''));
    const suffix = token.replace(/^[\d,.]+/, '').trim().toLowerCase();
    return String(value * (suffix === 'k' || suffix === 'thousand' ? 1000 : suffix === 'm' || suffix === 'million' ? 1000000 : suffix === 'billion' ? 1000000000 : 1));
  });
  return [...new Set(values)];
}
