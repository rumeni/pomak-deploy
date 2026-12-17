# Public legal pages / Google OAuth branding

- Privacy policy: `https://pomak-web.vercel.app/privatnost`
- Terms: `https://pomak-web.vercel.app/uslovi-koriscenja`
- Homepage: `https://pomak-web.vercel.app`

Before public release, confirm the actual data controller (an individual is possible for an MVP), an active public email address, data retention / backup periods, service providers, processing grounds including health-related information, cross-border transfers and the actual deletion behavior. Have the notices reviewed against the applicable data protection and consumer rules. The proposed email `kontakt@pomak.rs` is only a suggestion, not a verified mailbox.

Set public build variables `VITE_LEGAL_CONTROLLER` (name and contact address of the actual controller) and `VITE_LEGAL_CONTACT_EMAIL` in the production release configuration for web and subsequent Android builds. Neither is a secret. Both pages visibly indicate draft status until configured; a configured contact is not a substitute for reviewing the notices. Review the effective version date before publishing.

After the normal gated production CI deployment, verify both direct URLs (including refresh) in an incognito browser, check both languages and the homepage footer, login, registration and profile links. Verify pages are available without the API. Use the URLs in Google Auth Platform → Branding, save, then Audience → Publish app. Google may require verification of domain ownership.

Google sign-in still requires its separate client ID configuration; legal pages do not change authentication or start collecting additional data.
