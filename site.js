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
    <h2 id="loginTitle">Student Login</h2>
    <p class="login-intro">Sign in to your student portal.</p>
    <form id="loginForm">
      <label for="loginUser" id="loginUserLabel">Student Name</label>
      <input type="text" name="u" id="loginUser" autocomplete="username" required>
      <label for="loginPassword" id="loginPasswordLabel">Student Password</label>
      <input type="password" name="p" id="loginPassword" autocomplete="current-password" required>
      <button class="enter" type="submit">Sign in</button>
      <div class="login-err" id="loginErr" role="alert"></div>
    </form>
    <button class="login-switch" type="button">Admin login</button></div>`;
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
  // Nobody picks a chapter to sign in. The account itself says which chapter
  // it belongs to, and the server decides what it may administer, so asking
  // first was only ever a second way to get it wrong.
  // Kept short on purpose: at 15px in a 352px card each of these sits on a
  // single line, and a two-line intro shifts the form down.
  function setIntro(){
    m.querySelector('.login-intro').textContent=admin
      ? 'Sign in to manage your chapter.'
      : 'Sign in to your student portal.';
  }
  m.querySelector('.login-switch').onclick=()=>{
    admin=!admin;
    document.getElementById('loginTitle').textContent=admin?'Admin Login':'Student Login';
    document.getElementById('loginUserLabel').textContent=admin?'Username':'Student Name';
    document.getElementById('loginPasswordLabel').textContent=admin?'Password':'Student Password';
    m.querySelector('.login-switch').textContent=admin?'Student login':'Admin login';
    setIntro();
    document.getElementById('loginErr').textContent='';
  };
  document.getElementById('loginForm').addEventListener('submit',async e=>{
    e.preventDefault();
    const f=e.target,err=document.getElementById('loginErr'),btn=f.querySelector('.enter');
    const user=f.u.value.trim(),pass=f.p.value;
    if(!user||!pass){err.textContent='Enter your name and password.';return}
    btn.disabled=true;err.textContent='Signing in...';
    try{
      if(admin){
        // Try the portal's own accounts first: a chapter login such as Yale,
        // or an officer signing in with their student credentials. The server
        // decides from the account alone which chapter it administers.
        const api=await loadApi();
        let s=null;
        try{s=await api.request('studentLogin',{username:user,password:pass})}catch(x){s=null}
        if(s&&s.token){
          let d;
          try{d=await api.request('adminData',{token:s.token})}
          catch(x){
            // Still on a password an administrator chose: the portal page asks
            // for a new one before anything else opens.
            if(x.message==='password-change-required'){api.setToken(s.token);location.href='/portal/';return}
            await api.request('logout',{token:s.token});err.textContent='That account does not manage a chapter.';btn.disabled=false;return;
          }
          if(!d.scope){
            await api.request('logout',{token:s.token});err.textContent='That account does not manage a chapter.';btn.disabled=false;return;
          }
          api.setToken(s.token);api.setAdminToken(s.token);
          location.href='/portal/admin.html';return;
        }
        // Not a portal account, so fall back to the Society-wide sign-in.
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
