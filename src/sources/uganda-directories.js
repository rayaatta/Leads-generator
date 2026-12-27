// Curated list of public Uganda-focused directories and classifieds.
//
// Verified by fetching the public pages on 2026-12-23. None of the listed
// pages requires a login to view listings. Some sites block automated/bot
// user agents (403) even though they are public in a browser; those are marked
// `fetch_status: 'public_but_bot_blocked'` and the Directory URL Importer /
// Quick-Capture should fall back to "paste the listing text" when a fetch fails.
//
// This file contains no business records. URL patterns are for the Directory
// URL Importer to recognise and validate user-pasted listing URLs.

export const DIRECTORY_SOURCES = [
  {
    id: 'yellow-ug',
    name: 'Yellow Uganda (yellow.ug)',
    base_url: 'https://yellow.ug',
    category: 'general_business_directory',
    requires_login: false,
    public_listings: true,
    fetch_status: 'verified_public',
    verified_on: '2026-12-23',
    listing_url_patterns: [
      '^https?://(www\\.)?yellow\\.ug/company/\\d+/[a-z0-9-]+/?$',
      '^https?://(www\\.)?yellow\\.ug/location/[a-z0-9-]+/?$',
      '^https?://(www\\.)?yellow\\.ug/category/[a-z0-9-]+/?$',
    ],
    browse_urls: [
      'https://yellow.ug/browse-business-directory',
      'https://yellow.ug/browse-business-cities',
      'https://yellow.ug/location/kampala',
      'https://yellow.ug/category/business-services',
    ],
    search_url_pattern: 'https://yellow.ug/?s={query}',
    importer_supported: true,
    notes: 'Company pages expose name, address, phone, website link (redirect), email/map links. Some contact fields are gated behind sign-in/enquiry; only public HTML is read. Browse category/location pages to collect listing URLs.',
  },
  {
    id: 'yellowpages-uganda',
    name: 'Yellow Pages Uganda (yellowpages-uganda.com)',
    base_url: 'https://yellowpages-uganda.com',
    category: 'general_business_directory',
    requires_login: false,
    public_listings: true,
    fetch_status: 'public_but_bot_blocked',
    verified_on: '2026-12-23',
    listing_url_patterns: [
      '^https?://(www\\.)?yellowpages-uganda\\.com/listings/uganda/[a-z0-9-]+/[a-z0-9-]+/[a-z0-9-]+/[a-z0-9-]+/?$',
      '^https?://(www\\.)?yellowpages-uganda\\.com/location/[a-z0-9-]+/?$',
    ],
    browse_urls: [
      'https://yellowpages-uganda.com/location',
    ],
    search_url_pattern: 'https://yellowpages-uganda.com/?s={query}&post_type=listing',
    importer_supported: true,
    notes: 'Listing pages are public in a browser (search-indexed, no login). Automated fetch from this sandbox returned 403, so the importer must degrade to manual paste.',
  },
  {
    id: 'yellowpages-co-ug',
    name: 'Yellow Pages Uganda (yellowpages.co.ug)',
    base_url: 'https://www.yellowpages.co.ug',
    category: 'general_business_directory',
    requires_login: false,
    public_listings: true,
    fetch_status: 'verified_public',
    verified_on: '2026-12-23',
    listing_url_patterns: [
      '^https?://(www\\.)?yellowpages\\.co\\.ug/business-categories/?.*$',
      '^https?://(www\\.)?yellowpages\\.co\\.ug/listing/?.*$',
      '^https?://(www\\.)?yellowpages\\.co\\.ug/business/[a-z0-9-]+/?$',
    ],
    browse_urls: [
      'https://yellowpages.co.ug/business-categories',
    ],
    search_url_pattern: 'https://yellowpages.co.ug/?s={query}',
    importer_supported: true,
    notes: 'Homepage and category pages are public; directory data is exposed through their business-categories browser. Some listings are PDF/e-directory based, so the importer should accept pasted text when no structured page is returned.',
  },
  {
    id: 'find-ug',
    name: 'Find.ug',
    base_url: 'https://find.ug',
    category: 'general_business_directory',
    requires_login: false,
    public_listings: true,
    fetch_status: 'public_but_bot_blocked',
    verified_on: '2026-12-23',
    listing_url_patterns: [
      '^https?://(www\\.)?find\\.ug/listing/[a-z0-9-]+/?$',
      '^https?://(www\\.)?find\\.ug/listing-category/[a-z0-9-]+/?$',
      '^https?://(www\\.)?find\\.ug/region/[a-z0-9-]+/?$',
    ],
    browse_urls: [
      'https://find.ug/all-listings/',
      'https://find.ug/region/kampala/',
      'https://find.ug/listing-category/business-services/',
      'https://find.ug/listing-category/health-beauty/',
      'https://find.ug/listing-category/shopping/',
    ],
    search_url_pattern: 'https://find.ug/?s={query}&post_type=job_listing',
    importer_supported: true,
    notes: 'Public listing pages in a browser (WordPress directory); direct fetch returned 403 to this sandbox. Listing URLs follow /listing/<slug>/. Use paste fallback when fetch is blocked.',
  },
  {
    id: 'jiji-ug',
    name: 'Jiji Uganda (jiji.ug)',
    base_url: 'https://jiji.ug',
    category: 'classifieds',
    requires_login: false,
    public_listings: true,
    fetch_status: 'verified_public',
    verified_on: '2026-12-23',
    listing_url_patterns: [
      '^https?://(www\\.)?jiji\\.ug/(?!\\?)[a-z0-9-]+/[a-z0-9-]+/[a-z0-9-]+\\.html(\\?.*)?$',
      '^https?://(www\\.)?jiji\\.ug/(business-services|business-and-industry|repair-and-construction|health-and-beauty)(/.*)?$',
    ],
    browse_urls: [
      'https://jiji.ug/business-services',
      'https://jiji.ug/business-and-industry',
      'https://jiji.ug/repair-and-construction',
      'https://jiji.ug/health-and-beauty',
    ],
    search_url_pattern: 'https://jiji.ug/search?query={query}',
    importer_supported: true,
    notes: 'Public adverts with seller contact behind "show phone" interactions; importer reads only public HTML metadata and contact links, never bypasses login or app gates. Useful for service providers and small shops.',
  },
  {
    id: 'africalistings-kampala',
    name: 'Africa Listings — Kampala / Uganda',
    base_url: 'https://www.africalistings.com',
    category: 'general_business_directory',
    requires_login: false,
    public_listings: true,
    fetch_status: 'verified_public',
    verified_on: '2026-12-23',
    listing_url_patterns: [
      '^https?://(www\\.)?africalistings\\.com/uganda/[a-z0-9-]+/[a-z0-9-]+/[a-z0-9-]+/?$',
      '^https?://(www\\.)?africalistings\\.com/kampala/?$',
    ],
    browse_urls: [
      'https://www.africalistings.com/kampala',
    ],
    search_url_pattern: 'https://www.africalistings.com/search?q={query}',
    importer_supported: true,
    notes: 'Public Kampala listings with tel: links and category pages; listing URL pattern /uganda/<city>/<category>/<slug>.',
  },
  {
    id: 'businessdirectory-ug',
    name: 'Business Directory Uganda (businessdirectory.co.ug)',
    base_url: 'https://businessdirectory.co.ug',
    category: 'general_business_directory',
    requires_login: false,
    public_listings: true,
    fetch_status: 'public_unverified_fetch',
    verified_on: '2026-12-23',
    listing_url_patterns: [
      '^https?://(www\\.)?businessdirectory\\.co\\.ug/search/?\\?.*$',
      '^https?://(www\\.)?businessdirectory\\.co\\.ug/listing/[a-z0-9-]+/?$',
    ],
    browse_urls: [
      'https://businessdirectory.co.ug/search/?postType=listing&listing_location=91',
      'https://businessdirectory.co.ug/search/?postType=clinic',
      'https://businessdirectory.co.ug/search/?postType=hotel',
    ],
    search_url_pattern: 'https://businessdirectory.co.ug/search/?q={query}',
    importer_supported: true,
    notes: 'Search-indexed public listings (schools, hospitals, hotels, services). Automated fetch timed out from this sandbox; treat as paste-fallback until re-verified.',
  },
  {
    id: 'whitepages-uganda',
    name: 'White Pages Uganda (whitepagesuganda.com)',
    base_url: 'https://whitepagesuganda.com',
    category: 'general_business_directory',
    requires_login: false,
    public_listings: true,
    fetch_status: 'public_unverified_fetch',
    verified_on: '2026-12-23',
    listing_url_patterns: [
      '^https?://(www\\.)?whitepagesuganda\\.com/listing/listing-details/[a-z0-9-]+/[a-z0-9-]+/?$',
    ],
    browse_urls: [
      'https://whitepagesuganda.com/',
    ],
    search_url_pattern: 'https://whitepagesuganda.com/search?q={query}',
    importer_supported: true,
    notes: 'Search-indexed public listing pages with addresses. Automated fetch timed out from this sandbox; paste fallback recommended.',
  },
];

/** Directories verified by an actual public fetch during curation. */
export function getVerifiedPublicDirectories() {
  return DIRECTORY_SOURCES.filter((source) => source.fetch_status === 'verified_public');
}

/** All directories that are public and do not require login. */
export function getPublicDirectories() {
  return DIRECTORY_SOURCES.filter((source) => source.public_listings && !source.requires_login);
}

/**
 * Find which curated directory a URL belongs to.
 * @param {string} url
 * @returns {{source: object, matched_pattern: string}|null}
 */
export function matchDirectoryUrl(url) {
  let value;
  try {
    value = new URL(String(url || '').trim()).toString();
  } catch {
    return null;
  }
  for (const source of DIRECTORY_SOURCES) {
    for (const pattern of source.listing_url_patterns) {
      if (new RegExp(pattern, 'i').test(value)) {
        return { source, matched_pattern: pattern };
      }
    }
  }
  return null;
}

export function isUgandaDirectoryUrl(url) {
  return Boolean(matchDirectoryUrl(url));
}
