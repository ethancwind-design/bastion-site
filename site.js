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
// Client Login pop-up: Student Login only.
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
    </div>`;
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
      ? 'Sign in to the master administration.'
      : 'Sign in to your student portal.';
  }
  // There is no admin button. The master sign-in opens from a hidden gesture
  // on the footer bird (see below) and only accepts the Society's own
  // administrators; the server refuses everyone else.
  window.bastionAdminLogin=async()=>{
    // A browser that signed in here before opens straight in.
    let device='';try{device=localStorage.getItem('bastionMasterDevice')||''}catch(x){}
    if(device){
      try{const api=await loadApi();const d=await api.request('masterResume',{device});api.setToken(d.token);location.href='/portal/';return}
      catch(x){try{localStorage.removeItem('bastionMasterDevice')}catch(y){}}
    }
    admin=true;
    document.getElementById('loginTitle').textContent='Admin Login';
    document.getElementById('loginUserLabel').textContent='Username';
    document.getElementById('loginPasswordLabel').textContent='Password';
    setIntro();open();
  };
  const toStudent=()=>{
    admin=false;
    document.getElementById('loginTitle').textContent='Student Login';
    document.getElementById('loginUserLabel').textContent='Student Name';
    document.getElementById('loginPasswordLabel').textContent='Student Password';
    setIntro();
  };
  document.querySelectorAll('#loginBtn').forEach(b=>b.addEventListener('click',toStudent));
  document.getElementById('loginForm').addEventListener('submit',async e=>{
    e.preventDefault();
    const f=e.target,err=document.getElementById('loginErr'),btn=f.querySelector('.enter');
    const user=f.u.value.trim(),pass=f.p.value;
    if(!user||!pass){err.textContent='Enter your name and password.';return}
    btn.disabled=true;err.textContent='Signing in...';
    try{
      if(admin){
        const api=await loadApi();const d=await api.request('adminLogin',{username:user,password:pass});
        try{if(d.device)localStorage.setItem('bastionMasterDevice',d.device)}catch(x){}
        api.setToken(d.token);location.href='/portal/';return;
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

// Master admin door. Hold Shift, P and Q and double-click the bird in the
// footer; then press Shift, P, Q in that order within fifteen seconds. Shift
// may also simply still be held down from the first step.
(function(){
  const held=new Set();let armedUntil=0,seq=[],shift=false;
  const name=e=>e.key==='Shift'?'shift':String(e.key||'').toLowerCase();
  addEventListener('keydown',e=>{
    held.add(name(e));
    if(e.repeat||Date.now()>armedUntil)return;
    const k=name(e);
    if(k==='shift'){shift=true;return}
    if(e.shiftKey)shift=true;
    seq.push(k);seq=seq.slice(-2);
    if(shift&&seq.join()==='p,q'){armedUntil=0;seq=[];shift=false;window.bastionAdminLogin&&window.bastionAdminLogin()}
  },true);
  addEventListener('keyup',e=>{held.delete(name(e))},true);
  addEventListener('blur',()=>held.clear());
  document.addEventListener('dblclick',e=>{
    if(!e.target.closest('footer .row img'))return;
    // Shift plus at least one of P and Q: some keyboards cannot report three
    // keys held at once while the mouse is in use.
    if(e.shiftKey&&(held.has('p')||held.has('q'))){armedUntil=Date.now()+15000;seq=[];shift=false;try{getSelection().removeAllRanges()}catch(x){}}
  },true);
})();
