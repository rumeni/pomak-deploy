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

/** detectLanguage() from src/i18n for the inline scripts, which run before any module. */
const DETECT_LANGUAGE = `function pomakLanguage(s){var lang=null;
if(s){try{var saved=s.getItem('pomak.lang');if(saved==='sr-Latn'||saved==='en')lang=saved}catch(e){}}
if(!lang){var tags=navigator.languages&&navigator.languages.length?navigator.languages:[navigator.language];
var sr=['sr','hr','bs','sh','cnr','me'];
for(var i=0;i<tags.length&&!lang;i++){var b=String(tags[i]||'').toLowerCase().split('-')[0];
if(sr.indexOf(b)>=0)lang='sr-Latn';else if(b==='en')lang='en'}}
return lang||'en'}`

/**
 * Runs inline in <head> on every address: starts the visitor's language chunk with the entry
 * script instead of after it, since src/i18n only asks for it once it runs.
 */
export function languagePreloadScript(chunks: Record<Language, string>): string {
  return `(function(){try{${DETECT_LANGUAGE}
var s=null;try{s=window.localStorage}catch(e){}
var href=${JSON.stringify(chunks)}[pomakLanguage(s)];
var l=document.createElement('link');l.rel='modulepreload';l.href=href;l.crossOrigin='';document.head.appendChild(l);
}catch(e){}})();`
}

/** Set on <html> by the head script when this visit gets the prerendered landing page (value: language). */
export const LANDING_ATTRIBUTE = 'data-landing'

/**
 * Runs inline at the end of <head>, after the stylesheet: decides whether this visit gets the
 * prerendered landing page and in which language. It mirrors canHydrateLanding() and
 * detectLanguage() in src/i18n; keep them in step. While it is set, the body's textured
 * background (an image, so it would count as the first contentful paint) stays off: the landing
 * page covers it anyway, and the first paint is then the page itself.
 * It also asks for the wordmark's font now; the browser would otherwise decode it only once
 * text needs it, and text waiting on a font is invisible.
 */
export const LANDING_DECIDE_SCRIPT = `(function(){try{${DETECT_LANGUAGE}
try{document.fonts.load('750 1em "Geist Variable"','POMAK')}catch(e){}
if(location.pathname!=='/')return;
var C=window.Capacitor;if(C&&C.isNativePlatform&&C.isNativePlatform())return;
if(window.matchMedia&&window.matchMedia('(display-mode: standalone)').matches)return;
var s=null;try{s=window.localStorage}catch(e){}
if(s&&(s.getItem('pomak.session-id')||s.getItem('pomak.refresh')))return;
document.documentElement.setAttribute('${LANDING_ATTRIBUTE}',pomakLanguage(s));
}catch(e){}})();`

/** Runs inline right after #root: puts the landing page the head script chose into it. */
export const LANDING_INJECT_SCRIPT = `(function(){try{
var lang=document.documentElement.getAttribute('${LANDING_ATTRIBUTE}');
var root=document.getElementById('root');var t=lang&&document.getElementById('pomak-landing-'+lang);
if(!root||!t){document.documentElement.removeAttribute('${LANDING_ATTRIBUTE}');return}
root.appendChild(document.importNode(t.content,true));
root.setAttribute('${PRERENDER_ATTRIBUTE}',lang);document.documentElement.lang=lang;
}catch(e){}})();`
