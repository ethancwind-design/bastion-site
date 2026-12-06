// Shared behavior: mobile menu, hero video control, scroll reveals, count-up, parallax.
const burger=document.getElementById('burger'),nav=document.getElementById('nav');
if(burger)burger.onclick=()=>nav.classList.toggle('open');

const heroV=document.getElementById('heroVideo'),pb=document.getElementById('pause');
if(heroV&&pb)pb.onclick=()=>{const off=!heroV.paused;off?heroV.pause():heroV.play();pb.classList.toggle('off',off);pb.setAttribute('aria-label',off?'Play video':'Pause video')};

const fmt=(el,v)=>{el.textContent=(el.dataset.pre||'')+v+(el.dataset.suf||'')};
const io=new IntersectionObserver(es=>es.forEach(e=>{
  if(!e.isIntersecting)return;
  e.target.classList.add('in');io.unobserve(e.target);
  e.target.querySelectorAll('[data-to]').forEach(el=>{
    const to=+el.dataset.to,st=performance.now();
    (function s(n){const k=Math.min((n-st)/1400,1);fmt(el,Math.round(to*(1-Math.pow(1-k,3))));if(k<1)requestAnimationFrame(s)})(st);
  });
}),{threshold:.2});
document.querySelectorAll('.rv,.reveal').forEach(el=>io.observe(el));

const pars=[...document.querySelectorAll('[data-par]')],h1=document.querySelector('.hero h1');
function onScroll(){
  if(h1)h1.style.transform=`translateY(${scrollY*.12}px)`;
  pars.forEach(im=>{const r=im.parentElement.getBoundingClientRect();im.style.translate=`0 ${(r.top+r.height/2-innerHeight/2)*-.07}px`});
}
addEventListener('scroll',onScroll,{passive:true});onScroll();

// Admin sign-in: credentials are checked by the Apps Script (not in this file); data loads only after sign-in.
const BASTION_ADMIN_ENDPOINT='https://script.google.com/macros/s/AKfycbx-5JAkwXLPn2lSf8S6YmUPRGSe6agOHyMK9cB9wwMdCgqHth16wcEjSkdfMlWqdK8SwA/exec';
function bastionAdminFetch(user,pass){return fetch(BASTION_ADMIN_ENDPOINT,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({action:'list',user:user,pass:pass})}).then(r=>r.json())}
function bastionAdminSession(){try{return JSON.parse(sessionStorage.getItem('bastionAdmin')||'null')}catch(e){return null}}
// Show an Admin tab in the menu while signed in.
(function(){
  if(!bastionAdminSession())return;
  const n=document.getElementById('nav');if(!n||n.querySelector('.nav-admin'))return;
  const a=document.createElement('a');a.href='/portal/admin/';a.className='nav-admin';a.textContent='Admin';
  if(location.pathname.replace(/\/$/,'')==='/portal/admin')a.classList.add('on');
  n.appendChild(a);
})();
// Client Login pop-up. Administrators continue to use the existing sign-in.
(function(){
  const m=document.createElement('div');m.className='modal';m.id='loginModal';m.setAttribute('role','dialog');m.setAttribute('aria-modal','true');m.setAttribute('aria-labelledby','loginTitle');
  m.innerHTML=`<div class="modal-card"><button class="modal-x" id="loginX" aria-label="Close"></button>
    <p class="login-kicker" id="loginKicker">BASTION INVESTMENT SOCIETY</p>
    <h2 id="loginTitle">Client Login</h2>
    <p class="login-intro">Sign in to your student portal.</p>
    <div class="login-schools" id="loginSchools" hidden></div>
    <form id="loginForm">
      <label for="loginUser" id="loginUserLabel">Student Name</label>
      <input type="text" name="u" id="loginUser" autocomplete="username" required>
      <label for="loginPassword" id="loginPasswordLabel">Student Password</label>
      <input type="password" name="p" id="loginPassword" autocomplete="current-password" required>
      <button class="enter" type="submit">Sign in</button>
      <div class="login-err" id="loginErr" role="alert"></div>
    </form>
    <button class="login-switch" type="button">Administrator sign in</button></div>`;
  document.body.appendChild(m);
  let admin=false, apiPromise;
  const loadApi=()=>apiPromise||(apiPromise=new Promise((resolve,reject)=>{
    if(window.portalApi){resolve(window.portalApi);return}
    const script=document.createElement('script');script.src='/portal/api.js';script.onload=()=>resolve(window.portalApi);script.onerror=()=>{apiPromise=null;reject(new Error('Could not load the student portal.'))};document.head.appendChild(script);
  }));
  const open=()=>{m.classList.add('open');document.getElementById('loginErr').textContent='';setTimeout(()=>document.getElementById('loginUser').focus(),30)};
  const close=()=>m.classList.remove('open');
  document.querySelectorAll('#loginBtn').forEach(b=>b.addEventListener('click',e=>{e.preventDefault();open()}));
  document.getElementById('loginX').onclick=close;
  m.addEventListener('mousedown',e=>{if(e.target===m)close()});
  addEventListener('keydown',e=>{if(e.key==='Escape')close()});
  // Chapters, for the crest row on the administrator sign-in. Colours match
  // the headings on each chapter page.
  const CHAPTERS=[
    ['columbia','Columbia University','#1D4F91'],['penn','University of Pennsylvania','#011F5B'],
    ['harvard','Harvard University','#A51C30'],['yale','Yale University','#00356B'],
    ['princeton','Princeton University','#1E1E1E'],['cornell','Cornell University','#B31B1B'],
    ['dartmouth','Dartmouth College','#00693E'],['brown','Brown University','#4E3629']
  ];
  let school='';
  // Built the first time the administrator view is opened, so public pages
  // never fetch the crests.
  function buildSchools(){
    const row=document.getElementById('loginSchools');
    if(row.childElementCount)return;
    row.innerHTML=CHAPTERS.map(([key,name])=>
      '<button type="button" class="login-crest" data-school="'+key+'" title="'+name+'" aria-label="'+name+'">'+
      '<img src="/media/logos/crest-sm/'+key+'.png" alt="" width="34" height="34" loading="lazy"></button>'
    ).join('');
    row.addEventListener('click',e=>{
      const b=e.target.closest('.login-crest');if(!b)return;
      setSchool(b.dataset.school===school?'':b.dataset.school);
    });
  }
  const kicker=()=>document.getElementById('loginKicker');
  function setSchool(key){
    school=key;
    const chapter=CHAPTERS.find(c=>c[0]===key);
    document.querySelectorAll('.login-crest').forEach(b=>b.classList.toggle('on',b.dataset.school===key));
    const el=kicker();
    // Cross-fade the kicker rather than swapping the text outright.
    el.classList.add('fading');
    setTimeout(()=>{
      el.textContent=chapter?chapter[1].toUpperCase():'BASTION INVESTMENT SOCIETY';
      m.querySelector('.modal-card').style.setProperty('--school-accent',chapter?chapter[2]:'');
      el.classList.remove('fading');
    },180);
    const intro=m.querySelector('.login-intro');
    if(admin)intro.textContent=chapter?'Sign in to manage the '+chapter[1]+' chapter.':'Sign in to manage Bastion.';
    document.getElementById('loginErr').textContent='';
  }
  m.querySelector('.login-switch').onclick=()=>{
    admin=!admin;
    if(admin)buildSchools();
    document.getElementById('loginSchools').hidden=!admin;
    document.getElementById('loginTitle').textContent=admin?'Admin Login':'Client Login';
    m.querySelector('.login-intro').textContent=admin?'Sign in to manage Bastion.':'Sign in to your student portal.';
    document.getElementById('loginUserLabel').textContent=admin?'Username':'Student Name';
    document.getElementById('loginPasswordLabel').textContent=admin?'Password':'Student Password';
    m.querySelector('.login-switch').textContent=admin?'Student sign in':'Administrator sign in';
    if(!admin)setSchool('');
    document.getElementById('loginErr').textContent='';
  };
  document.getElementById('loginForm').addEventListener('submit',async e=>{
    e.preventDefault();
    const f=e.target,err=document.getElementById('loginErr'),btn=f.querySelector('.enter');
    const user=f.u.value.trim(),pass=f.p.value;
    if(!user||!pass){err.textContent='Enter your name and password.';return}
    btn.disabled=true;err.textContent='Signing in...';
    try{
      if(admin&&school){
        // A chapter is chosen, so this is an officer signing in with their own
        // student credentials. The crest only says which chapter they are
        // asking for; the server decides what they actually administer.
        const api=await loadApi();
        const s=await api.request('studentLogin',{username:user,password:pass});
        let d;
        try{d=await api.request('adminData',{token:s.token})}
        catch(x){
          // Still on a password an administrator chose: the portal page asks
          // for a new one before anything else opens.
          if(x.message==='password-change-required'){api.setToken(s.token);location.href='/portal/';return}
          await api.request('logout',{token:s.token});err.textContent='That account does not manage a chapter.';btn.disabled=false;return;
        }
        const named=CHAPTERS.find(c=>c[0]===school);
        if(!d.scope||!d.scope.schools.includes(school)){
          const own=CHAPTERS.find(c=>c[0]===(d.scope&&d.scope.schools[0]));
          await api.request('logout',{token:s.token});
          err.textContent=own?'That account manages '+own[1]+', not '+named[1]+'.':'That account does not manage '+named[1]+'.';
          btn.disabled=false;return;
        }
        api.setToken(s.token);api.setAdminToken(s.token);
        location.href='/portal/admin.html';return;
      }
      if(admin){
        const d=await bastionAdminFetch(user,pass);
        if(d.ok){sessionStorage.setItem('bastionAdmin',JSON.stringify({user:user,pass:pass}));location.href='/portal/admin/';return}
        err.textContent=d.error==='locked'?'Too many attempts. Try again in 10 minutes.':'We could not sign you in.';
      }else{
        const api=await loadApi();const d=await api.request('studentLogin',{username:user,password:pass});
        api.setToken(d.token);location.href='/portal/';return;
      }
    }catch(x){err.textContent=x.message||'We could not reach the server. Try again.'}
    btn.disabled=false;
  });
})();

// Apply button above the footer on every page (not on the application or admin pages).
(function(){
  if(/^\/(application|admin)/.test(location.pathname))return;
  const f=document.querySelector('footer');
  if(!f||document.querySelector('.apply-band'))return;
  const s=document.createElement('section');
  s.className='apply-band';
  s.innerHTML='<a class="apply-band-btn" href="/application.html">Apply</a>';
  f.parentNode.insertBefore(s,f);
})();
