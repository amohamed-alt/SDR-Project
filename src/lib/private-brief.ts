// A paste guard for the app's own internal markers. This does not inspect
// contact information or attempt to classify the user's free text.
export function privateBriefText(value:string){
 const s=value.normalize("NFKC").replace(/\p{Cf}/gu,"").replace(/\s+/gu," ");
 return /\bprivate sales brief\b|\b(?:rep label|check with buyer)\s*[·:•]|\bno labelled reply on this card\b|\binterest, fit and attendance are unconfirmed\b|\bcheck the original reply\.?\s*illustration only\b|\bconfirm the buyer[’']s priority, current process and agreed next step\b/iu.test(s);
}
