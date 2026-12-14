export function publicHttps(value){
 try{const u=new URL(String(value));const h=u.hostname.toLowerCase();
 if(u.protocol!=="https:"||u.username||u.password||u.port||!h.includes(".")||h.endsWith(".local")||h.endsWith(".localhost")||h.endsWith(".internal")||h.endsWith(".test")||/^\d/.test(h)||h.includes(":")||u.href.length>500)return null;
 return u.href;
 }catch{return null;}
}
export function positiveId(value){const s=String(value).trim();return /^[1-9]\d{0,14}$/.test(s)?s:null;}
export function parsePartner(value){const p=String(value).split("|").map(s=>s.trim());if(p.length!==2||!p[0]||p[0].length>80)return null;const website=publicHttps(p[1]);return website?{name:p[0],website}:null;}
export function parseSponsor(value){const p=String(value).split("|").map(s=>s.trim());if(p.length!==8)return null;const [partner,chain,title,description,raw,start,end,cap]=p;const destination=publicHttps(raw);const date=s=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+"T00:00:00Z"))&&new Date(s+"T00:00:00Z").toISOString().slice(0,10)===s;const maxViews=Number(cap);
 if(!positiveId(partner)||!["base","optimism","ink"].includes(chain)||!title||title.length>100||!description||description.length>400||!destination||!date(start)||!date(end)||end<=start||!/^\d+$/.test(cap)||!Number.isSafeInteger(maxViews)||maxViews<1||maxViews>1000000)return null;
 return {partner,chain,title,description,destination,start:start+"T00:00:00Z",end:end+"T00:00:00Z",maxViews};
}
export function parseMoney(value){const p=String(value).trim().split(/\s+/);if(p.length!==4&&p.length!==5)return null;const [campaign,currency,amount,reference,original]=p;if(!positiveId(campaign)||!["GBP","USD","EUR"].includes(currency)||!/^\d{1,9}(?:\.\d{1,2})?$/.test(amount)||!/^[-A-Za-z0-9_]{1,80}$/.test(reference)||(original&&!positiveId(original)))return null;const [whole,frac=""]=amount.split(".");const minor=BigInt(whole)*100n+BigInt(frac.padEnd(2,"0"));if(minor<1n||minor>100000000000n)return null;return {campaign,currency,minor:minor.toString(),reference,original:original??null};}
export function currencyAmount(minor,currency){const n=BigInt(minor),a=n<0n?-n:n;return (n<0n?"-":"")+currency+" "+(a/100n).toString()+"."+(a%100n).toString().padStart(2,"0");}
export function interestRate(views,interest){return views>0?(interest/views*100).toFixed(1)+"%":"0.0%";}
