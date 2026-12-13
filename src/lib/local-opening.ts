import type {OutreachLanguage} from "./outreach-copy.ts";

// Apply to the unedited draft at display time. This data stays in the tab.
// Only change a recognized greeting or introduction, never rewrite the body.
export function localOpening(body:string,lang:OutreachLanguage,name:string,opening:string):string {
  const ar=lang==="ar";
  const greeting=ar?/^(هلا|مرحباً|مرحبا|أهلاً|أهلا|السلام عليكم)(?: [^،\n]{1,55})?،/:/^(Hi|Hello|Dear)(?: [^,\n]{1,55})?,/;
  const intro=ar?/^((?:معك|أنا) [^.\n]{1,40} من (?:تالنتيرا|إيفاليوفاي)\.)\s+/:
    /^((?:it[’']s )?[^\n.]{1,40} (?:here )?from (?:Talentera|Evalufy)(?: here)?\.)\s+/i;
  const person=name.trim(),detail=opening.trim();
  if(!person&&!detail)return body;
  const match=body.match(greeting);
  const hi=person?(match?.[1]||(ar?"مرحباً":"Hi"))+" "+person+(ar?"،":","):match?.[0]||"";
  const rest=body.slice(match?.[0].length||0);
  if(!detail)return hi+(match?rest:" "+rest);
  const blank=/^\s*\n/.test(rest)?"\n\n":" ";
  const text=rest.trimStart();
  const head=text.match(intro)?.[1]||"";
  const tail=text.slice(head.length).trimStart();
  const line=/[؟?!.…]$/u.test(detail)?detail:detail+".";
  const content=tail.startsWith(detail)?tail:line+(tail?blank+tail:"");
  return (hi?hi+blank:"")+(head?head+" ":"")+content;
}
