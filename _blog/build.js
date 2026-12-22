/* Builds /blog/ from _blog/posts/*.md. Run from the repo root: node _blog/build.js
   No packages needed. Cover images need ffmpeg on the PATH and are only made when missing.
   A post with a future `date` waits: it is left out until that day (Israel time). Test the whole queue
   with: BLOG_TODAY=2099-01-01 node _blog/build.js  (then rebuild normally before committing).
   Folders starting with "_" are not published by GitHub Pages. */
const fs=require("fs"),path=require("path"),{execFileSync}=require("child_process");
const ROOT=path.join(__dirname,".."),SITE="https://montaniez.com",NAME="Ido Montaniez";
const esc=s=>String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
const slugify=s=>s.toLowerCase().replace(/<[^>]+>/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
const nice=d=>new Date(d+"T12:00:00Z").toLocaleDateString("en-US",{year:"numeric",month:"long",day:"numeric",timeZone:"UTC"});
const write=(f,s)=>{const p=path.join(ROOT,f);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,s)};

/* ---------- small markdown: ## ###, lists, tables, > quotes, ``` blocks, links, **bold**, raw html blocks ---------- */
const inline=s=>esc(s).replace(/\[([^\]]+)\]\(([^)\s]+)\)/g,(m,t,u)=>`<a href="${u}"${/^https?:/.test(u)?' target="_blank" rel="noopener"':""}>${t}</a>`)
  .replace(/\*\*([^*]+)\*\*/g,"<strong>$1</strong>").replace(/(^|[\s(])\*([^*\s][^*]*)\*/g,"$1<em>$2</em>").replace(/`([^`]+)`/g,"<code>$1</code>");
function md(src){
  const L=src.replace(/\r/g,"").split("\n"),out=[];let i=0;
  const special=/^(#{2,3} |- |\d+\. |> |\||```|<)/;
  while(i<L.length){
    const l=L[i];let m;
    if(!l.trim()){i++;continue}
    if(m=l.match(/^(#{2,3}) (.+)/)){const n=m[1].length;out.push(`<h${n} id="${slugify(m[2])}">${inline(m[2])}</h${n}>`);i++;continue}
    if(l.startsWith("```")){const b=[];i++;while(i<L.length&&!L[i].startsWith("```"))b.push(L[i++]);i++;out.push(`<pre tabindex="0">${esc(b.join("\n"))}</pre>`);continue}
    if(l.startsWith("<")){const b=[];while(i<L.length&&L[i].trim())b.push(L[i++]);out.push(b.join("\n"));continue}
    if(l.startsWith("|")){const r=[];while(i<L.length&&L[i].startsWith("|"))r.push(L[i++].split("|").slice(1,-1).map(c=>inline(c.trim())));
      out.push(`<div class="table" tabindex="0"><table><thead><tr>${r[0].map(c=>`<th scope="col">${c}</th>`).join("")}</tr></thead><tbody>${r.slice(2).map(x=>`<tr>${x.map(c=>`<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`);continue}
    if(/^(- |\d+\. )/.test(l)){const o=/^\d/.test(l),re=o?/^\d+\. /:/^- /,b=[];while(i<L.length&&re.test(L[i]))b.push(`<li>${inline(L[i++].replace(re,""))}</li>`);out.push(`<${o?"ol":"ul"}>${b.join("")}</${o?"ol":"ul"}>`);continue}
    if(l.startsWith("> ")){const b=[];while(i<L.length&&L[i].startsWith("> "))b.push(L[i++].slice(2));out.push(`<blockquote><p>${inline(b.join(" "))}</p></blockquote>`);continue}
    const b=[];while(i<L.length&&L[i].trim()&&(!b.length||!special.test(L[i])))b.push(L[i++]);out.push(`<p>${inline(b.join(" "))}</p>`);
  }
  return out.join("\n");
}

/* ---------- read and check posts ---------- */
const TODAY=process.env.BLOG_TODAY||new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jerusalem"}).format(new Date());
const all=fs.readdirSync(path.join(__dirname,"posts")).filter(f=>f.endsWith(".md")).map(f=>{
  const raw=fs.readFileSync(path.join(__dirname,"posts",f),"utf8").replace(/\r/g,""),m=raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if(!m)throw new Error(f+": missing front matter");
  const p={slug:f.replace(/\.md$/,"")};m[1].split("\n").forEach(l=>{const k=l.indexOf(":");p[l.slice(0,k).trim()]=l.slice(k+1).trim()});
  for(const k of["title","seo","description","date","topic"])if(!p[k])throw new Error(`${f}: missing "${k}"`);
  if(!/^\d{4}-\d\d-\d\d$/.test(p.date))throw new Error(f+": bad date");
  if(p.seo.length>65)throw new Error(`${f}: seo title is ${p.seo.length} characters (max 65)`);
  if(p.description.length>160)throw new Error(`${f}: description is ${p.description.length} characters (max 160)`);
  p.updated=p.updated||p.date;p.html=md(m[2]);p.words=m[2].split(/\s+/).length;p.mins=Math.max(1,Math.round(p.words/220));
  p.url=`/blog/${p.slug}/`;p.cover=`/media/blog/${p.slug}.jpg`;p.related=(p.related||"").split(",").map(s=>s.trim()).filter(Boolean);
  return p;
}).sort((a,b)=>b.date.localeCompare(a.date)||(+a.order||99)-(+b.order||99)||a.slug.localeCompare(b.slug));
const posts=all.filter(p=>p.date<=TODAY),queue=all.filter(p=>p.date>TODAY);
const known=new Set(all.map(p=>p.slug));
const bySlug=Object.fromEntries(posts.map(p=>[p.slug,p]));

/* ---------- cover images ---------- */
function cover(p){
  const out=path.join(ROOT,p.cover);if(fs.existsSync(out))return;
  fs.mkdirSync(path.dirname(out),{recursive:true});
  const font=["C:/Windows/Fonts/impact.ttf","/System/Library/Fonts/Supplemental/Impact.ttf","/usr/share/fonts/truetype/msttcorefonts/Impact.ttf"].find(f=>fs.existsSync(f));
  if(!font)throw new Error("Impact font not found for cover images");
  const lines=[""];for(const w of (p.cover_text||p.title).toUpperCase().split(" ")){const c=lines[lines.length-1];(c+" "+w).trim().length>22?lines.push(w):lines[lines.length-1]=(c+" "+w).trim()}
  const size=lines.length>3?92:112,lh=size*1.14,y0=(630-lines.length*lh)/2+10,F=font.replace(":","\\:"),
    T=s=>s.replace(/\\/g,"").replace(/['’]/g,"’").replace(/%/g,"\\%").replace(/:/g,"\\:").replace(/,/g,"\\,");
  const v=[`drawbox=x=0:y=0:w=14:h=630:color=0xff3d1f:t=fill`,...lines.map((l,i)=>`drawtext=expansion=none:fontfile='${F}':text='${T(l).replace(/\\%/g,"%")}':fontcolor=0xf2efe9:fontsize=${size}:x=72:y=${Math.round(y0+i*lh)}`),
    `drawtext=fontfile='${F}':text='IDO MONTANIEZ':fontcolor=0xf2efe9:fontsize=30:x=72:y=52`,`drawtext=fontfile='${F}':text='MONTANIEZ.COM/BLOG':fontcolor=0xff3d1f:fontsize=26:x=72:y=556`].join(",");
  execFileSync("ffmpeg",["-y","-v","error","-f","lavfi","-i","color=0x0d0d0f:s=1200x630","-vf",v,"-frames:v","1","-q:v","3",out],{stdio:"inherit"});
}
all.forEach(cover);
/* a waiting post must not leave a page behind, for example after testing the queue */
queue.forEach(p=>fs.rmSync(path.join(ROOT,"blog",p.slug),{recursive:true,force:true}));

/* ---------- pages ---------- */
const ICON=fs.readFileSync(path.join(ROOT,"index.html"),"utf8").match(/<link rel="icon"[^>]*>/)[0];
const person={"@type":"Person","@id":SITE+"/#ido",name:NAME,url:SITE+"/",image:SITE+"/portrait.jpg",jobTitle:"Video Editor, Filmmaker and Creative Director",sameAs:["https://www.linkedin.com/in/ido-digital-creation/"]};
const ld=o=>`<script type="application/ld+json">${JSON.stringify(o).replace(/</g,"\\u003c")}</script>`;
const page=({title,desc,url,img,type,extra="",data,body})=>`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${SITE+url}">
<meta name="robots" content="index,follow,max-image-preview:large">
<meta property="og:type" content="${type}">
<meta property="og:site_name" content="${NAME}">
<meta property="og:url" content="${SITE+url}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${SITE+img}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${SITE+img}">
${extra}<link rel="alternate" type="application/rss+xml" title="${NAME} blog" href="/blog/feed.xml">
${ICON}
<meta name="theme-color" content="#09090a">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Anton&family=Instrument+Serif:ital@0;1&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/blog/blog.css">
${data.map(ld).join("\n")}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="bar"><a class="brand" href="/">${NAME}<i>.</i></a>
<nav aria-label="Main"><a class="w" href="/#work">Work</a><a class="w" href="/#services">Services</a><a href="/blog/"${url==="/blog/"?' aria-current="page"':""}>Blog</a><a class="hire" href="/#contact">Hire me</a></nav></header>
<main id="main">
${body}
</main>
<footer class="mono"><span>© ${new Date().getFullYear()} ${NAME} · Remote, worldwide</span><span><a href="/">Portfolio</a> · <a href="/blog/feed.xml">RSS</a> · <a href="https://www.linkedin.com/in/ido-digital-creation/" target="_blank" rel="noopener">LinkedIn</a></span></footer>
</body>
</html>
`;
const crumbs=l=>({"@context":"https://schema.org","@type":"BreadcrumbList",itemListElement:l.map(([name,u],i)=>({"@type":"ListItem",position:i+1,name,item:SITE+u}))});
const row=(p,h)=>`<li><a href="${p.url}"><span class="mono">${esc(p.topic)}</span><div><${h}>${esc(p.title)}</${h}><p>${esc(p.description)}</p></div><time class="mono" datetime="${p.date}">${nice(p.date)}</time></a></li>`;
const cta=`<aside class="cta"><h2>Need an editor? <em>Let's make it.</em></h2><p>I edit, shoot and direct video for brands, newsrooms and creators, remotely and worldwide.</p><div class="btns"><a class="btn fill" href="/#contact">Start a project</a><a class="btn" href="/#work">Watch my work</a></div></aside>`;

for(const p of posts){
  for(const r of p.related)if(!known.has(r))throw new Error(`${p.slug}: related post "${r}" does not exist`);
  const rel=[...p.related.map(r=>bySlug[r]).filter(Boolean),...posts.filter(x=>x!==p&&!p.related.includes(x.slug))].slice(0,3);
  const toc=[...p.html.matchAll(/<h2 id="([^"]+)">(.*?)<\/h2>/g)];
  write(`blog/${p.slug}/index.html`,page({title:p.seo,desc:p.description,url:p.url,img:p.cover,type:"article",
    extra:`<meta property="article:published_time" content="${p.date}">\n<meta property="article:modified_time" content="${p.updated}">\n`,
    data:[{"@context":"https://schema.org","@type":"BlogPosting",headline:p.title,description:p.description,image:SITE+p.cover,datePublished:p.date,dateModified:p.updated,author:person,publisher:person,mainEntityOfPage:SITE+p.url,articleSection:p.topic,wordCount:p.words,inLanguage:"en"},crumbs([["Home","/"],["Blog","/blog/"],[p.title,p.url]])],
    body:`<article class="post">
<p class="mono crumb"><a href="/blog/">Blog</a> / ${esc(p.topic)}</p>
<h1>${esc(p.title)}</h1>
<p class="mono meta">By <a href="/#about">${NAME}</a> · <time datetime="${p.date}">${nice(p.date)}</time>${p.updated!==p.date?` · Updated <time datetime="${p.updated}">${nice(p.updated)}</time>`:""} · ${p.mins} min read</p>
${toc.length>3?`<nav class="toc" aria-label="In this article"><p class="mono">In this article</p><ol>${toc.map(t=>`<li><a href="#${t[1]}">${t[2]}</a></li>`).join("")}</ol></nav>`:""}
<div class="prose">
${p.html}
</div>
${cta}
</article>
<section class="more"><h2>Keep <em>reading</em></h2><ul class="list">${rel.map(r=>row(r,"h3")).join("")}</ul></section>`}));
}
const D="Practical guides to hiring video editors, planning video and making content people actually watch, from video editor and creative director Ido Montaniez.";
write("blog/index.html",page({title:"Blog: Video Editing and Content Creation | Ido Montaniez",desc:D,url:"/blog/",img:"/media/og.jpg",type:"website",
  data:[{"@context":"https://schema.org","@type":"Blog",name:NAME+" blog",description:D,url:SITE+"/blog/",author:person,blogPost:posts.map(p=>({"@type":"BlogPosting",headline:p.title,url:SITE+p.url,datePublished:p.date}))},crumbs([["Home","/"],["Blog","/blog/"]])],
  body:`<section class="index"><h1>The <em>blog</em></h1><p class="lead">Straight answers on hiring editors, planning video and making content people actually watch.</p><ul class="list">${posts.map(p=>row(p,"h2")).join("")}</ul>${cta}</section>`}));

/* ---------- feed and sitemap (homepage date is kept as it was) ---------- */
const rfc=d=>new Date(d+"T09:00:00Z").toUTCString();
write("blog/feed.xml",`<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>${NAME}: blog</title><link>${SITE}/blog/</link><atom:link href="${SITE}/blog/feed.xml" rel="self" type="application/rss+xml"/><description>${esc(D)}</description><language>en</language>
${posts.slice(0,30).map(p=>`<item><title>${esc(p.title)}</title><link>${SITE+p.url}</link><guid>${SITE+p.url}</guid><pubDate>${rfc(p.date)}</pubDate><description>${esc(p.description)}</description></item>`).join("\n")}
</channel></rss>
`);
const home=(fs.readFileSync(path.join(ROOT,"sitemap.xml"),"utf8").match(/montaniez\.com\/<\/loc><lastmod>([\d-]+)/)||[])[1];
const newest=posts.reduce((a,p)=>p.updated>a?p.updated:a,"");
write("sitemap.xml",`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${SITE}/</loc>${home?`<lastmod>${home}</lastmod>`:""}</url>
  <url><loc>${SITE}/blog/</loc><lastmod>${newest}</lastmod></url>
${posts.map(p=>`  <url><loc>${SITE+p.url}</loc><lastmod>${p.updated}</lastmod></url>`).join("\n")}
</urlset>
`);

/* ---------- check internal links ---------- */
let bad=0;const homeIds=new Set([...fs.readFileSync(path.join(ROOT,"index.html"),"utf8").matchAll(/id="([^"]+)"/g)].map(m=>m[1]));
for(const f of["blog/index.html",...posts.map(p=>`blog/${p.slug}/index.html`)]){
  const h=fs.readFileSync(path.join(ROOT,f),"utf8");
  for(const[,u]of h.matchAll(/(?:href|src)="([/#][^"]*)"/g)){
    const[a,id]=u.split("#");let ok=true;
    if(a){const t=path.join(ROOT,a.endsWith("/")?a+"index.html":a);ok=fs.existsSync(t);if(ok&&id)ok=a==="/"?homeIds.has(id):fs.readFileSync(t,"utf8").includes(`id="${id}"`)}
    else if(id)ok=h.includes(`id="${id}"`);
    if(!ok){bad++;console.error("BROKEN LINK",f,u)}
  }
}
if(bad)process.exit(1);
console.log(`Built ${posts.length} posts, index, feed and sitemap. Internal links OK.`);
console.log(`Waiting: ${queue.length}${queue.length?`, from ${queue[queue.length-1].date} to ${queue[0].date}`:""}`);
if(process.argv.includes("--list"))all.forEach(p=>console.log(` ${p.date} ${p.slug} (${p.words} words)`));
