import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signInWithRedirect, createUserWithEmailAndPassword, signInWithEmailAndPassword, sendPasswordResetEmail, sendEmailVerification, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, onSnapshot, setDoc, addDoc, updateDoc, deleteDoc, deleteField, arrayUnion, writeBatch, serverTimestamp, query, where, orderBy, limit } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig, ADMIN_EMAIL } from "./config.js?v=9";

const KINDS={
  event:{label:"Common room event",tab:"events",ico:"🎉",dated:true,resp:"I'm going",respd:"Going"},
  outing:{label:"Outing",tab:"events",ico:"🚶",dated:true,resp:"Count me in",respd:"Joining"},
  help:{label:"Help needed",tab:"help",ico:"🤝",dated:true,resp:"I can help",respd:"Offered to help",close:["Mark covered","Covered"]},
  maint:{label:"Maintenance pro",tab:"maint",ico:"🛠️",resp:"I've used them too",respd:"Also vouched for by"},
  rec:{label:"Recommendation",tab:"recs",ico:"🔧",resp:"I've used them too",respd:"Also vouched for by"},
  free:{label:"Free to a good home",tab:"share",ico:"🎁",resp:"I'd like it",respd:"Interested",close:["Mark taken","Taken"]},
  sell:{label:"For sale",tab:"share",ico:"🏷️",resp:"I'm interested",respd:"Interested",close:["Mark sold","Sold"]},
  lend:{label:"Available to borrow",tab:"share",ico:"🧰",resp:"I'd like to borrow",respd:"Asked to borrow",close:["Mark lent out","Lent out"]},
  q:{label:"Question, comment or concern",tab:"questions",ico:"❓",resp:"I'm wondering too",respd:"Also wondering",close:["Mark answered","Answered"]},
  idea:{label:"Idea for the building",tab:"ideas",ico:"💡",resp:"+1 Great idea",respd:"Supported by"}
};
const TABS=[["home","Home"],["events","Events"],["help","Help"],["maint","Maintenance"],["recs","Recommendations"],["share","Marketplace"],["questions","Questions"],["ideas","Ideas"],["neighbors","Neighbors"]];
const CATS=["Cleaner","Pet care","Babysitter","Movers","Restaurant or shop","Other"];
const MCATS=["Handyman","Plumber","Electrician","Heating & cooling","Appliance repair","Windows & doors","Painter","Flooring","Locksmith","General contractor","Other repairs"];
const digits=s=>String(s||"").replace(/\D/g,"");
const GROUPS={"group:board":"the HOA board","group:staff":"our building staff","group:all":"all my neighbors"};
const AVC=["#0f4c5c","#e8573a","#7a5af5","#1f8a70","#c9822b","#3d6fd6","#b8467a"];
const $=s=>document.querySelector(s);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const today=()=>{const d=new Date();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0")};
const ago=t=>{const s=(Date.now()-t)/1000;if(s<3600)return Math.max(1,Math.round(s/60))+" min ago";if(s<86400)return Math.round(s/3600)+" h ago";const d=Math.round(s/86400);return d<14?d+" day"+(d>1?"s":"")+" ago":new Date(t).toLocaleDateString(undefined,{month:"short",day:"numeric"})};
const tags=s=>String(s||"").split(",").map(x=>x.trim()).filter(Boolean);
const MON=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

let auth,db,me=null,authUser=null,isAdmin=false;
let members={},verified={},posts={},kudos={},requests={},lastpost={},feedback={},myReq=null,dirLoaded=false;
let tab=location.hash.slice(1)||"home",q="",editing=null,kind="event";const openThreads=new Set(),openBodies=new Set();
let unsubs=[];

function fail(t){$("#main").innerHTML=`<div class="panel"><h2>Can't open the board</h2><p>${esc(t)}</p></div>`}
function toast(t){const m=$("#toast")||Object.assign(document.body.appendChild(document.createElement("div")),{id:"toast"});m.style.cssText="position:fixed;left:50%;bottom:20px;transform:translateX(-50%);background:var(--ink);color:var(--bg);padding:12px 18px;border-radius:10px;max-width:90vw;z-index:9";m.textContent=t;clearTimeout(m._t);m._t=setTimeout(()=>m.remove(),4500)}

/* ---------- auto-moderation: block swearing, slurs and insults before anything is saved ---------- */
const BAD=[
  "f+u+c+k\\w*","f+u+k+\\w*","fck\\w*","motherf\\w*","sh+i+t+(s|ty|ter|head|heads|show|ting|ted|bag|bags)?","bullsh\\w*","bitch\\w*","cunts?","assholes?","arseholes?","dumbass\\w*","jackass\\w*","smartass\\w*",
  "dickheads?","pricks?","puss(y|ies)","bastards?","sluts?","slutty","whores?","twats?","wankers?","piss\\s*off","pissed\\s*off","goddamn\\w*","stfu","gtfo",
  "idiots?","idiotic","morons?","moronic","imbeciles?","losers?","scumbags?","shut\\s+up","kill\\s+yourself","kys","go\\s+to\\s+hell","drop\\s+dead",
  "retard\\w*","nigg\\w*","niggas?","fag\\w*","kikes?","spics?","chinks?","gooks?","wetbacks?","coons?","trann(y|ies)","dykes?","homos?","beaners?","towelheads?","ragheads?"
];
const BAD_RE=new RegExp("\\b("+BAD.join("|")+")\\b","i");
const LEET={"0":"o","1":"i","!":"i","3":"e","4":"a","@":"a","5":"s","$":"s","7":"t","*":"u"};
function flagged(...texts){
  for(const t of texts){if(!t)continue;
    const s=String(t).toLowerCase().replace(/[0-9!@$*]/g,c=>LEET[c]||c);
    const joined=s.replace(/\b(\w)[\s._-]+(?=\w\b)/g,"$1");   // f.u.c.k or f u c k
    const m=s.match(BAD_RE)||joined.match(BAD_RE);if(m)return m[0]}
  return null}
const modMsg=w=>`Let's keep Carlyle Connect friendly. Please reword “${w}” and try again.`;
/* ---------- house rules checks (posts and comments; not private notes, not the admin) ---------- */
const UNIT_RE=/\b(?:unit|units|apt|apartment|condo|suite)\s*#?\s*\d{1,4}[a-z]?\b|#\s?\d{2,4}[a-z]?\b/i;
const COMPLAINT_RE=/\b(?:noise|noisy|loud|stomp\w*|smok\w*|vap\w*|odou?r|smell\w*|bark\w*|rude|inconsiderate|disrespectful|annoying|complain\w*|harass\w*|sick of|fed up|trash|garbage|mess(?:y|es)?|dirty|filthy|creepy|stole|steal\w*|problem with|issue with|parks? in|parked in|keeps? (?:parking|blocking|leaving|slamming))\b/i;
const NEIGHBOR_RE=/\b(?:neighbou?rs?|upstairs|downstairs|next door|across the hall|below me|above me|whoever|the person who|the people in|the guy in|the woman in|the lady in|the tenants?|the owners? of|unit|apt)\b/i;
const HOA_RE=/\b(?:hoa dues|dues|special assessment|assessments?|bylaws?|cc&rs|ccrs|violations?|board vote|board meeting|reserve study|management company|property manager|hoa fees?)\b/i;
function ruleCheck(...texts){
  if(isAdmin)return null;
  const t=texts.filter(Boolean).join("\n");
  if(COMPLAINT_RE.test(t)&&(UNIT_RE.test(t)||NEIGHBOR_RE.test(t)))return {block:true,msg:"House rules 1 and 3: complaints about specific neighbors or units don't go on Carlyle Connect. Please contact the board or management, or send a private note to the admin."};
  if(HOA_RE.test(t))return {block:false,msg:"House rule 3: this sounds like HOA business. For official answers, contact the board or management directly. You can still post it if it's a general question."};
  return null;
}
const warned=new Set();
// returns true when the post may go ahead; shows the message otherwise
function passesRules(show,...texts){
  const r=ruleCheck(...texts);if(!r)return true;
  if(r.block){show(r.msg);return false}
  const key=texts.join("|");if(warned.has(key))return true;
  warned.add(key);show(r.msg+" Click again to post anyway.");return false;
}
// one post per 24 hours; anything more waits for the admin's approval (enforced in firestore.rules too)
const RULES=[
  ["Be a good neighbor.","Disagree about ideas, not people. No insults, harassment or name-calling, and no posts aimed at a specific unit or resident."],
  ["Keep it about the Carlyle, and keep it private.","Post things that matter to the building and the people in it. Don't share screenshots, neighbors' personal details or anything from the site outside it without permission."],
  ["This isn't the HOA.","Carlyle Connect is run by residents, for renters and owners alike. For official business like dues, repairs to common areas or rule violations, contact the board or management directly. Don't post complaints about specific neighbors here."]
];
const rulesList=()=>`<ol class="rules">${RULES.map(([t,d])=>`<li><b>${t}</b> ${d}</li>`).join("")}</ol>`;
const DAY_MS=864e5;
const canPostNow=()=>isAdmin||!lastpost[me]||Date.now()-lastpost[me]>=DAY_MS;
const nextFreeAt=()=>new Date((lastpost[me]||0)+DAY_MS).toLocaleString([],{weekday:"short",hour:"numeric",minute:"2-digit"});
const save=p=>p.catch(e=>{console.error(e);toast(e.code==="permission-denied"?"You don't have permission to do that yet.":"That didn't save. Check your connection and try again.")});

if(firebaseConfig.apiKey.startsWith("PASTE")){fail("Setup isn't finished: the Firebase settings in config.js still need to be filled in.")}
else{
  const app=initializeApp(firebaseConfig);auth=getAuth(app);
  // Local cache: returning visitors only download what changed, which keeps the building inside Firebase's free plan.
  try{db=initializeFirestore(app,{localCache:persistentLocalCache({tabManager:persistentMultipleTabManager()})})}catch(e){db=initializeFirestore(app,{})}
  onAuthStateChanged(auth,u=>{stopAll();authUser=u;me=u?.uid||null;
    isAdmin=!!u&&u.email?.toLowerCase()===ADMIN_EMAIL.toLowerCase()&&u.emailVerified;
    members={};verified={};posts={};kudos={};requests={};lastpost={};feedback={};myReq=null;dirLoaded=false;
    if(!u)return authView();
    $("#main").innerHTML=`<div class="panel"><h2>Opening the lobby…</h2></div>`;
    let gotV=false,gotR=false;
    unsubs.push(onSnapshot(doc(db,"meta","verified"),s=>{verified=s.exists()?{...s.data()}:{};gotV=true;if(gotR)route()},e=>fail("Couldn't check your verification. "+e.message)));
    unsubs.push(onSnapshot(doc(db,"requests",me),s=>{myReq=s.exists()?s.data():null;gotR=true;if(gotV)route()},e=>fail("Couldn't load your request. "+e.message)));
  });
}
function stopAll(){unsubs.forEach(f=>f());unsubs=[];listening=false}
let listening=false;
const plusDays=(n,from=Date.now())=>{const d=new Date(from+n*864e5);return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0")};
function listenAll(){
  if(listening)return;listening=true;
  const err=n=>e=>console.error(n,e);
  unsubs.push(onSnapshot(doc(db,"meta","directory"),s=>{members=s.exists()?{...s.data()}:{};dirLoaded=true;render()},e=>{dirLoaded=true;err("directory")(e);render()}));
  // only posts that haven't expired: past events and old giveaways drop off on their own
  unsubs.push(onSnapshot(query(collection(db,"posts"),where("exp",">=",today())),s=>{const o={};s.forEach(d=>o[d.id]=d.data());posts=o;render()},err("posts")));
  unsubs.push(onSnapshot(doc(db,"meta","lastpost"),s=>{const d=s.exists()?s.data({serverTimestamps:"estimate"}):{};lastpost=Object.fromEntries(Object.entries(d).map(([k,v])=>[k,v?.toMillis?v.toMillis():Number(v)||0]));render()},err("lastpost")));
  if(isAdmin)unsubs.push(onSnapshot(collection(db,"feedback"),s=>{const o={};s.forEach(d=>o[d.id]=d.data());feedback=o;render()},err("feedback")));
  if(isAdmin)unsubs.push(onSnapshot(collection(db,"requests"),s=>{const o={};s.forEach(d=>o[d.id]=d.data());requests=o;render()},err("requests")));
}
const amVerified=()=>isAdmin||!!verified[me];
function route(){
  if(isAdmin&&!verified[me]&&!route.v&&(route.v=1))save(setDoc(doc(db,"meta","verified"),{[me]:Date.now()},{merge:true}));
  if(amVerified())listenAll();
  render();
}

/* ---------- sign in ---------- */
const AERR={"auth/invalid-credential":"That email and password don't match. Try again, or use “Forgot password”.","auth/invalid-email":"That doesn't look like an email address.","auth/email-already-in-use":"There's already an account with that email. Try signing in instead.","auth/weak-password":"Please use a password with at least 6 characters.","auth/missing-password":"Please enter a password.","auth/too-many-requests":"Too many tries. Please wait a few minutes.","auth/popup-closed-by-user":"The Google window was closed before finishing."};
function authView(){
  hideChrome();
  $("#main").innerHTML=`<form class="panel" id="signin"><h2>Welcome to Carlyle Connect</h2>
   <p>The private neighbor board for Carlyle residents. Sign in or create an account, then the site admin (a resident volunteer) will verify that you live here.</p>
   <p class="note" style="margin-top:0">Carlyle Connect is run by residents. It is not run by, affiliated with or endorsed by the Carlyle HOA or its board.</p>
   <button type="button" class="btn" id="gBtn" style="width:100%;margin-top:8px">Continue with Google</button>
   <p class="note" style="text-align:center;margin:16px 0 0">or use your email</p>
   <div class="fld"><label for="aEmail">Email</label><input id="aEmail" type="email" autocomplete="email" required></div>
   <div class="fld"><label for="aPass">Password</label><input id="aPass" type="password" autocomplete="current-password" minlength="6"></div>
   <p class="msg" id="aMsg" role="status"></p>
   <div class="dfoot" style="justify-content:space-between"><button type="button" class="btn link" id="forgot">Forgot password?</button><span style="display:flex;gap:10px;flex-wrap:wrap"><button type="button" class="btn" id="create">Create account</button><button class="btn pri">Sign in</button></span></div></form>
   ${previewCards()}`;
  const msg=t=>$("#aMsg").textContent=t,creds=()=>[$("#aEmail").value.trim(),$("#aPass").value];
  const err=e=>msg(AERR[e.code]||"Something went wrong: "+(e.message||e.code));
  $("#gBtn").onclick=()=>{const p=new GoogleAuthProvider();signInWithPopup(auth,p).catch(e=>e.code==="auth/popup-blocked"?signInWithRedirect(auth,p):err(e))};
  $("#signin").onsubmit=e=>{e.preventDefault();signInWithEmailAndPassword(auth,...creds()).catch(err)};
  $("#create").onclick=()=>{const [em,pw]=creds();if(!em)return msg("Enter your email and choose a password first.");createUserWithEmailAndPassword(auth,em,pw).then(c=>sendEmailVerification(c.user).catch(()=>{})).catch(err)};
  $("#forgot").onclick=()=>{const em=$("#aEmail").value.trim();if(!em)return msg("Type your email above first, then tap “Forgot password?”.");sendPasswordResetEmail(auth,em).then(()=>msg("Check your inbox for a reset link.")).catch(err)};
}
function previewCards(){return `<h2 class="sec" style="text-align:center">What's inside once you're verified</h2><div class="board" style="margin-top:16px">${[
  ["🏠","This week at the Carlyle","A home page with what's coming up, who's new and who needs a hand."],
  ["🎉","Events & outings","Game nights and potlucks in the common room, plus walks, concerts and dinners out."],
  ["🤝","Help wanted","A ride to the airport, a dog sitter, a hand with a couch. Neighbors offer to help."],
  ["🧰","Free, sell & borrow","Give away or sell what you don't need, and lend the ladder you use twice a year."],
  ["🔧","Recommendations","Handymen, plumbers and sitters that neighbors have actually used."]
].map(([i,t,d])=>`<div class="card"><div class="date ico" aria-hidden="true">${i}</div><h3>${t}</h3><p class="meta" style="grid-column:2">${d}</p></div>`).join("")}</div>`}
function hideChrome(){$("#nav").hidden=true;$("#qLink").hidden=true;$("#newBtn").hidden=true;$("#thankBtn").hidden=true;$("#meLine").textContent="";$("#outBtn").hidden=!authUser}

/* ---------- helpers ---------- */
const cleanUnit=u=>String(u||"").replace(/^\s*(unit|apt\.?|#)\s*/i,"").replace(/\s*unit\s*$/i,"").trim().toUpperCase();
const plural=(n,one,many)=>`${n} ${n===1?one:many}`;
const isVer=id=>!!verified[id]&&!!members[id];
const vAt=id=>verified[id]||0;
const first=id=>members[id]?.name?.split(" ")[0]||"Neighbor";
const nameOf=id=>{const m=members[id];return m?`${m.name||"Neighbor"} (${cleanUnit(m.unit)||"?"})`:"A former neighbor"};
const avatar=id=>{const n=members[id]?.name||requests[id]?.name||"?";let h=0;for(const c of id)h=(h*31+c.charCodeAt(0))>>>0;return `<div class="av" style="background:${AVC[h%AVC.length]}" aria-hidden="true">${esc(n.trim()[0]?.toUpperCase()||"?")}</div>`};
const neighbors=()=>Object.keys(members).filter(isVer);
const allPosts=()=>Object.entries(posts).filter(([,p])=>isVer(p.author)&&KINDS[p.kind]&&(!p.pending||p.author===me||isAdmin)).map(([id,p])=>({...p,key:id}));
const responders=key=>Object.keys(posts[key]?.r||{}).filter(isVer);
const threadOf=key=>Object.entries(posts[key]?.c||{}).filter(([a])=>isVer(a)).flatMap(([a,list])=>(list||[]).map(c=>({...c,author:a}))).sort((x,y)=>x.at-y.at);
const allKudos=()=>Object.entries(kudos).filter(([,k])=>isVer(k.author)).map(([id,k])=>({...k,id})).sort((a,b)=>b.at-a.at);
const upcoming=p=>!KINDS[p.kind].dated||!p.date||p.date>=today();
const byDate=(a,b)=>{const da=KINDS[a.kind].dated&&a.date,db_=KINDS[b.kind].dated&&b.date;if(da&&db_)return (a.date+(a.time||"")).localeCompare(b.date+(b.time||""));if(da)return -1;if(db_)return 1;return b.at-a.at};

function render(){
  if(!authUser)return;
  const ae=document.activeElement,keep={},focusId=ae?.dataset?.cin;
  document.querySelectorAll("[data-cin]").forEach(i=>keep[i.dataset.cin]=i.value);
  $("#outBtn").hidden=false;
  if(document.querySelector("#join")&&!render.force)return; // don't wipe a profile form being filled in
  render.force=false;
  if(!amVerified())return myReq?pendingView(myReq):joinView();
  if(!dirLoaded){$("#main").innerHTML=`<div class="panel"><h2>Opening the lobby…</h2></div>`;return}
  const mine=members[me];
  if(!mine)return joinView(myReq||{});
  $("#meLine").textContent=`${mine.name} · Unit ${cleanUnit(mine.unit)}${isAdmin?" · Admin":""}`;
  $("#nav").hidden=false;$("#newBtn").hidden=false;$("#thankBtn").hidden=true;$("#qLink").hidden=false;
  boardView();
  document.querySelectorAll("[data-cin]").forEach(i=>{if(keep[i.dataset.cin])i.value=keep[i.dataset.cin]});
  if(focusId)document.querySelector(`[data-cin="${CSS.escape(focusId)}"]`)?.focus();
}

/* ---------- profile ---------- */
function profileFields(m){return `<div class="row2"><div class="fld"><label for="jName">Your name as neighbors know you</label><input id="jName" required maxlength="40" value="${esc(m.name)}"></div>
  <div class="fld"><label for="jUnit">Unit number</label><input id="jUnit" required maxlength="10" value="${esc(m.unit)}"></div></div>
  <div class="fld"><label for="jAbout">A line about you</label><input id="jAbout" maxlength="160" placeholder="Retired teacher, here since 2019, always up for a walk" value="${esc(m.about)}"></div>
  <div class="fld"><label for="jInt">Interests (separate with commas)</label><input id="jInt" maxlength="160" placeholder="Gardening, board games, jazz, cooking" value="${esc(m.interests)}"></div>
  <div class="row2"><div class="fld"><label for="jSkills">Happy to help with</label><input id="jSkills" maxlength="120" placeholder="Computers, sewing, Spanish" value="${esc(m.skills)}"></div>
  <div class="fld"><label for="jPets">Pets in your home</label><input id="jPets" maxlength="60" placeholder="Biscuit, a beagle" value="${esc(m.pets)}"></div></div>
  <div class="fld"><label for="jContact">Best way to reach you (only verified residents see this)</label><input id="jContact" maxlength="80" placeholder="Text 555-0134, or knock on my door" value="${esc(m.contact)}"></div>`}
function joinView(m={},note=""){
  const editingMe=amVerified()&&!!members[me];
  if(!editingMe)hideChrome();
  const adminUnverified=authUser.email?.toLowerCase()===ADMIN_EMAIL.toLowerCase()&&!authUser.emailVerified;
  $("#main").innerHTML=`<form class="panel" id="join"><h2>${editingMe?"Edit your profile":"Introduce yourself"}</h2>
  ${editingMe?"<p>Neighbors see this on the Neighbors page. Shared interests light up yellow.</p>":amVerified()?`<p>You're verified${isAdmin?" as the admin":""}. Introduce yourself so neighbors know who you are. Only name and unit are required.</p>`:`<p>Signed in as ${esc(authUser.email)}. Tell neighbors who you are and the building admin will verify that you live here. Only name and unit are required.</p>`}
  ${adminUnverified?`<p class="msg">You're the admin, but your email isn't confirmed yet. Click the link Firebase emailed you, then <button type="button" class="btn sm" id="reV">I've confirmed it</button></p>`:""}
  ${profileFields(m)}
  ${editingMe?"":`<div class="fld"><p style="margin:0 0 6px;font-weight:700">House rules</p>${rulesList()}<label style="display:flex;gap:10px;align-items:flex-start;font-weight:400;cursor:pointer;margin-top:8px"><input type="checkbox" id="jRules" style="width:20px;height:20px;margin-top:2px;flex:none"> <span>I agree to the house rules.</span></label></div>`}
  ${amVerified()?"":`<div class="fld"><label for="jNote">Anything that helps the admin verify you (only the admin sees this)</label><input id="jNote" maxlength="140" placeholder="Owner or renter, move-in month, last name on the mailbox" value="${esc(note)}"></div>`}
  <p class="msg" id="jMsg"></p><div class="dfoot"><button type="button" class="btn" id="jBack">${editingMe?"Cancel":"Sign out"}</button><button class="btn pri">${editingMe?"Save profile":amVerified()?"Save and open the board":"Request to join"}</button></div></form>`;
  $("#reV")?.addEventListener("click",async()=>{await authUser.reload();await authUser.getIdToken(true);location.reload()});
  $("#jBack").onclick=()=>{if(editingMe){render.force=true;$("#join").remove();render()}else signOut(auth)};
  $("#join").onsubmit=async e=>{e.preventDefault();
    const d={name:$("#jName").value.trim(),unit:cleanUnit($("#jUnit").value),about:$("#jAbout").value.trim(),interests:$("#jInt").value.trim(),skills:$("#jSkills").value.trim(),pets:$("#jPets").value.trim(),contact:$("#jContact").value.trim(),at:members[me]?.at||Date.now()};
    if(!d.name||!d.unit){$("#jMsg").textContent="Please add your name and unit.";return}
    if($("#jRules")&&!$("#jRules").checked){$("#jMsg").textContent="Please agree to the house rules to join.";return}
    {const w=flagged(...Object.values(d));if(w){$("#jMsg").textContent=modMsg(w);return}}
    $("#jMsg").textContent="Saving…";
    try{
      if(amVerified())await setDoc(doc(db,"meta","directory"),{[me]:d},{merge:true});
      else await setDoc(doc(db,"requests",me),{...d,note:$("#jNote").value.trim(),email:authUser.email||""});
      render.force=true;$("#join")?.remove();if(editingMe){tab="neighbors";toast("Profile saved.")}route();
    }catch(err){$("#jMsg").textContent="Couldn't save: "+(err.code||err.message)}
  };
}
function pendingView(m){
  hideChrome();
  $("#main").innerHTML=`<div class="panel"><h2>Thanks, ${esc(m.name)}! You're on the list.</h2>
  <p>The site admin will confirm that you live in unit ${esc(m.unit)}. Once you're verified, this page opens up the board automatically, and neighbors will see you in the "New neighbors" corner so they can say hello.</p>
  <p class="note">Tip: if it's been a few days, mention it to the admin next time you see them in the lobby.</p>
  <div class="dfoot"><button class="btn" id="edit">Edit my request</button></div></div>`;
  $("#edit").onclick=()=>joinView(m,m.note||"");
}

/* ---------- board ---------- */
function boardView(){
  const ps=allPosts().filter(upcoming);
  const pending=isAdmin?Object.keys(requests).filter(id=>!verified[id]):[];
  const cnt=t=>ps.filter(p=>KINDS[p.kind].tab===t&&!p.closed).length;
  if(!TABS.some(([k])=>k===tab))tab="home";
  $("#tabs").innerHTML=TABS.map(([k,l])=>{let n="";if(k==="neighbors")n=isAdmin&&pending.length?`<span class="n">${pending.length} waiting</span>`:`<span class="n">${neighbors().length}</span>`;else if(k!=="home"&&k!=="thanks"){const c=cnt(k);n=c?`<span class="n">${c}</span>`:""}
    return `<button class="tab ${k==="neighbors"&&isAdmin&&pending.length?"adm":""}" role="tab" data-t="${k}" aria-selected="${tab===k}">${esc(l)}${n}</button>`}).join("");
  if(tab==="thanks"||!TABS.some(([k])=>k===tab)){tab="home";history.replaceState(null,"","#home")}
  $("#searchRow").hidden=tab==="home";
  $("#count").textContent="";
  if(tab==="home")return homeView(ps);
  if(tab==="neighbors")return peopleView(pending);
  const qq=q.toLowerCase();
  let list=ps.filter(p=>KINDS[p.kind].tab===tab&&(!qq||[p.title,p.body,p.where,p.cat,p.contact,p.price,nameOf(p.author)].join(" ").toLowerCase().includes(qq)));
  if(tab==="ideas")list.sort((a,b)=>responders(b.key).length-responders(a.key).length||b.at-a.at);
  else list.sort((a,b)=>(!!a.closed-!!b.closed)||byDate(a,b));
  $("#count").textContent=list.length?`${list.length} post${list.length>1?"s":""}`:"";
  const blurbs={questions:"No questions yet. Ask the building anything, like how to reserve the common room or who to call about the garage door. Neighbors answer in the comments.",hoa:"No HOA notices right now. Board updates and reminders will show up here.",events:"No events on the calendar yet. A potluck, a game night or a holiday party in the common room is a great start.",outings:"No outings planned. Suggest a farmers market walk, a concert or a dinner out.",help:"Nobody needs a hand right now. Need a ride, a pet sitter or an extra pair of hands? Just ask.",recs:"No recommendations yet. Know a great handyman or dog walker? Share them.",share:"Nothing listed yet. Giving something away, selling furniture before a move, or have a ladder you could lend? List it here.",ideas:"No ideas yet. A lending library in the lobby? A rooftop movie night? Suggest it and let neighbors vote."};
  if(!list.length){$("#main").innerHTML=`<div class="empty"><h3 style="font-size:22px;color:var(--ink)">${q?"Nothing matches that search":"Nothing here yet"}</h3><p>${q?"Try another word.":blurbs[tab]}</p>${tab==="hoa"&&!isAdmin?"":`<button class="btn pri" data-new="${defKind()}">+ New post</button>`}</div>`;return}
  if(tab==="maint")return maintView(list);
  $("#main").innerHTML=`<div class="feed">${list.map(card).join("")}</div>`;
}
// Maintenance: a tidy directory, one line per pro, grouped by trade
function maintView(list){
  const groups=[...MCATS,...new Set(list.map(p=>p.cat).filter(c=>!MCATS.includes(c)))].map(c=>[c,list.filter(p=>(p.cat||"Other repairs")===c).sort((a,b)=>responders(b.key).length-responders(a.key).length||a.title.localeCompare(b.title))]).filter(([,l])=>l.length);
  const tel=c=>{const d=digits(c);return d.length>=10?`<a href="tel:${d}">${esc(c)}</a>`:esc(c)};
  $("#count").textContent=`${list.length} ${list.length===1?"pro":"pros"}`;
  $("#main").innerHTML=`<p class="note" style="margin:4px 0 14px">Contractors neighbors have actually used. Click a name for details. If someone's already listed, vouch for them instead of adding them again.</p>
   ${groups.map(([c,l])=>`<section class="mgroup"><h3>${esc(c)}</h3>${l.map(p=>{const rs=responders(p.key),n=rs.length+1,mine=p.author===me,iDid=rs.includes(me),open=openBodies.has(p.key);
     return `<div class="mrow ${p.pending?"pend":""}">
      <button class="mname" data-more="${esc(p.key)}" aria-expanded="${open}">${esc(p.title)}${p.pending?' <span class="tag wait">Waiting for approval</span>':""}</button>
      <span class="mphone">${tel(p.contact)}</span>
      <span class="mvouch">${n} ${n===1?"neighbor":"neighbors"}</span>
      <span class="macts">${!mine?`<button class="btn sm ${iDid?"on":""}" data-r="${esc(p.key)}">${iDid?"✓ Used them":"I've used them too"}</button>`:""}${p.pending&&isAdmin?`<button class="btn sm pri" data-approve="${esc(p.key)}">Approve</button>`:""}</span>
      ${open?`<div class="mmore">${p.body?`<p>${esc(p.body)}</p>`:""}<p class="note">Added by ${esc(nameOf(p.author))} · ${ago(p.at)}${rs.length?` · Also used by ${rs.map(id=>esc(first(id))).join(", ")}`:""}</p>
        <div class="acts" style="margin-top:6px">${mine?`<button class="btn sm" data-edit="${esc(p.key)}">Edit</button>`:""}${mine||isAdmin?`<button class="btn sm" data-del="${esc(p.key)}">${mine?"Delete":"Remove"}</button>`:""}</div></div>`:""}
     </div>`}).join("")}</section>`).join("")}`;
}
const defKind=()=>({events:"event",help:"help",maint:"maint",questions:"q",recs:"rec",share:"free",ideas:"idea"}[tab]||"event");

function card(p){
  const K=KINDS[p.kind],mine=p.author===me,rs=responders(p.key),iDid=rs.includes(me),th=threadOf(p.key),open=openThreads.has(p.key);
  let date=`<div class="date ico" aria-hidden="true">${K.ico}</div>`;
  if(K.dated&&p.date){const [y,m,d]=p.date.split("-").map(Number);const dt=new Date(y,m-1,d);date=`<div class="date"><span>${dt.toLocaleDateString(undefined,{weekday:"short"})}</span><b>${d}</b><span>${MON[m-1]}</span></div>`}
  const t=p.time?new Date("2000-01-01T"+p.time).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"}):"";
  const bits=[p.where,t,p.cat].filter(Boolean).map(esc).join(" · ");
  const contact=members[p.author]?.contact;
  return `<article class="card ${p.closed?"closed":""}">${date}
   <div class="kind">${esc(K.label)}${p.price?` <span class="tag">${esc(/^[0-9]/.test(p.price)?"$"+p.price:p.price)}</span>`:""} ${p.closed?`<span class="tag done">${esc(K.close[1])}</span>`:""}${p.pending?` <span class="tag wait">Waiting for approval</span>`:""}</div>
   <h3>${esc(p.title)}</h3>
   <div class="meta">${bits?bits+"<br>":""}${esc(nameOf(p.author))} · ${ago(p.at)}</div>
   ${p.body?`<p class="body ${p.body.length>320&&!openBodies.has(p.key)?"clamp":""}">${esc(p.body)}</p>${p.body.length>320?`<div class="acts" style="margin-top:0"><button class="btn link sm" data-more="${esc(p.key)}">${openBodies.has(p.key)?"Show less":"Read more"}</button></div>`:""}`:""}
   ${p.contact?`<p class="body"><b>Contact:</b> ${esc(p.contact)}</p>`:""}
   ${rs.length?`<div class="ppl"><b>${esc(K.respd)} (${rs.length}):</b> ${rs.map(id=>esc(nameOf(id))).join(", ")}</div>`:""}
   ${!mine&&contact&&K.close?`<div class="ppl">Reach ${esc(first(p.author))}: ${esc(contact)}</div>`:""}
   <div class="acts">
    ${!mine&&!p.closed?`<button class="btn sm ${iDid?"on":""}" data-r="${esc(p.key)}">${iDid?"✓ ":""}${esc(K.resp)}</button>`:""}
    <button class="btn sm link" data-th="${esc(p.key)}">💬 ${th.length?th.length+" comment"+(th.length>1?"s":""):"Comment"}</button>
    ${mine&&K.close?`<button class="btn sm" data-close="${esc(p.key)}">${p.closed?"Reopen":esc(K.close[0])}</button>`:""}
    ${p.pending&&isAdmin?`<button class="btn sm pri" data-approve="${esc(p.key)}">Approve</button>`:""}
    ${mine?`<button class="btn sm" data-edit="${esc(p.key)}">Edit</button>`:""}
    ${mine||isAdmin?`<button class="btn sm" data-del="${esc(p.key)}">${mine?"Delete":"Remove"}</button>`:""}
   </div>
   ${open?`<div class="thread">${th.map(c=>`<div class="cm"><b>${esc(first(c.author))}</b> <span class="note">${esc(cleanUnit(members[c.author]?.unit))} · ${ago(c.at)}</span>${c.author===me||isAdmin?` <button class="btn link sm" data-dc="${esc(p.key+"|"+c.author+"|"+c.id)}">remove</button>`:""}<div>${esc(c.text)}</div></div>`).join("")}
     <form class="cform" data-cf="${esc(p.key)}"><input data-cin="${esc(p.key)}" maxlength="400" placeholder="${p.kind==="event"?"I'll bring a salad!":"Write a comment"}" aria-label="Comment"><button class="btn sm pri">Send</button></form></div>`:""}
  </article>`;
}

function homeView(ps){
  ps=ps.filter(p=>!p.pending);
  const me_=members[me],nb=neighbors(),h=new Date().getHours();
  const greet=h<12?"Good morning":h<18?"Good afternoon":"Good evening";
  const ev=ps.filter(p=>p.kind==="event"||p.kind==="outing").sort(byDate);
  const help=ps.filter(p=>p.kind==="help"&&!p.closed&&p.author!==me).sort(byDate);
  const ks=allKudos(),month=Date.now()-30*864e5;
  const favors=allPosts().filter(p=>p.closed&&KINDS[p.kind].close&&p.at>month).length+ks.filter(k=>k.type!=="welcome"&&k.at>month).length;
  const fresh=nb.filter(id=>id!==me&&vAt(id)>month).sort((a,b)=>vAt(b)-vAt(a));
  const welcomed=new Set(ks.filter(k=>k.author===me&&k.type==="welcome").map(k=>k.to));
  const ideas=ps.filter(p=>p.kind==="idea").sort((a,b)=>responders(b.key).length-responders(a.key).length).slice(0,3);
  const next=ev[0];
  const line=next?`Next up: <b>${esc(next.title)}</b> on ${new Date(next.date+"T12:00").toLocaleDateString(undefined,{weekday:"long",month:"short",day:"numeric"})}.`:"Nothing's on the calendar yet. Why not plan the first get-together?";
  const share=ps.filter(p=>KINDS[p.kind].tab==="share"&&!p.closed).length;
  const qs=ps.filter(p=>p.kind==="q"&&!p.closed).sort((x,y)=>y.at-x.at);
  const fb=Object.entries(feedback).filter(([,m])=>isVer(m.author)).map(([id,m])=>({...m,id})).sort((x,y)=>y.at-x.at);
  const waiting=allPosts().filter(p=>p.pending).sort((a,b)=>a.at-b.at);
  const recs=ps.filter(p=>(p.kind==="rec"||p.kind==="maint")&&!p.pending).sort((a,b)=>b.at-a.at);
  const recItem=p=>`<button class="recMini" data-t="${p.kind==="maint"?"maint":"recs"}"><b>${esc(p.title)}</b>${p.cat?`<span>${esc(p.cat)}</span>`:""}${p.contact?`<span class="rc">${esc(p.contact)}</span>`:""}</button>`;
  const sec=(title,link,body)=>`<div class="secHd"><h2 class="sec">${title}</h2>${link||""}</div><div style="margin-top:12px">${body}</div>`;
  $("#main").innerHTML=`<section class="hero"><div><h2>${greet}, ${esc(first(me))}.</h2><p>${line}</p>
     <div class="acts" style="margin-top:16px"><button class="btn pri" data-new="event">Plan a get-together</button><button class="btn" data-new="help">Ask for a hand</button></div></div>
    <div class="stats"><div class="stat"><b>${nb.length}</b><span>${nb.length===1?"neighbor":"neighbors"} on Carlyle Connect</span></div><div class="stat"><b>${ev.length}</b><span>${ev.length===1?"event or outing":"events and outings"} coming up</span></div>
     <div class="stat"><b>${recs.length}</b><span>${recs.length===1?"recommendation":"recommendations"} from neighbors</span></div><div class="stat"><b>${share}</b><span>${share===1?"thing":"things"} to take, buy or borrow</span></div></div></section>
   ${!me_.about&&!me_.interests?`<div class="nudge"><p><b>Help neighbors get to know you.</b> Add a line about yourself and a few interests, so people who share them can find you.</p><button class="btn pri" data-editme>Finish my profile</button></div>`:""}
   <div class="cols"><div>
    ${isAdmin&&waiting.length?sec("Waiting for your approval","",`<p class="note" style="margin:0 0 10px">These neighbors already posted in the last 24 hours. Approve to put a post on the board, or remove it.</p><div class="feed">${waiting.map(card).join("")}</div>`):""}
    ${sec("Coming up",ev.length>3?'<button class="btn link" data-t="events">See all</button>':"",ev.length?`<div class="feed">${ev.slice(0,3).map(card).join("")}</div>`:`<div class="empty">No events yet. A potluck or game night in the common room is an easy first one.<br><br><button class="btn pri" data-new="event">Plan one</button></div>`)}
    ${help.length?sec("Neighbors who could use a hand","",`<div class="feed">${help.slice(0,3).map(card).join("")}</div>`):""}
    ${sec("Ideas for the building",'<button class="btn link" data-new="idea">Suggest an idea</button>',ideas.length?`<div class="feed">${ideas.map(card).join("")}</div>`:`<p class="note" style="margin:0">Have an idea, like a lending library in the lobby or a rooftop movie night? Suggest it and neighbors can +1 it.</p>`)}
   </div><aside>
    ${sec("Questions & concerns",qs.length?'<button class="btn link" data-t="questions">See all</button>':"",`${qs.length?`<div class="recList">${qs.slice(0,3).map(p=>`<button class="recMini" data-t="questions"><b>${esc(p.title)}</b><span>${esc(first(p.author))} · ${threadOf(p.key).length?threadOf(p.key).length+" "+(threadOf(p.key).length===1?"answer":"answers"):"no answers yet"}</span></button>`).join("")}</div>`:`<p class="note" style="margin:0">Ask the building a question, or raise a comment or concern. Everyone can see it and answer.</p>`}
      <div class="acts" style="margin-top:10px"><button class="btn pri sm" data-new="q">Ask a question</button><button class="btn link sm" data-q>Or send a private note to the admin</button></div>`)}
    ${isAdmin?sec("Private notes to you","",fb.length?`<div class="feed">${fb.map(m=>`<div class="qmsg"><p>${esc(m.text)}</p><div class="note">${esc(nameOf(m.author))} · ${ago(m.at)} <button class="btn link sm" data-dq="${esc(m.id)}">Done</button></div></div>`).join("")}</div>`:`<p class="note" style="margin:0">No private notes. Anything a neighbor sends you privately shows up here.</p>`):""}
    ${fresh.length?sec("New neighbors","",`<p class="note" style="margin:0 0 10px">Say hello when you see them around the building.</p><div class="feed">${fresh.slice(0,4).map(id=>personCard(id,welcomed.has(id))).join("")}</div>`):""}
    ${sec("House rules","",rulesList())}
    ${sec("Recommended by neighbors",recs.length>4?'<button class="btn link" data-t="recs">See all</button>':"",recs.length?`<div class="recList">${recs.slice(0,4).map(recItem).join("")}</div>`:`<div class="empty">Know a great plumber, cleaner or dog walker? Share them with the building.<br><br><button class="btn pri" data-new="maint">Recommend someone</button></div>`)}
   </aside></div>`;
}

function personCard(id,welcomedAlready,admin){
  const m=(admin==="p"?requests[id]:members[id])||{},mineInt=tags(members[me]?.interests).map(s=>s.toLowerCase());
  const ints=tags(m.interests),shared=ints.filter(i=>mineInt.includes(i.toLowerCase())&&id!==me);
  const isNew=admin!=="p"&&vAt(id)>Date.now()-30*864e5,req=requests[id];
  return `<article class="card">${avatar(id)}
   <div class="kind">Unit ${esc(cleanUnit(m.unit))}${isNew?' <span class="tag">New neighbor</span>':""}${id===me?" · you":""}</div>
   <h3>${esc(m.name)}</h3>
   <div class="meta">${esc(m.about||"")}</div>
   ${ints.length?`<div class="chipz">${ints.map(i=>`<span class="chip ${shared.includes(i)?"match":""}">${esc(i)}</span>`).join("")}</div>`:""}
   ${shared.length?`<div class="ppl">You both like ${esc(shared.join(", "))}.</div>`:""}
   ${m.skills?`<div class="ppl"><b>Happy to help with:</b> ${esc(m.skills)}</div>`:""}
   ${m.pets?`<div class="ppl"><b>Pets:</b> ${esc(m.pets)}</div>`:""}
   ${m.contact&&id!==me?`<div class="ppl"><b>Reach them:</b> ${esc(m.contact)}</div>`:""}
   ${admin==="p"&&req?`<div class="ppl"><b>Signed in as:</b> ${esc(req.email)}${req.note?`<br><b>Note to admin:</b> ${esc(req.note)}`:""}</div>`:""}
   <div class="acts">${id===me?'<button class="btn sm" data-editme>Edit my profile</button>':""}
    ${admin==="p"?`<button class="btn sm pri" data-ok="${esc(id)}">Verify</button><button class="btn sm" data-no="${esc(id)}">Decline</button>`:""}
    ${admin==="v"&&id!==me?`<button class="btn sm" data-un="${esc(id)}">Remove access</button>`:""}</div></article>`;
}
function peopleView(pending){
  const qq=q.toLowerCase();
  const ver=neighbors().filter(id=>!qq||Object.values(members[id]).join(" ").toLowerCase().includes(qq)).sort((a,b)=>String(members[a].unit).localeCompare(String(members[b].unit),undefined,{numeric:true}));
  const welcomed=new Set(allKudos().filter(k=>k.author===me&&k.type==="welcome").map(k=>k.to));
  $("#count").textContent=`${ver.length} neighbor${ver.length===1?"":"s"}`;
  $("#main").innerHTML=`${isAdmin?`<h2 class="sec" style="margin-top:8px">Waiting for verification</h2><p class="note">Check each name and unit against the resident list before verifying. Declined requests are deleted.</p>${pending.length?`<div class="board" style="margin-top:12px">${pending.map(id=>personCard(id,true,"p")).join("")}</div>`:'<div class="empty" style="margin-top:12px">No one is waiting.</div>'}`:""}
   <h2 class="sec">Your neighbors</h2><p class="note">Interests you share are highlighted in yellow. Search by name, unit, interest or skill.</p>
   <div class="board" style="margin-top:12px">${ver.map(id=>personCard(id,welcomed.has(id),isAdmin?"v":"")).join("")}</div>`;
}
function tyNote(k){
  return `<div class="ty ${k.type==="welcome"?"wel":""}"><b>${k.type==="welcome"?"👋 Welcome":"💛 Thank you"}, ${esc(GROUPS[k.to]?GROUPS[k.to].replace(/^the /,"").replace(/^./,c=>c.toUpperCase()):members[k.to]?first(k.to)+" ("+cleanUnit(members[k.to].unit)+")":"neighbor")}!</b><p>${esc(k.text)}</p>
    <div class="note">From ${esc(nameOf(k.author))} · ${ago(k.at)}${k.author===me||isAdmin?` <button class="btn link sm" data-dk="${esc(k.id)}">remove</button>`:""}</div></div>`;
}
function thanksView(){
  const ks=allKudos();
  $("#main").innerHTML=`<div class="secHd"><div><h2 class="sec" style="margin-top:8px">Thank-you wall</h2><p class="note">Every favor, welcome and kind word from around the building.</p></div><button class="btn pri" data-thank="">Say thanks</button></div>
  ${ks.length?`<div class="wall">${ks.map(tyNote).join("")}</div>`:`<div class="empty" style="margin-top:12px">The wall is empty. Has someone held the door, watered your plants or lent you a drill? Thank them here.</div>`}`;
}

/* ---------- post composer ---------- */
function openComposer(k,p){
  editing=p||null;kind=p?.kind||k||"event";
  $("#dlgTitle").textContent=p?"Edit post":"New post";
  $("#fTitle").value=p?.title||"";$("#fDate").value=p?.date||"";$("#fTime").value=p?.time||"";
  $("#fWhere").value=p?.where??"";$("#fPrice").value=p?.price||"";$("#fBody").value=p?.body||"";$("#fContact").value=p?.contact||"";
  $("#fCat").innerHTML="";$("#fPriv").checked=false;
  $("#fMsg").textContent=!p&&!canPostNow()?`You've already posted in the last 24 hours, so this one will go to the admin for approval. (You can post freely again ${nextFreeAt()}.)`:"";setKind(kind,!p);$("#dlg").showModal();$("#fTitle").focus();
}
function setKind(k,fresh){
  kind=k;const K=KINDS[k];
  $("#kinds").innerHTML=Object.entries(KINDS).filter(([kk,v])=>!v.adminOnly||isAdmin).map(([kk,v])=>`<button type="button" class="btn sm ${kk===k?"on":""}" data-k="${kk}">${v.ico} ${esc(v.label)}</button>`).join("");
  $("#whenRow").hidden=!K.dated;$("#whereRow").hidden=!(k==="event"||k==="outing"||k==="help");
  $("#privRow").hidden=k!=="q"||!!editing;if(k!=="q")$("#fPriv").checked=false;
  $("#catRow").hidden=k!=="rec"&&k!=="maint";$("#priceRow").hidden=k!=="sell";$("#contactRow").hidden=k!=="rec"&&k!=="maint";
  if(k==="rec"||k==="maint"){const cs=k==="maint"?MCATS:CATS,cur=editing?.cat||$("#fCat").value;$("#fCat").innerHTML=cs.map(c=>`<option ${cur===c?"selected":""}>${c}</option>`).join("")}
  $("#lDate").textContent=k==="help"?"When do you need help?":"Date";
  if(fresh&&k==="event"&&!$("#fWhere").value)$("#fWhere").value="Common room";
  if(fresh&&k!=="event"&&$("#fWhere").value==="Common room")$("#fWhere").value="";
  $("#fTitle").placeholder={hoa:"Electronic consent forms",event:"Game night & potluck",outing:"Saturday farmers market walk",rec:"Rosa's dog walking",maint:"Mike Lee, Lee Plumbing",q:"How do I reserve the common room?",free:"Bookshelf, good condition",sell:"Patio set, table and 4 chairs",lend:"Extension ladder, 8 ft",help:"Ride to the airport Friday morning",idea:"Lending library shelf in the lobby"}[k];
  $("#fBody").placeholder={hoa:"What owners need to know or do, and by when.",event:"What to bring, who it's for, kids and pets welcome?",outing:"Meeting spot, cost, how we'll get there…",q:"Add any details. Neighbors can answer in the comments.",maint:"What they fixed for you, roughly what it cost, would you hire them again?",rec:"What they did for you, price, would you hire again?",free:"Size, condition, when it can be picked up…",sell:"Size, condition, why you're selling, when it can be picked up…",lend:"How long people can keep it, how to pick it up…",help:"Flight time, pet's routine, how long, what you can offer in return…",idea:"What it is and why it would make the building better."}[k];
}
$("#kinds").addEventListener("click",e=>{const b=e.target.closest("[data-k]");if(b)setKind(b.dataset.k,true)});
$("#form").addEventListener("submit",e=>{e.preventDefault();
  const K=KINDS[kind];const p={kind,title:$("#fTitle").value.trim(),body:$("#fBody").value.trim(),at:editing?.at||Date.now(),closed:editing?.closed||false,date:"",time:"",where:"",cat:"",contact:""};
  if(K.dated){p.date=$("#fDate").value;p.time=$("#fTime").value}
  if(!$("#whereRow").hidden)p.where=$("#fWhere").value.trim();
  if(kind==="rec"||kind==="maint"){p.cat=$("#fCat").value;p.contact=$("#fContact").value.trim()}
  if(kind==="maint"&&!p.contact){$("#fMsg").textContent="Please add their phone number or website.";return}
  if(kind==="maint"){const dup=allPosts().find(x=>x.kind==="maint"&&x.key!==editing?.key&&((digits(p.contact).length>=7&&digits(x.contact).includes(digits(p.contact).slice(-7)))||x.title.trim().toLowerCase()===p.title.trim().toLowerCase()));
    if(dup){$("#fMsg").textContent=`${dup.title} is already listed under Maintenance. Open the Maintenance tab and click "I've used them too" to vouch for them instead.`;return}}
  p.price=kind==="sell"?$("#fPrice").value.trim():"";
  if(kind==="sell"&&!p.price){$("#fMsg").textContent="Please add a price (or \"best offer\").";return}
  if(!p.title){$("#fMsg").textContent="Please add a title.";return}
  {const w=flagged(p.title,p.body,p.where,p.contact,p.price);if(w){$("#fMsg").textContent=modMsg(w);return}}
  if(!(kind==="q"&&$("#fPriv").checked)&&!passesRules(m=>$("#fMsg").textContent=m,p.title,p.body,p.where))return;
  if((kind==="event"||kind==="outing")&&!p.date){$("#fMsg").textContent="Please pick a date.";return}
  if(p.date&&p.date<today()){$("#fMsg").textContent="That date has already passed.";return}
  $("#dlg").close();
  // when a post drops off the board: events after their date, recommendations never, everything else after 60 days
  p.exp=kind==="rec"||kind==="maint"?"9999-12-31":(K.dated&&p.date)?p.date:(editing?.exp&&editing.exp>=today()?editing.exp:plusDays(60));
  if(!editing&&kind==="q"&&$("#fPriv").checked){
    const text=(p.title+(p.body?"\n\n"+p.body:"")).slice(0,1000);
    save(addDoc(collection(db,"feedback"),{author:me,text,at:Date.now()}));
    return toast("Sent privately to the site admin. Only the admin can see it.");
  }
  let msg="Post updated.";
  if(editing)save(updateDoc(doc(db,"posts",editing.key),p));
  else if(isAdmin){save(addDoc(collection(db,"posts"),{...p,author:me,r:{},c:{},pending:false}));msg="Posted to the board."}
  else if(canPostNow()){const b=writeBatch(db);b.set(doc(collection(db,"posts")),{...p,author:me,r:{},c:{},pending:false});b.set(doc(db,"meta","lastpost"),{[me]:serverTimestamp()},{merge:true});save(b.commit());msg="Posted to the board."}
  else{save(addDoc(collection(db,"posts"),{...p,author:me,r:{},c:{},pending:true}));msg="Sent to the admin. It will appear once it's approved."}
  if(!editing&&tab!=="home")tab=K.tab;
  toast(msg);
});

$("#qform").addEventListener("submit",e=>{e.preventDefault();
  const text=$("#qText").value.trim();if(!text){$("#qMsg").textContent="Write your note first.";return}
  {const w=flagged(text);if(w){$("#qMsg").textContent=modMsg(w);return}}
  $("#qdlg").close();save(addDoc(collection(db,"feedback"),{author:me,text,at:Date.now()}));toast("Sent to the site admin. Thanks for letting us know.");
});

/* ---------- events ---------- */
const confirmed=new Set();
document.addEventListener("submit",e=>{const f=e.target.closest("[data-cf]");if(!f)return;e.preventDefault();
  const inp=f.querySelector("input"),text=inp.value.trim();if(!text)return;
  {const w=flagged(text);if(w){toast(modMsg(w));inp.focus();return}}
  if(!passesRules(m=>toast(m.replace("Click again","Press Send again")),text)){inp.focus();return}
  inp.value="";
  save(updateDoc(doc(db,"posts",f.dataset.cf),{["c."+me]:arrayUnion({id:Date.now().toString(36)+Math.random().toString(36).slice(2,6),text,at:Date.now()})}));
});
document.addEventListener("click",e=>{
  const b=e.target.closest("button");if(!b)return;const d=b.dataset;
  if(b.hasAttribute("data-close-dlg"))return b.closest("dialog").close();
  if(b.id==="outBtn")return signOut(auth);
  if(b.id==="newBtn")return openComposer(defKind());
  if(b.id==="qLink"||b.hasAttribute("data-q")){$("#qText").value="";$("#qMsg").textContent="";$("#qdlg").showModal();return $("#qText").focus()}
  if(b.dataset.dq){save(deleteDoc(doc(db,"feedback",b.dataset.dq)));return toast("Marked done.")}
  if(b.hasAttribute("data-editme"))return joinView(members[me]);
  if(d.new)return openComposer(d.new);
  if(d.t){render.force=true;tab=d.t;q="";$("#q").value="";history.replaceState(null,"","#"+tab);render();return scrollTo({top:0})}
  if(d.more){openBodies.has(d.more)?openBodies.delete(d.more):openBodies.add(d.more);render.force=true;return render()}
  if(d.th){openThreads.has(d.th)?openThreads.delete(d.th):openThreads.add(d.th);render();if(openThreads.has(d.th))document.querySelector(`[data-cin="${CSS.escape(d.th)}"]`)?.focus();return}
  if(d.r){const on=!!posts[d.r]?.r?.[me];return save(updateDoc(doc(db,"posts",d.r),{["r."+me]:on?deleteField():true}))}
  if(d.edit){const p=allPosts().find(x=>x.key===d.edit);if(p)openComposer(p.kind,p);return}
  if(d.close){const p=posts[d.close];if(!p)return;save(updateDoc(doc(db,"posts",d.close),{closed:!p.closed}));
    return}
  if(d.approve){save(updateDoc(doc(db,"posts",d.approve),{pending:false}));return toast("Approved. It's on the board now.")}
  if(d.del||d.no||d.un||d.dc||d.dk){
    const k=d.del||d.no||d.un||d.dc||d.dk;if(!confirmed.has(k)){confirmed.add(k);b.textContent="Tap again to confirm";setTimeout(()=>confirmed.delete(k),4000);return}
    confirmed.delete(k);
    if(d.del)return save(deleteDoc(doc(db,"posts",k)));
    if(d.dc){const [pid,a,cid]=k.split("|");const list=(posts[pid]?.c?.[a]||[]).filter(c=>c.id!==cid);return save(updateDoc(doc(db,"posts",pid),{["c."+a]:list.length?list:deleteField()}))}
    if(d.dk)return save(deleteDoc(doc(db,"kudos",k)));
    if(d.no)return save(deleteDoc(doc(db,"requests",k)));
    if(d.un)return save(Promise.all([updateDoc(doc(db,"meta","verified"),{[k]:deleteField()}),updateDoc(doc(db,"meta","directory"),{[k]:deleteField()})]));
  }
  if(d.ok){const r={...requests[d.ok]};if(!r.name)return;const {note,email,...profile}=r;
    return save((async()=>{await setDoc(doc(db,"meta","directory"),{[d.ok]:profile},{merge:true});await setDoc(doc(db,"meta","verified"),{[d.ok]:Date.now()},{merge:true});await deleteDoc(doc(db,"requests",d.ok))})()).then(()=>toast("Verified. They'll show up as a new neighbor."))}
});
$("#q").addEventListener("input",e=>{q=e.target.value;render()});
addEventListener("hashchange",()=>{const t=location.hash.slice(1);if(t&&t!==tab){tab=t;render()}});
