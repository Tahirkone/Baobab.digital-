const SUPABASE_ORIGIN = "https://viqburwdsjdatystlaxf.supabase.co";
const PROXY_PREFIX = "/supabase/";
const OTA_PATH = "/ota/check";
const OTA_RELEASES_API = "https://api.github.com/repos/Tahirkone/Baobab.digital-/releases?per_page=100";
const OTA_TAG_PREFIX = "nexo-client-ota-";

interface Env { ASSETS: Fetcher; }
interface GitHubRelease {
  tag_name?: string; draft?: boolean; prerelease?: boolean; published_at?: string;
  assets?: Array<{ name?: string; browser_download_url?: string }>;
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: {
    "Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store",
    "Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"POST, OPTIONS, GET",
    "Access-Control-Allow-Headers":"Content-Type"
  }});
}
function parseVersion(value: unknown): number[] | null {
  if (typeof value !== "string") return null;
  const match=value.trim().replace(/^v/,"").match(/^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/);
  return match ? match.slice(1,4).map(Number) : null;
}
function isNewer(candidate: string, current: unknown): boolean {
  const next=parseVersion(candidate); if (!next) return false;
  const previous=parseVersion(current)||[0,0,0];
  for(let i=0;i<3;i++){if(next[i]!==previous[i]) return next[i]>previous[i];}
  return false;
}
async function getLatestOta(cache: Cache): Promise<{version:string;url:string;checksum:string}|null> {
  const key=new Request("https://nexo-ota-cache.invalid/latest-client-release");
  const cached=await cache.match(key);
  if(cached) return await cached.json() as {version:string;url:string;checksum:string}|null;
  const response=await fetch(OTA_RELEASES_API,{headers:{
    Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28","User-Agent":"NEXO-Client-OTA"
  }});
  if(!response.ok) throw new Error("Impossible de consulter les versions NEXO.");
  const releases=await response.json() as GitHubRelease[];
  const release=releases.filter(x=>!x.draft&&!x.prerelease&&x.tag_name?.startsWith(OTA_TAG_PREFIX))
    .sort((a,b)=>String(b.published_at||"").localeCompare(String(a.published_at||"")))[0];
  if(!release) return null;
  const metaAsset=release.assets?.find(x=>x.name==="nexo-client-update.json");
  const zipAsset=release.assets?.find(x=>x.name==="nexo-client-update.zip");
  if(!metaAsset?.browser_download_url||!zipAsset?.browser_download_url) throw new Error("Publication OTA incomplète.");
  const metaResponse=await fetch(metaAsset.browser_download_url,{headers:{"User-Agent":"NEXO-Client-OTA"}});
  if(!metaResponse.ok) throw new Error("Manifeste OTA inaccessible.");
  const meta=await metaResponse.json() as {version?:string;checksum?:string};
  if(!meta.version||!meta.checksum) throw new Error("Manifeste OTA invalide.");
  const result={version:meta.version,checksum:meta.checksum,url:zipAsset.browser_download_url};
  await cache.put(key,new Response(JSON.stringify(result),{headers:{"Content-Type":"application/json","Cache-Control":"max-age=300"}}));
  return result;
}
export default {
  async fetch(request:Request,env:Env):Promise<Response>{
    const incoming=new URL(request.url);
    if(incoming.pathname===OTA_PATH){
      if(request.method==="OPTIONS") return json({},204);
      if(request.method!=="POST") return json({error:"method_not_allowed",message:"Méthode non autorisée."},405);
      try{
        const app=await request.json() as {app_id?:string;platform?:string;version_name?:string};
        if(app.app_id!=="bf.nexo.client"||app.platform!=="android")
          return json({error:"unsupported_client",message:"Cette mise à jour concerne uniquement NEXO CLIENT Android."});
        const latest=await getLatestOta(caches.default);
        if(!latest||!isNewer(latest.version,app.version_name))
          return json({error:"no_new_version_available",message:"NEXO est déjà à jour."});
        return json(latest);
      }catch(error){
        console.error("NEXO OTA check failed:",error);
        return json({error:"ota_check_failed",message:"La vérification des mises à jour est momentanément indisponible."},503);
      }
    }
    if(incoming.pathname.startsWith(PROXY_PREFIX)){
      const upstreamUrl=new URL(incoming.pathname.slice(PROXY_PREFIX.length)+incoming.search,SUPABASE_ORIGIN+"/");
      const upstreamRequest=new Request(upstreamUrl.toString(),request);
      const response=await fetch(upstreamRequest);
      const location=response.headers.get("Location");
      if(location){
        try{
          const redirected=new URL(location);
          if(redirected.origin===SUPABASE_ORIGIN){
            const headers=new Headers(response.headers);
            headers.set("Location","/supabase"+redirected.pathname+redirected.search+redirected.hash);
            return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
          }
        }catch{/* Conserver les redirections relatives. */}
      }
      return response;
    }
    return env.ASSETS.fetch(request);
  }
};
