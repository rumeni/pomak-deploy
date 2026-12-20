import i18n, { type Language } from './i18n'
import { isInstalledApp } from './features/site/siteConfig'
import { tokens } from './lib/tokens'

/** Set on #root by the inline script when it put the prerendered landing page there (value: language). */
export const PRERENDER_ATTRIBUTE = 'data-prerendered'

/** The id of the <template> that holds the landing page prerendered in one language. */
export const landingTemplateId = (language: Language) => `pomak-landing-${language}`

/**
 * The prerendered HTML is the landing page as an anonymous visitor in a browser sees it, so only
 * that visit may hydrate it. Anything else (a session, the installed app, another address)
 * renders from scratch, exactly as before prerendering existed.
 */
export function canHydrateLanding(): boolean {
  const root = document.getElementById('root')
  return window.location.pathname === '/'
    && root?.getAttribute(PRERENDER_ATTRIBUTE) === i18n.language
    && !isInstalledApp()
    && !tokens.hasSession()
}

/**
 * Runs inline right after #root, before the first paint and long before the app's JavaScript.
 * It mirrors canHydrateLanding() and detectLanguage() in src/i18n; keep the three in step.
 */
export const LANDING_INJECT_SCRIPT = `(function(){try{
var root=document.getElementById('root');if(!root||location.pathname!=='/')return;
var C=window.Capacitor;if(C&&C.isNativePlatform&&C.isNativePlatform())return;
if(window.matchMedia&&window.matchMedia('(display-mode: standalone)').matches)return;
var s=null;try{s=window.localStorage}catch(e){}
if(s&&(s.getItem('pomak.session-id')||s.getItem('pomak.refresh')))return;
var lang=null;if(s){var saved=s.getItem('pomak.lang');if(saved==='sr-Latn'||saved==='en')lang=saved}
if(!lang){var tags=navigator.languages&&navigator.languages.length?navigator.languages:[navigator.language];
var sr=['sr','hr','bs','sh','cnr','me'];
for(var i=0;i<tags.length&&!lang;i++){var b=String(tags[i]||'').toLowerCase().split('-')[0];
if(sr.indexOf(b)>=0)lang='sr-Latn';else if(b==='en')lang='en'}}
lang=lang||'en';
var t=document.getElementById('pomak-landing-'+lang);if(!t)return;
root.appendChild(document.importNode(t.content,true));
root.setAttribute('${PRERENDER_ATTRIBUTE}',lang);document.documentElement.lang=lang;
}catch(e){}})();`
