const axios = require('axios');
const cheerio = require('cheerio');

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
};

function extractSlug(url) {
  const match = url.match(/apps\.shopify\.com\/([^\/\?#]+)/);
  return match ? match[1] : null;
}

async function fetchPage(url) {
  try {
    const resp = await axios.get(url, { headers: HEADERS, timeout: 20000 });
    return resp.data;
  } catch (err) {
    if (err.response?.status === 404) throw new Error('App not found. Check the URL and try again.');
    throw new Error(`Failed to fetch page: ${err.message}`);
  }
}

function parseTotalReviews($) {
  // JSON-LD aggregateRating gives the review/rating count
  let total = 0;
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const data = JSON.parse($(el).html());
      if (data.aggregateRating?.reviewCount) {
        total = parseInt(data.aggregateRating.reviewCount) || 0;
      }
    } catch {}
  });

  if (!total) {
    // Fallback: text like "3,168 reviews"
    const text = $('body').text();
    const m = text.match(/([\d,]+)\s*reviews?/i);
    if (m) total = parseInt(m[1].replace(/,/g, ''));
  }

  return total;
}

function hasNextPage($, currentPage) {
  // Shopify App Store uses ?page=N — check for a link to the next page
  return $(`a[href*="page=${currentPage + 1}"]`).length > 0 ||
         $('a[rel="next"]').length > 0;
}

function parseReviewsFromPage($, slug, appUrl, scrapedAt, startIndex) {
  const reviews = [];

  // Each review is a div[data-merchant-review]
  $('[data-merchant-review]').each((i, el) => {
    const $el = $(el);

    // ── Star rating ────────────────────────────────────────────────
    const ratingEl = $el.find('[aria-label*="out of 5 stars"]').first();
    let starRating = null;
    if (ratingEl.length) {
      const m = ratingEl.attr('aria-label').match(/^(\d)/);
      if (m) starRating = parseInt(m[1]);
    }

    // ── Review date ────────────────────────────────────────────────
    // In the left column: <div class="tw-text-body-xs tw-text-fg-tertiary">May 3, 2026</div>
    const dateEl = $el.find('.tw-text-body-xs.tw-text-fg-tertiary').first();
    const reviewDate = dateEl.text().trim() || null;

    // ── Review body ────────────────────────────────────────────────
    const bodyEl = $el.find('[data-truncate-review] p').first();
    const reviewContent = bodyEl.text().trim() || '';

    // ── Right-column metadata (name, location, usage time) ─────────
    // Structure: div.tw-text-heading-xs > span[title] = reviewer name
    // Then sibling divs: first = location, second = usage time
    const nameEl = $el.find('.tw-text-heading-xs span[title]').first();
    const reviewerName = nameEl.attr('title') || nameEl.text().trim() || 'Anonymous';

    // The metadata column is the parent of the name heading
    const metaCol = nameEl.closest('.tw-text-heading-xs').parent();
    const metaDivs = metaCol.children('div').not('.tw-text-heading-xs').not('[data-review-share-link]');

    let location = null;
    let usageTime = null;

    metaDivs.each((i, div) => {
      const text = $(div).text().trim();
      if (!text) return;
      if (/\d+\s*(day|week|month|year)/i.test(text)) {
        usageTime = text;
      } else if (!location && text.length < 60) {
        location = text;
      }
    });

    if (reviewerName || reviewContent) {
      reviews.push({
        reviewerName,
        starRating,
        reviewDate,
        reviewContent,
        location,
        usageTime,
        reviewIndex: startIndex + i + 1,
        totalReviews: 0, // filled in later
        appUrl,
        appSlug: slug,
        scrapedAt,
      });
    }
  });

  return reviews;
}

async function scrapeReviews(url) {
  const slug = extractSlug(url);
  if (!slug) throw new Error('Invalid Shopify App Store URL. Expected: https://apps.shopify.com/your-app');

  const appUrl = `https://apps.shopify.com/${slug}`;
  const scrapedAt = new Date().toISOString();
  const allReviews = [];
  let total = 0;
  let page = 1;

  while (true) {
    const pageUrl = `${appUrl}/reviews?page=${page}`;
    const html = await fetchPage(pageUrl);
    const $ = cheerio.load(html);

    if (page === 1) {
      total = parseTotalReviews($);
    }

    const pageReviews = parseReviewsFromPage($, slug, appUrl, scrapedAt, allReviews.length);

    if (pageReviews.length === 0) break;

    allReviews.push(...pageReviews);

    if (!hasNextPage($, page)) break;
    if (page >= 50) break; // safety cap

    page++;
    await new Promise(r => setTimeout(r, 700));
  }

  if (allReviews.length === 0) {
    throw new Error('No reviews found. The app may have no reviews yet.');
  }

  const finalTotal = total || allReviews.length;
  return allReviews.map((r, i) => ({ ...r, reviewIndex: i + 1, totalReviews: finalTotal }));
}

module.exports = { scrapeReviews, extractSlug };
