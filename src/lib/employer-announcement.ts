import {readEmployerHome,readPublicCareerResource} from "./workspace-ats-home.ts";
import {newsDomain,validateNews,type News,type NewsResult} from "./workspace-news.ts";

// No cookies, browser session or credit-bearing vendor. Only the linked
// employer and its www alias, via the same pinned public-IP reader as careers.
const sources = new Map<string,{expires:number;data:Promise<News|null>}>();
let inFlight=0;
function owned(page:URL,link:unknown){
  if(typeof link!=="string"||!link||link.length>650)return;
  try{
    const url=new URL(link,page);
    if(url.protocol!=="https:"||url.username||url.password||url.port||url.search||
      url.hostname.replace(/^www\./,"")!==page.hostname.replace(/^www\./,""))return;
    url.hash="";
    return url;
  }catch{return}
}
export function announcementPage(page:URL,html:string){
  const articles:{url:string;title:string;published_date:string}[]=[];
  let room:URL|undefined;
  const clean=(text:string)=>text.replace(/<[^>]{1,300}>/g," ").replace(/&amp;/gi,"&").replace(/\s+/g," ").trim();
  const add=(link:unknown,title:unknown,stamp:unknown)=>{
    const url=owned(page,link);
    if(!url||typeof title!=="string"||typeof stamp!=="string")return;
    const article={url:url.href,title:clean(title),published_date:stamp};
    if(validateNews([article],page.hostname))articles.push(article);
  };
  for(const match of html.matchAll(/<script\b[^>]{0,400}type\s*=\s*["']application\/ld\+json["'][^>]{0,250}>([\s\S]*?)<\/script>/gi)){
    if(match[1].length>120000)continue;
    try{
      const data=JSON.parse(match[1]);
      const list=Array.isArray(data)?data:Array.isArray(data?.["@graph"])?data["@graph"]:[data];
      for(const item of list.slice(0,60)){
        if(["NewsArticle","Article","BlogPosting"].includes(item?.["@type"]))
          add(item.url||item.mainEntityOfPage?.["@id"]||item["@id"]||page.href,item.headline,item.datePublished);
      }
    }catch{/* malformed structured data is not evidence */}
  }
  for(const match of html.matchAll(/<article\b[^>]{0,350}>([\s\S]{0,9000}?)<\/article>/gi)){
    const body=match[1],stamp=body.match(/<time\b[^>]{0,250}datetime=["']([^"']+)["']/i)?.[1];
    const heading=body.match(/<h[1-5]\b[^>]*>([\s\S]{1,420}?)<\/h[1-5]>/i)?.[1];
    const url=body.match(/<a\b[^>]{0,300}href=["']([^"']+)["']/i)?.[1];
    if(heading&&url&&stamp)add(url,heading,stamp);
  }
  for(const match of html.matchAll(/<a\b[^>]{0,300}href=["']([^"']+)["']/gi)){
    const url=owned(page,match[1]);
    if(url&&/^\/(?:(?:en|ar)(?:-[a-z]{2})?\/)?(?:news|newsroom|media-cent(?:er|re)|press-releases|media\/news)\/?$/i.test(url.pathname)){
      room=url;break;
    }
  }
  return {article:validateNews(articles,page.hostname),room};
}
async function scan(domain:string){
  if(inFlight>=3)return null;
  inFlight++;
  try{
    const host="www."+domain;
    const url=new URL("https://"+host+"/");
    const home=await readEmployerHome(domain,host).catch(()=>null);
    if(!home)return null;
    const {article,room}=announcementPage(url,home);
    if(article||!room)return article;
    const list=await readPublicCareerResource(room,"text/html",550000);
    return announcementPage(room,list).article;
  }catch{return null}finally{inFlight--}
}
export async function employerAnnouncement(raw:string,previous:NewsResult):Promise<NewsResult>{
  const domain=newsDomain(raw||"");
  if(!domain||previous.source||process.env.DEMO_MODE==="true"||process.env.NODE_TEST_CONTEXT)return previous;
  const now=Date.now();
  let saved=sources.get(domain);
  if(!saved||now>=saved.expires){
    if(sources.size>=900)sources.delete(sources.keys().next().value!);
    saved={expires:now+6*3600000,data:scan(domain)};
    sources.set(domain,saved);
  }
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    const source=await Promise.race([saved.data,new Promise<null>(resolve=>{timer=setTimeout(()=>resolve(null),3500)})]);
    if(source)return {source,newsStatus:"found",newsReason:"Dated article from the employer’s public website."};
    return {...previous,newsReason:(previous.newsReason||"")+" No dated employer article verified."};
  }finally{clearTimeout(timer)}
}
