// Builds the natural-language Text Search query sent to Google Places API (New).
// It reuses the canonical category x neighbourhood preset matrix when both are
// known, and falls back to clean custom terms with a single location suffix.
import {
  buildSearchQuery,
  findCategoryPreset,
  findNeighbourhood,
} from '../../data/discovery-presets.js';

function clean(value, max) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

export function normalizeDiscoveryCategory(category) {
  return clean(category, 120);
}

export function normalizeDiscoveryLocation(location) {
  return clean(location, 120);
}

/**
 * Build the Text Search query for a category and location.
 * Returns '' when either part is missing.
 */
export function buildDiscoveryQuery(category, location) {
  const rawCategory = normalizeDiscoveryCategory(category);
  const rawLocation = normalizeDiscoveryLocation(location);
  if (!rawCategory || !rawLocation) return '';

  const cat = findCategoryPreset(rawCategory);
  const hood = findNeighbourhood(rawLocation);
  if (cat && hood) {
    return buildSearchQuery({ category: cat.label, location: hood.label }).slice(0, 300);
  }

  const categoryTerm = cat ? cat.search_term : rawCategory;
  let locationPart;
  if (/\buganda\b/i.test(rawLocation)) {
    locationPart = rawLocation;
  } else if (/\bkampala\b/i.test(rawLocation)) {
    locationPart = `${rawLocation}, Uganda`;
  } else {
    locationPart = `${rawLocation}, Kampala, Uganda`;
  }

  return `${categoryTerm} in ${locationPart}`.slice(0, 300);
}
