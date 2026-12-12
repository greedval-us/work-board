export function normalizeSearch(value) {
  return value.normalize('NFKC').toLocaleLowerCase('ru-RU');
}

// Legacy directories may have multiple spellings with the same search key.
export function matchingOption(value, options) {
  if (options.includes(value)) return value;
  const key = normalizeSearch(value);
  const matches = options.filter(option => normalizeSearch(option) === key);
  return matches.length === 1 ? matches[0] : undefined;
}
