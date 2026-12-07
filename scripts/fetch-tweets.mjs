/**
 * Fetches the latest 3 tweets from https://x.com/pharmagazine1
 * Runs automatically via GitHub Actions (.github/workflows/sync-tweets.yml)
 * MADE BY @dr0ghost
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const HANDLE = 'pharmagazine1';
const PROFILE_URL = `https://x.com/${HANDLE}`;
const OUTPUT_FILE = path.resolve(process.cwd(), 'data', 'tweets.json');

async function fetchLatestTweets() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    viewport: { width: 1280, height: 900 },
    locale: 'ar-SA',
  });

  const page = await context.newPage();

  try {
    await page.goto(PROFILE_URL, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForSelector('article[data-testid="tweet"]', { timeout: 25000 });
    await page.waitForTimeout(2500);

    const extracted = await page.evaluate((handle) => {
      const articles = Array.from(document.querySelectorAll('article[data-testid="tweet"]'));
      const seen = new Set();
      const results = [];

      for (const art of articles) {
        const timeEl = art.querySelector('time');
        const linkEl = timeEl ? timeEl.closest('a') : null;
        const href = linkEl ? linkEl.getAttribute('href') || '' : '';
        if (!href.toLowerCase().includes(`/${handle.toLowerCase()}/status/`)) continue;

        const match = href.match(/\/status\/(\d+)/);
        const id = match ? match[1] : null;
        if (!id || seen.has(id)) continue;
        seen.add(id);

        const textEl = art.querySelector('[data-testid="tweetText"]');
        const text = textEl ? textEl.innerText.trim() : '';
        const createdAt = timeEl ? timeEl.getAttribute('datetime') || '' : '';

        const photoEl = art.querySelector('[data-testid="tweetPhoto"] img');
        const imageUrl = photoEl ? photoEl.getAttribute('src') || null : null;

        const socialCtx = art.querySelector('[data-testid="socialContext"]');
        const isPinned = socialCtx ? /pinned|مثبت/i.test(socialCtx.innerText || '') : false;

        results.push({
          id,
          url: `https://x.com/${handle}/status/${id}`,
          text,
          createdAt,
          imageUrl,
          isPinned,
        });
      }

      // Sort strictly by newest timestamp first so latest tweet is always #1
      results.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
      return results.slice(0, 3);
    }, HANDLE);

    if (!extracted || extracted.length === 0) {
      console.log('No tweets extracted; keeping existing data/tweets.json untouched.');
      return;
    }

    const payload = {
      handle: `@${HANDLE}`,
      accountUrl: PROFILE_URL,
      updatedAt: new Date().toISOString(),
      tweets: extracted,
    };

    fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
    fs.writeFileSync(OUTPUT_FILE, JSON.stringify(payload, null, 2), 'utf8');
    console.log(`Updated data/tweets.json with ${extracted.length} latest tweets.`);
  } finally {
    await browser.close();
  }
}

fetchLatestTweets().catch((err) => {
  console.error('Tweet sync failed:', err.message);
  process.exit(0); // Never fail the workflow loudly if X rate-limits temporarily
});
