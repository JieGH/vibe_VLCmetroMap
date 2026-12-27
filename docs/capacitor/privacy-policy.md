# Xarxa privacy policy

The policy is a static page, not a document in this folder, so that its text exists in one place only:

- Spanish: `public/privacy.html`, at https://xarxa.net/privacy
- English: `public/privacy/en.html`, at https://xarxa.net/privacy/en
- Style for both: `public/privacy/privacy.css`

Edit those files, and keep the two languages saying the same. The page needs no JavaScript and no build step: Vite copies `public/` into `dist/`, and the Cloudflare Worker serves `/privacy` from `privacy.html` (static assets answer a path before the app's single-page fallback does). `server/app.js` (`npm run serve`) does the same. The page is also shipped inside the native apps, but the apps link to the https address, which is also the URL to enter in Play Console.

When what the app sends changes (ADR-0029, `src/utils/telemetry.js`, `netlify/functions/`, `server/usage/usageLog.js`), change both pages in the same commit, and `data-safety.md` too. The text names the app version and a date at its top; set them at release. Nobody has had the text checked by a lawyer or data protection professional, and the legal basis section (legitimate interest for reports, Article 6(1)(f), with the right to object by turning the switch off) is the owner's decision, and whether EU or Spanish rules require consent has not been checked (#403).
