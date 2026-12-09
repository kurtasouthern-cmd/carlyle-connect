import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signInWithRedirect, createUserWithEmailAndPassword, signInWithEmailAndPassword, sendPasswordResetEmail, sendEmailVerification, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, onSnapshot, setDoc, addDoc, updateDoc, deleteDoc, deleteField, arrayUnion, serverTimestamp, query, where, orderBy, limit } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig, ADMIN_EMAIL } from "./config.js?v=12";

const KINDS={
  poll:{label:"Owner poll",tab:"votes",ico:"🗳️"},
  init:{label:"Initiative",tab:"initiatives",ico:"📣"}
};
const TABS=[["home","Home"],["votes","Votes"],["initiatives","Initiatives"],["power","Our voting power"],["neighbors","Members"]];
const TOTAL_UNITS=168;
const GOALS={
  support:{label:"Show of support",units:0,how:"No set target. Shows the Board how many units stand behind this."},
  special:{label:"Call a special meeting",units:34,how:"Owners of 34 units (20% of the votes) can call a special meeting by written request to the Board. Bylaws §2.4."},
  quorum:{label:"Reach a quorum",units:42,how:"A meeting needs 42 units present in person or by proxy (25%) to do business. Bylaws §2.6."},
  majority:{label:"Majority of all owners",units:85,how:"Rejecting a budget or removing a director takes 85 units, a majority of all 168 votes. Bylaws §2.3 and §3.4."},
  agenda:{label:"Put an amendment to a vote",units:34,how:"When owners of 34 units (20%) propose an amendment to the Declaration or Bylaws, it must go to the owners at the next meeting. Declaration §28.1."},
  amend:{label:"Adopt an amendment",units:113,how:"Most amendments pass with the consent of 113 units (67% of the votes), at a meeting or in writing. Declaration §28.1 and §28.2.3."}
};
const POWERS=[
  ["Call a special meeting of owners","Written request from owners of 34 units (20%)","§2.4"],
  ["Hold a valid owners' meeting","42 units present in person or by proxy (25% quorum)","§2.6"],
  ["Pass a motion at a meeting","51% of the votes present, with a quorum","§2.8"],
  ["Reject a budget the Board adopts","85 units vote no (majority of all votes); otherwise it stands, even without a quorum","§2.3"],
  ["Remove a director, with or without cause","85 units vote yes (majority of all votes) at a regular or special meeting","§3.4"],
  ["Elect the Board","Annual meeting in the first quarter of each fiscal year; five directors, staggered three-year terms","§2.2, §3.1"],
  ["Put an amendment to the Declaration or Bylaws to a vote","Owners of 34 units (20%) propose it, and it goes to the next owners' meeting even if the Board disagrees","Decl. §28.1"],
  ["Adopt an amendment","Consent of 113 units (67%), at a meeting or in writing; some topics also need lender consent or a higher share","Decl. §28.2"],
  ["Vote without being there","A signed, dated proxy (good 11 months unless stated) or a voting representative named in writing","§1.4, §1.5"],
  ["Watch the Board at work","Any owner may attend any Board meeting, except executive sessions","§3.11"]
];
const CATS=["Handyman","Plumber","Electrician","Cleaner","Pet care","Babysitter","Movers","Painter","Locksmith","Restaurant or shop","Other"];
const GROUPS={"group:board":"the HOA board","group:staff":"our building staff","group:all":"all my neighbors"};
const AVC=["#0f4c5c","#e8573a","#7a5af5","#1f8a70","#c9822b","#3d6fd6","#b8467a"];
const $=s=>document.querySelector(s);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const today=()=>{const d=new Date();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0")};
const ago=t=>{const s=(Date.now()-t)/1000;if(s<3600)return Math.max(1,Math.round(s/60))+" min ago";if(s<86400)return Math.round(s/3600)+" h ago";const d=Math.round(s/86400);return d<14?d+" day"+(d>1?"s":"")+" ago":new Date(t).toLocaleDateString(undefined,{month:"short",day:"numeric"})};
const tags=s=>String(s||"").split(",").map(x=>x.trim()).filter(Boolean);
const MON=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

let auth,db,me=null,authUser=null,isAdmin=false;
let members={},verified={},posts={},kudos={},requests={},myReq=null,dirLoaded=false;
let tab=location.hash.slice(1)||"home",q="",editing=null,kind="poll";const openThreads=new Set(),openBodies=new Set();
let unsubs=[];

function fail(t){$("#main").innerHTML=`<div class="panel"><h2>Can't open the board</h2><p>${esc(t)}</p></div>`}
function toast(t){const m=$("#toast")||Object.assign(document.body.appendChild(document.createElement("div")),{id:"toast"});m.style.cssText="position:fixed;left:50%;bottom:20px;transform:translateX(-50%);background:var(--ink);color:var(--bg);padding:12px 18px;border-radius:10px;max-width:90vw;z-index:9";m.textContent=t;clearTimeout(m._t);m._t=setTimeout(()=>m.remove(),4500)}
const save=p=>p.catch(e=>{console.error(e);toast(e.code==="permission-denied"?"You don't have permission to do that yet.":"That didn't save. Check your connection and try again.")});

if(firebaseConfig.apiKey.startsWith("PASTE")){fail("Setup isn't finished: the Firebase settings in config.js still need to be filled in.")}
else{
  const app=initializeApp(firebaseConfig);auth=getAuth(app);
  // Local cache: returning visitors only download what changed, which keeps the building inside Firebase's free plan.
  try{db=initializeFirestore(app,{localCache:persistentLocalCache({tabManager:persistentMultipleTabManager()})})}catch(e){db=initializeFirestore(app,{})}
  onAuthStateChanged(auth,u=>{stopAll();authUser=u;me=u?.uid||null;
    isAdmin=!!u&&u.email?.toLowerCase()===ADMIN_EMAIL.toLowerCase()&&u.emailVerified;
    members={};verified={};posts={};kudos={};requests={};myReq=null;dirLoaded=false;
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
  unsubs.push(onSnapshot(query(collection(db,"kudos"),orderBy("at","desc"),limit(60)),s=>{const o={};s.forEach(d=>o[d.id]=d.data());kudos=o;render()},err("kudos")));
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
   <p>The private site where Carlyle owners vote in polls, back initiatives and learn the power our bylaws give us. Sign in or create an account, then the building admin will verify you.</p>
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
  ["🗳️","Owner polls","Ask the building a question and see where the 168 units stand before an official vote."],
  ["📣","Initiatives","Propose a change and gather units toward the number it takes, like 34 to call a special meeting."],
  ["⚖️","Our voting power","What our bylaws let owners do, and how many units each step takes."]
].map(([i,t,d])=>`<div class="card"><div class="date ico" aria-hidden="true">${i}</div><h3>${t}</h3><p class="meta" style="grid-column:2">${d}</p></div>`).join("")}</div>`}
function hideChrome(){$("#nav").hidden=true;$("#newBtn").hidden=true;$("#thankBtn").hidden=true;$("#meLine").textContent="";$("#outBtn").hidden=!authUser}

/* ---------- helpers ---------- */
const cleanUnit=u=>String(u||"").replace(/^\s*(unit|apt\.?|#)\s*/i,"").replace(/\s*unit\s*$/i,"").trim().toUpperCase();
const plural=(n,one,many)=>`${n} ${n===1?one:many}`;
const isVer=id=>!!verified[id]&&!!members[id];
const vAt=id=>verified[id]||0;
const first=id=>members[id]?.name?.split(" ")[0]||"Neighbor";
const nameOf=id=>{const m=members[id];return m?`${m.name||"Neighbor"} (${cleanUnit(m.unit)||"?"})`:"A former neighbor"};
const avatar=id=>{const n=members[id]?.name||requests[id]?.name||"?";let h=0;for(const c of id)h=(h*31+c.charCodeAt(0))>>>0;return `<div class="av" style="background:${AVC[h%AVC.length]}" aria-hidden="true">${esc(n.trim()[0]?.toUpperCase()||"?")}</div>`};
const neighbors=()=>Object.keys(members).filter(isVer);
const allPosts=()=>Object.entries(posts).filter(([,p])=>isVer(p.author)&&KINDS[p.kind]).map(([id,p])=>({...p,key:id}));
const SIG_VER=1;
const sigOf=(p,id)=>{const v=p?.r?.[id];return v&&typeof v==="object"&&v.e?v:null};
const textHash=async p=>{const b=new TextEncoder().encode(p.title+"\n\n"+(p.body||""));const h=await crypto.subtle.digest("SHA-256",b);return [...new Uint8Array(h)].map(x=>x.toString(16).padStart(2,"0")).join("")};
const sigStatement=(p,unit)=>`I am an owner of unit ${unit}. I sign the proposal titled "${p.title}" exactly as written on Carlyle Connect, and I consent to it. I agree that typing my name below is my electronic signature and has the same effect as my handwritten signature.`;
const unitsOf=ids=>new Set(ids.map(id=>cleanUnit(members[id]?.unit)).filter(Boolean));
const pollClosed=p=>p.kind==="poll"&&p.closes&&p.closes<today();
const responders=key=>Object.keys(posts[key]?.r||{}).filter(isVer);
const threadOf=key=>Object.entries(posts[key]?.c||{}).filter(([a])=>isVer(a)).flatMap(([a,list])=>(list||[]).map(c=>({...c,author:a}))).sort((x,y)=>x.at-y.at);
const allKudos=()=>Object.entries(kudos).filter(([,k])=>isVer(k.author)).map(([id,k])=>({...k,id})).sort((a,b)=>b.at-a.at);
const upcoming=p=>true;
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
  $("#nav").hidden=false;$("#newBtn").hidden=false;$("#thankBtn").hidden=true;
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
  ${amVerified()?"":`<div class="fld"><label for="jNote">Anything that helps the admin verify you (only the admin sees this)</label><input id="jNote" maxlength="140" placeholder="Owner or renter, move-in month, last name on the mailbox" value="${esc(note)}"></div>`}
  <p class="msg" id="jMsg"></p><div class="dfoot"><button type="button" class="btn" id="jBack">${editingMe?"Cancel":"Sign out"}</button><button class="btn pri">${editingMe?"Save profile":amVerified()?"Save and open the board":"Request to join"}</button></div></form>`;
  $("#reV")?.addEventListener("click",async()=>{await authUser.reload();await authUser.getIdToken(true);location.reload()});
  $("#jBack").onclick=()=>{if(editingMe){render.force=true;$("#join").remove();render()}else signOut(auth)};
  $("#join").onsubmit=async e=>{e.preventDefault();
    const d={name:$("#jName").value.trim(),unit:cleanUnit($("#jUnit").value),about:$("#jAbout").value.trim(),interests:$("#jInt").value.trim(),skills:$("#jSkills").value.trim(),pets:$("#jPets").value.trim(),contact:$("#jContact").value.trim(),at:members[me]?.at||Date.now()};
    if(!d.name||!d.unit){$("#jMsg").textContent="Please add your name and unit.";return}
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
  <p>The building admin will confirm that you live in unit ${esc(m.unit)}. Once you're verified, this page opens up the board automatically, and neighbors will see you in the "New neighbors" corner so they can say hello.</p>
  <p class="note">Tip: if it's been a few days, mention it to the admin next time you see them in the lobby.</p>
  <div class="dfoot"><button class="btn" id="edit">Edit my request</button></div></div>`;
  $("#edit").onclick=()=>joinView(m,m.note||"");
}

/* ---------- board ---------- */
function boardView(){
  const ps=allPosts();
  const pending=isAdmin?Object.keys(requests).filter(id=>!verified[id]):[];
  const openPolls=ps.filter(p=>p.kind==="poll"&&!pollClosed(p)).length, inits=ps.filter(p=>p.kind==="init"&&!p.closed).length;
  if(!TABS.some(([k])=>k===tab))tab="home";
  $("#tabs").innerHTML=TABS.map(([k,l])=>{let n="";if(k==="neighbors")n=isAdmin&&pending.length?`<span class="n">${pending.length} waiting</span>`:`<span class="n">${neighbors().length}</span>`;else if(k==="votes"&&openPolls)n=`<span class="n">${openPolls} open</span>`;else if(k==="initiatives"&&inits)n=`<span class="n">${inits}</span>`;
    return `<button class="tab ${k==="neighbors"&&isAdmin&&pending.length?"adm":""}" role="tab" data-t="${k}" aria-selected="${tab===k}">${esc(l)}${n}</button>`}).join("");
  $("#searchRow").hidden=tab==="home"||tab==="power";
  $("#count").textContent="";
  if(tab==="home")return homeView(ps);
  if(tab==="neighbors")return peopleView(pending);
  if(tab==="power")return powerView();
  const qq=q.toLowerCase();
  let list=ps.filter(p=>KINDS[p.kind].tab===tab&&(!qq||[p.title,p.body,(p.options||[]).join(" "),nameOf(p.author)].join(" ").toLowerCase().includes(qq)));
  if(tab==="votes")list.sort((a,b)=>(pollClosed(a)-pollClosed(b))||String(a.closes).localeCompare(String(b.closes)));
  else list.sort((a,b)=>(!!a.closed-!!b.closed)||unitsOf(responders(b.key)).size-unitsOf(responders(a.key)).size||b.at-a.at);
  $("#count").textContent=list.length?`${list.length} ${tab==="votes"?"poll":"initiative"}${list.length>1?"s":""}`:"";
  const blurbs={votes:"No polls yet. Ask the building a question, like whether owners support a new reserve study or a change to the pet rules.",initiatives:"No initiatives yet. Start one for something owners want to change, and gather units toward the number it takes."};
  if(!list.length){$("#main").innerHTML=`<div class="empty"><h3 style="font-size:22px;color:var(--ink)">${q?"Nothing matches that search":"Nothing here yet"}</h3><p>${q?"Try another word.":blurbs[tab]}</p><button class="btn pri" data-new="${defKind()}">${tab==="votes"?"+ Start a poll":"+ Start an initiative"}</button></div>`;return}
  $("#main").innerHTML=`<div class="feed">${list.map(card).join("")}</div>`;
}
const defKind=()=>({votes:"poll",initiatives:"init"}[tab]||"poll");
const fmtDay=d=>new Date(d+"T12:00").toLocaleDateString(undefined,{weekday:"short",month:"short",day:"numeric"});

function pollBlock(p){
  const opts=p.options||[],votes=p.r||{},closed=pollClosed(p),mineV=votes[me];
  const voters=Object.keys(votes).filter(isVer);
  const per=opts.map((_,i)=>voters.filter(id=>votes[id]===i));
  const tot=voters.length||1;
  const unitsVoted=unitsOf(voters).size;
  return `<div class="poll">${opts.map((o,i)=>{const n=per[i].length,pct=Math.round(n*100/tot),u=unitsOf(per[i]).size;
    return `<button class="opt ${mineV===i?"mine":""}" ${closed?"disabled":""} data-vote="${esc(p.key)}|${i}"><span class="bar" style="width:${voters.length?pct:0}%"></span><span class="ol">${mineV===i?"✓ ":""}${esc(o)}</span><span class="cnt">${voters.length?pct+"%":""}${u?` · ${u} unit${u>1?"s":""}`:""}</span></button>`}).join("")}</div>
   <div class="ppl">${unitsVoted} of ${TOTAL_UNITS} units have voted · ${closed?"Voting closed "+fmtDay(p.closes):"Voting closes "+fmtDay(p.closes)}${closed?"":mineV!==undefined?" · tap your choice again to take back your vote":""}</div>
   <div class="ppl note">Informal poll among members. It does not replace an official association vote.</div>`;
}
function initBlock(p){
  const G=GOALS[p.goal]||GOALS.support, rs=responders(p.key), u=unitsOf(rs).size, es=rs.filter(id=>sigOf(p,id)), eu=unitsOf(es).size;
  const pct=G.units?Math.min(100,Math.round(u*100/G.units)):0;
  return `<div class="goal"><div class="gl"><b>${u} unit${u===1?"":"s"}</b> signed on${G.units?` of ${G.units} needed to ${esc(G.label.toLowerCase())}`:""}${eu?` · <b>${eu}</b> signed electronically`:""}</div>
   ${G.units?`<div class="track"><span style="width:${pct}%"></span></div>`:""}
   <div class="note">${esc(G.how)}${G.units?" Sign on to show support. Signing electronically records your typed signature on this exact wording; it counts once the association agrees to accept electronic signatures. Signed paper is always accepted.":""}</div></div>
   ${rs.length?`<div class="ppl"><b>Signed on:</b> ${rs.map(id=>esc(nameOf(id))+(sigOf(p,id)?" ✍️":"")).join(", ")}</div>`:""}`;
}

function card(p){
  const K=KINDS[p.kind],mine=p.author===me,rs=responders(p.key),iDid=rs.includes(me),th=threadOf(p.key),open=openThreads.has(p.key);
  let date=`<div class="date ico" aria-hidden="true">${K.ico}</div>`;
  if(p.kind==="poll"&&p.closes){const [y,m,d]=p.closes.split("-").map(Number);date=`<div class="date"><span>${pollClosed(p)?"Closed":"Closes"}</span><b>${d}</b><span>${MON[m-1]}</span></div>`}
  const G=GOALS[p.goal];
  return `<article class="card ${p.closed||pollClosed(p)?"closed":""}">${date}
   <div class="kind">${esc(K.label)}${p.kind==="init"&&G&&G.units?` <span class="tag">${esc(G.label)}</span>`:""} ${p.closed?'<span class="tag done">Closed</span>':""}</div>
   <h3>${esc(p.title)}</h3>
   <div class="meta">${esc(nameOf(p.author))} · ${ago(p.at)}</div>
   ${p.body?`<p class="body ${p.body.length>320&&!openBodies.has(p.key)?"clamp":""}">${esc(p.body)}</p>${p.body.length>320?`<div class="acts" style="margin-top:0"><button class="btn link sm" data-more="${esc(p.key)}">${openBodies.has(p.key)?"Show less":"Read more"}</button></div>`:""}`:""}
   ${p.kind==="poll"?pollBlock(p):initBlock(p)}
   <div class="acts">
    ${p.kind==="init"&&!p.closed?(sigOf(p,me)?`<button class="btn sm on" data-unsign="${esc(p.key)}" title="Tap twice to withdraw your signature">✍️ Signed electronically</button>`:`<button class="btn sm ${iDid?"on":""}" data-r="${esc(p.key)}">${iDid?"✓ Signed on":"Sign on"}</button>${G&&G.units?`<button class="btn sm" data-esign="${esc(p.key)}">✍️ Sign electronically</button>`:""}`):""}
    ${p.kind==="init"&&(mine||isAdmin)&&rs.some(id=>sigOf(p,id))?`<button class="btn sm link" data-sigcsv="${esc(p.key)}">⬇ Signatures</button>`:""}
    <button class="btn sm link" data-th="${esc(p.key)}">💬 ${th.length?th.length+" comment"+(th.length>1?"s":""):"Discuss"}</button>
    ${mine&&p.kind==="init"?`<button class="btn sm" data-close="${esc(p.key)}">${p.closed?"Reopen":"Close"}</button>`:""}
    ${mine?`<button class="btn sm" data-edit="${esc(p.key)}">Edit</button>`:""}
    ${mine||isAdmin?`<button class="btn sm" data-del="${esc(p.key)}">${mine?"Delete":"Remove"}</button>`:""}
   </div>
   ${open?`<div class="thread">${th.map(c=>`<div class="cm"><b>${esc(first(c.author))}</b> <span class="note">${esc(cleanUnit(members[c.author]?.unit))} · ${ago(c.at)}</span>${c.author===me||isAdmin?` <button class="btn link sm" data-dc="${esc(p.key+"|"+c.author+"|"+c.id)}">remove</button>`:""}<div>${esc(c.text)}</div></div>`).join("")}
     <form class="cform" data-cf="${esc(p.key)}"><input data-cin="${esc(p.key)}" maxlength="400" placeholder="Share your view" aria-label="Comment"><button class="btn sm pri">Send</button></form></div>`:""}
  </article>`;
}

function powerTable(){return `<table class="power"><thead><tr><th>What owners can do</th><th>What it takes</th><th>Section</th></tr></thead><tbody>${POWERS.map(r=>`<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td class="sec">${esc(r[2])}</td></tr>`).join("")}</tbody></table>`}
function powerView(){
  $("#main").innerHTML=`<h2 class="sec" style="margin-top:8px">Our voting power</h2>
   <p class="lead">The Carlyle has ${TOTAL_UNITS} units and each unit has one vote. Here is what owners can do under our bylaws and Declaration, and how many units it takes.</p>
   ${powerTable()}
   <p class="note" style="margin-top:14px">Washington law also lets any owner examine and copy the association's records, including budgets, minutes and the list of unit owners (RCW 64.34.372). The budget rule matters most: a budget stands unless 85 units vote it down, so staying home counts the same as saying yes. Summary of the Carlyle bylaws (§) and Declaration (Decl. §) for owners' convenience; the signed documents on the owner portal are the official text.</p>`;
}

function homeView(ps){
  const me_=members[me],nb=neighbors(),h=new Date().getHours();
  const greet=h<12?"Good morning":h<18?"Good afternoon":"Good evening";
  const polls=ps.filter(p=>p.kind==="poll"&&!pollClosed(p)).sort((a,b)=>String(a.closes).localeCompare(String(b.closes)));
  const inits=ps.filter(p=>p.kind==="init"&&!p.closed).sort((a,b)=>unitsOf(responders(b.key)).size-unitsOf(responders(a.key)).size);
  const unitsOn=unitsOf(nb).size;
  const sec=(title,link,body)=>`<div class="secHd"><h2 class="sec">${title}</h2>${link||""}</div><div style="margin-top:12px">${body}</div>`;
  $("#main").innerHTML=`<section class="hero"><div><h2>${greet}, ${esc(first(me))}.</h2><p>168 units, one vote each. Ask the building a question, start an initiative, and see how close we are to the numbers that make things happen.</p>
     <div class="acts" style="margin-top:16px"><button class="btn pri" data-new="poll">Start a poll</button><button class="btn" data-new="init">Start an initiative</button></div></div>
    <div class="stats"><div class="stat"><b>${unitsOn}</b><span>of ${TOTAL_UNITS} units on Carlyle Connect</span></div><div class="stat"><b>${polls.length}</b><span>${polls.length===1?"poll":"polls"} open now</span></div>
     <div class="stat"><b>${inits.length}</b><span>${inits.length===1?"initiative":"initiatives"} gathering support</span></div><div class="stat"><b>34</b><span>units can call a special meeting</span></div></div></section>
   ${!me_.about&&!me_.interests?`<div class="nudge"><p><b>Tell other owners who you are.</b> Add a line about yourself so members know who they're organizing with.</p><button class="btn pri" data-editme>Finish my profile</button></div>`:""}
   <div class="cols"><div>
    ${sec("Open votes",polls.length>3?'<button class="btn link" data-t="votes">See all</button>':"",polls.length?`<div class="feed">${polls.slice(0,3).map(card).join("")}</div>`:`<div class="empty">No open polls. Ask the building something.<br><br><button class="btn pri" data-new="poll">Start a poll</button></div>`)}
    ${sec("Initiatives",inits.length>3?'<button class="btn link" data-t="initiatives">See all</button>':"",inits.length?`<div class="feed">${inits.slice(0,3).map(card).join("")}</div>`:`<div class="empty">No initiatives yet. Start one and gather units toward the number it takes.<br><br><button class="btn pri" data-new="init">Start an initiative</button></div>`)}
   </div><aside>
    ${sec("Our voting power",'<button class="btn link" data-t="power">Details</button>',`<ul class="powlist">${POWERS.slice(0,5).map(r=>`<li><b>${esc(r[0])}</b><span>${esc(r[1])}</span></li>`).join("")}</ul>`)}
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
   <div class="acts">${id===me?'<button class="btn sm" data-editme>Edit my profile</button>':isNew&&!welcomedAlready&&!admin?`<button class="btn sm pri" data-welcome="${esc(id)}">👋 Welcome ${esc(first(id))}</button>`:admin!=="p"?`<button class="btn sm" data-thank="${esc(id)}">Say thanks</button>`:""}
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
  editing=p||null;kind=p?.kind||k||"poll";
  $("#dlgTitle").textContent=p?"Edit":"New poll or initiative";
  $("#fTitle").value=p?.title||"";$("#fDate").value=p?.date||"";$("#fTime").value=p?.time||"";
  $("#fWhere").value=p?.where??"";$("#fPrice").value=p?.price||"";$("#fBody").value=p?.body||"";$("#fContact").value=p?.contact||"";
  $("#fOptions").value=(p?.options||[]).join("\n");$("#fDate").value=p?.closes||"";
  $("#fGoal").innerHTML=Object.entries(GOALS).map(([g,v])=>`<option value="${g}" ${p?.goal===g?"selected":""}>${esc(v.label)}${v.units?` (${v.units} units)`:""}</option>`).join("");
  $("#fMsg").textContent="";setKind(kind,!p);$("#dlg").showModal();$("#fTitle").focus();
}
function setKind(k,fresh){
  kind=k;
  $("#kinds").innerHTML=Object.entries(KINDS).map(([kk,v])=>`<button type="button" class="btn sm ${kk===k?"on":""}" data-k="${kk}">${v.ico} ${esc(v.label)}</button>`).join("");
  $("#whenRow").hidden=k!=="poll";$("#fTime").closest(".fld").hidden=true;$("#whereRow").hidden=true;
  $("#catRow").hidden=true;$("#contactRow").hidden=true;$("#priceRow").hidden=true;
  $("#optRow").hidden=k!=="poll";$("#goalRow").hidden=k!=="init";
  $("#lDate").textContent="Voting closes";
  if(fresh&&k==="poll"&&!$("#fDate").value)$("#fDate").value=plusDays(14);
  $("#fTitle").placeholder={poll:"Should we get bids for a new reserve study?",init:"Request a special meeting on the special assessment"}[k];
  $("#fBody").placeholder={poll:"Background owners need to vote well: costs, what the Board has said, links to the documents.",init:"What you want to change, why, and what owners can do to help."}[k];
}
$("#kinds").addEventListener("click",e=>{const b=e.target.closest("[data-k]");if(b)setKind(b.dataset.k,true)});
$("#form").addEventListener("submit",e=>{e.preventDefault();
  const p={kind,title:$("#fTitle").value.trim(),body:$("#fBody").value.trim(),at:editing?.at||Date.now(),closed:editing?.closed||false};
  if(!p.title){$("#fMsg").textContent="Please add a title.";return}
  if(kind==="poll"){
    p.options=$("#fOptions").value.split("\n").map(x=>x.trim()).filter(Boolean).slice(0,6);
    p.closes=$("#fDate").value;
    if(p.options.length<2){$("#fMsg").textContent="Add at least two choices, one per line.";return}
    if(!p.closes||p.closes<today()){$("#fMsg").textContent="Pick a closing date that hasn't passed.";return}
    if(editing&&Object.keys(editing.r||{}).length&&JSON.stringify(editing.options)!==JSON.stringify(p.options)){$("#fMsg").textContent="People have already voted, so the choices can't change. You can still edit the title, details and closing date.";return}
    const [y,m,d]=p.closes.split("-").map(Number);p.exp=plusDays(30,new Date(y,m-1,d).getTime());
  }else{
    if(editing&&Object.values(editing.r||{}).some(v=>v&&v.e)&&(p.title!==editing.title||p.body!==(editing.body||""))){$("#fMsg").textContent="Owners have signed this wording electronically, so the title and text can't change. Start a new initiative for new wording.";return}
    p.goal=$("#fGoal").value;p.exp=editing?.exp&&editing.exp>=today()?editing.exp:plusDays(180);
  }
  $("#dlg").close();
  save(editing?updateDoc(doc(db,"posts",editing.key),p):addDoc(collection(db,"posts"),{...p,author:me,r:{},c:{}}));
  if(!editing&&tab!=="home")tab=KINDS[kind].tab;
  toast(editing?"Updated.":kind==="poll"?"Your poll is open.":"Your initiative is up. Share it with other owners.");
});

/* ---------- thanks composer ---------- */
function openThanks(to,text,type){
  const nb=neighbors().filter(id=>id!==me).sort((a,b)=>members[a].name.localeCompare(members[b].name));
  const grp=type==="welcome"?"":`<optgroup label="Groups">${Object.entries(GROUPS).map(([g,l])=>`<option value="${g}" ${g===to?"selected":""}>${l[0].toUpperCase()+l.slice(1)}</option>`).join("")}</optgroup>`;
  $("#tTo").innerHTML=grp+(nb.length?`<optgroup label="Neighbors">${nb.map(id=>`<option value="${esc(id)}" ${id===to?"selected":""}>${esc(nameOf(id))}</option>`).join("")}</optgroup>`:"");
  $("#tText").value=text||"";$("#tMsg").textContent="";$("#tform").dataset.type=type||"thanks";
  $("#tTitle").textContent=type==="welcome"?"Welcome a new neighbor":"Thank a neighbor";
  $("#tText").placeholder=type==="welcome"?"Welcome to the building! I'm in 5C if you need anything.":"Thank you for watering my plants while I was away!";
  $("#tdlg").showModal();$("#tText").focus();
}
$("#tform").addEventListener("submit",e=>{e.preventDefault();
  const k={author:me,to:$("#tTo").value,text:$("#tText").value.trim(),type:$("#tform").dataset.type,at:Date.now()};
  if(!k.text){$("#tMsg").textContent="Write a short note first.";return}
  $("#tdlg").close();save(addDoc(collection(db,"kudos"),k));toast(k.type==="welcome"?"Welcome posted!":"Posted to the thank-you wall.");
});

/* ---------- events ---------- */
const confirmed=new Set();
document.addEventListener("submit",e=>{const f=e.target.closest("[data-cf]");if(!f)return;e.preventDefault();
  const inp=f.querySelector("input"),text=inp.value.trim();if(!text)return;inp.value="";
  save(updateDoc(doc(db,"posts",f.dataset.cf),{["c."+me]:arrayUnion({id:Date.now().toString(36)+Math.random().toString(36).slice(2,6),text,at:Date.now()})}));
});
document.addEventListener("click",e=>{
  const b=e.target.closest("button");if(!b)return;const d=b.dataset;
  if(b.hasAttribute("data-close-dlg"))return b.closest("dialog").close();
  if(b.id==="outBtn")return signOut(auth);
  if(b.id==="newBtn")return openComposer(defKind());
  if(b.id==="thankBtn")return openThanks();
  if(b.hasAttribute("data-editme"))return joinView(members[me]);
  if(d.new)return openComposer(d.new);
  if(d.t){render.force=true;tab=d.t;q="";$("#q").value="";history.replaceState(null,"","#"+tab);render();return scrollTo({top:0})}
  if(d.thank!==undefined)return openThanks(d.thank);
  if(d.welcome)return openThanks(d.welcome,"","welcome");
  if(d.more){openBodies.has(d.more)?openBodies.delete(d.more):openBodies.add(d.more);render.force=true;return render()}
  if(d.th){openThreads.has(d.th)?openThreads.delete(d.th):openThreads.add(d.th);render();if(openThreads.has(d.th))document.querySelector(`[data-cin="${CSS.escape(d.th)}"]`)?.focus();return}
  if(d.vote){const i=d.vote.lastIndexOf("|"),key=d.vote.slice(0,i),n=+d.vote.slice(i+1);const cur=posts[key]?.r?.[me];return save(updateDoc(doc(db,"posts",key),{["r."+me]:cur===n?deleteField():n}))}
  if(d.r){const on=!!posts[d.r]?.r?.[me];return save(updateDoc(doc(db,"posts",d.r),{["r."+me]:on?deleteField():true}))}
  if(d.esign)return openSign(d.esign);
  if(d.sigcsv)return exportSigs(d.sigcsv);
  if(d.edit){const p=allPosts().find(x=>x.key===d.edit);if(p)openComposer(p.kind,p);return}
  if(d.close){const p=posts[d.close];if(!p)return;save(updateDoc(doc(db,"posts",d.close),{closed:!p.closed}));
    return}
  if(d.del||d.no||d.un||d.dc||d.dk||d.unsign){
    const k=d.del||d.no||d.un||d.dc||d.dk||d.unsign;if(!confirmed.has(k)){confirmed.add(k);b.textContent="Tap again to confirm";setTimeout(()=>confirmed.delete(k),4000);return}
    confirmed.delete(k);
    if(d.del)return save(deleteDoc(doc(db,"posts",k)));
    if(d.unsign)return save(updateDoc(doc(db,"posts",k),{["r."+me]:deleteField()})).then(()=>toast("Your signature was withdrawn."));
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

/* ---------- electronic signatures ---------- */
let sKey=null;
function openSign(key){
  const p=posts[key];if(!p)return;
  const unit=cleanUnit(members[me]?.unit);
  if(!unit){toast("Add your unit number to your profile first.");return}
  sKey=key;
  $("#sWhat").textContent=`Proposal: ${p.title}`;
  $("#sStmt").textContent=sigStatement({...p},unit);
  $("#sName").value=members[me]?.name||"";$("#sOk").checked=false;$("#sMsg").textContent="";
  $("#sdlg").showModal();$("#sName").focus();
}
$("#sCancel").addEventListener("click",()=>$("#sdlg").close());
["#sName","#sOk"].forEach(x=>$(x).addEventListener("input",()=>$("#sMsg").textContent=""));
$("#sform").addEventListener("submit",async e=>{e.preventDefault();
  const p=posts[sKey];if(!p){$("#sdlg").close();return}
  const name=$("#sName").value.trim().replace(/\s+/g," "),unit=cleanUnit(members[me]?.unit);
  if(name.length<3||!name.includes(" ")){$("#sMsg").textContent="Type your full name, first and last.";return}
  if(!$("#sOk").checked){$("#sMsg").textContent="Tick the box to agree to the statement.";return}
  const h=await textHash(p);
  $("#sdlg").close();
  save(updateDoc(doc(db,"posts",sKey),{["r."+me]:{e:SIG_VER,name,unit,h,stmt:sigStatement(p,unit),at:serverTimestamp()}})).then(()=>toast("Signed. Thank you."));
});
async function exportSigs(key){
  const p=posts[key];if(!p)return;
  const cur=await textHash(p);
  const q=v=>`"${String(v??"").replace(/"/g,'""')}"`;
  const rows=responders(key).map(id=>[id,sigOf(p,id)]).filter(([,s])=>s)
    .map(([id,s])=>[s.unit,s.name,nameOf(id),s.at?.toDate?s.at.toDate().toISOString():"",s.h===cur?"yes":"NO",s.h,s.stmt||""]);
  rows.sort((a,b)=>String(a[0]).localeCompare(String(b[0]),undefined,{numeric:true}));
  const lines=[["Initiative",p.title],["Exported",new Date().toISOString()],["Current text fingerprint (SHA-256)",cur],["Units signed electronically",String(unitsOf(responders(key).filter(id=>sigOf(p,id))).size)],[],
    ["Unit","Typed signature","Member name on Carlyle Connect","Signed at (UTC)","Signed the current text","Text fingerprint signed","Statement agreed to"],...rows];
  const csv=lines.map(r=>r.map(q).join(",")).join("\r\n");
  const a=document.createElement("a");a.href=URL.createObjectURL(new Blob(["\ufeff"+csv],{type:"text/csv"}));
  a.download=(p.title.replace(/[^A-Za-z0-9 ._-]+/g,"").slice(0,60).trim()||"initiative")+" signatures.csv";
  document.body.appendChild(a);a.click();a.remove();
}
